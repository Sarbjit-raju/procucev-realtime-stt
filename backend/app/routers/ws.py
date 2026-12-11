"""Real-time transcription over a WebSocket.

Browser -> server: raw audio chunks from MediaRecorder (webm/opus or mp4).
Server -> browser: JSON events (status, partial, final, stopped, error).

Incoming audio is decoded to 16 kHz mono PCM by an ffmpeg subprocess. A simple
energy based VAD cuts the stream into utterances: silence closes an utterance and
triggers a final transcription, while longer utterances get interim results.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from datetime import datetime, timezone

import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..config import settings
from ..db import SessionLocal
from ..models import Transcription
from ..stt import SAMPLE_RATE, engine

logger = logging.getLogger(__name__)
router = APIRouter(tags=["live"])

SILENCE_MS = 700
MIN_SPEECH_MS = 500
PARTIAL_INTERVAL_MS = 4000
MAX_PARTIAL_SECONDS = 12
MAX_SEGMENT_SECONDS = 25
SPEECH_RMS = 0.012
PREROLL_SECONDS = 0.3


class LiveSession:
    def __init__(self, websocket: WebSocket, on_final) -> None:
        self.websocket = websocket
        self.on_final = on_final
        self.process: asyncio.subprocess.Process | None = None
        self.reader_task: asyncio.Task | None = None
        self.partial_task: asyncio.Task | None = None

        self._segment = np.empty(0, dtype=np.float32)
        self._speech_ms = 0.0
        self._silence_ms = 0.0
        self._last_partial_ms = 0.0
        self._last_partial_text = ""
        self._processed_ms = 0.0
        self._utterance = 0
        self._closing = False
        self._reader_buffer = b""

    # ------------------------------------------------------------------ setup
    async def start(self) -> None:
        self.process = await asyncio.create_subprocess_exec(
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            "pipe:0",
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            "-f",
            "s16le",
            "pipe:1",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
        )
        self.reader_task = asyncio.create_task(self._read_loop())

    async def feed(self, data: bytes) -> None:
        if self._closing or self.process is None or self.process.stdin is None:
            return
        try:
            self.process.stdin.write(data)
            await self.process.stdin.drain()
        except (BrokenPipeError, ConnectionResetError):
            logger.warning("Audio pipe closed unexpectedly")

    # ------------------------------------------------------------------ decode
    async def _read_loop(self) -> None:
        assert self.process is not None and self.process.stdout is not None
        while True:
            chunk = await self.process.stdout.read(4096)
            if not chunk:
                break
            self._reader_buffer += chunk
            even = len(self._reader_buffer) - (len(self._reader_buffer) % 2)
            if even == 0:
                continue
            pcm, self._reader_buffer = self._reader_buffer[:even], self._reader_buffer[even:]
            await self._handle_pcm(pcm)

    async def _handle_pcm(self, pcm: bytes) -> None:
        audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        if audio.size == 0:
            return

        duration_ms = audio.size / SAMPLE_RATE * 1000.0
        self._processed_ms += duration_ms
        rms = float(np.sqrt(np.mean(np.square(audio))))

        if self._segment.size:
            self._segment = np.concatenate((self._segment, audio))
        else:
            self._segment = audio

        if rms >= SPEECH_RMS:
            self._speech_ms += duration_ms
            self._silence_ms = 0.0
            await self._maybe_partial()
        else:
            self._silence_ms += duration_ms
            if self._speech_ms > 0 and self._silence_ms >= SILENCE_MS:
                await self._finalize()
            elif self._speech_ms == 0 and self._silence_ms > 1000:
                # Keep a short pre-roll so the start of the next word is not clipped.
                keep = int(PREROLL_SECONDS * SAMPLE_RATE)
                if self._segment.size > keep:
                    self._segment = self._segment[-keep:]

        if self._segment.size >= MAX_SEGMENT_SECONDS * SAMPLE_RATE:
            await self._finalize()

    # ------------------------------------------------------------- transcribe
    async def _maybe_partial(self) -> None:
        if self.partial_task and not self.partial_task.done():
            return
        if self._processed_ms - self._last_partial_ms < PARTIAL_INTERVAL_MS:
            return
        if self._speech_ms < 800:
            return
        if self._segment.size > MAX_PARTIAL_SECONDS * SAMPLE_RATE:
            return
        self._last_partial_ms = self._processed_ms
        audio = self._segment.copy()
        utterance = self._utterance
        self.partial_task = asyncio.create_task(self._emit_partial(audio, utterance))

    async def _emit_partial(self, audio: np.ndarray, utterance: int) -> None:
        try:
            text, language, _ = await engine.transcribe(audio)
        except Exception:
            logger.exception("Partial transcription failed")
            return
        if utterance != self._utterance:
            return
        if text and text != self._last_partial_text:
            self._last_partial_text = text
            await self._send({"type": "partial", "text": text, "language": language})

    async def _finalize(self, force: bool = False) -> None:
        audio = self._segment
        speech_ms = self._speech_ms
        self._segment = np.empty(0, dtype=np.float32)
        self._speech_ms = 0.0
        self._silence_ms = 0.0
        self._last_partial_text = ""
        self._utterance += 1

        if audio.size == 0:
            return
        if not force and speech_ms < MIN_SPEECH_MS:
            return

        try:
            text, language, _ = await engine.transcribe(audio)
        except Exception:
            logger.exception("Final transcription failed")
            await self._send({"type": "error", "message": "Transcription failed"})
            return

        if text:
            await self.on_final(text, language)

    async def _send(self, payload: dict) -> None:
        try:
            await self.websocket.send_json(payload)
        except Exception:
            pass

    # ------------------------------------------------------------------ teardown
    @property
    def processed_seconds(self) -> float:
        return self._processed_ms / 1000.0

    async def stop(self) -> None:
        self._closing = True
        if self.process is not None and self.process.stdin is not None:
            try:
                self.process.stdin.close()
                await self.process.stdin.wait_closed()
            except Exception:
                pass
            try:
                await asyncio.wait_for(self.process.wait(), timeout=5)
            except asyncio.TimeoutError:
                self.process.kill()
        if self.reader_task is not None:
            try:
                # The reader still has queued audio to decode and transcribe. Give it
                # time to catch up instead of throwing away the tail of the recording.
                await asyncio.wait_for(self.reader_task, timeout=60)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                self.reader_task.cancel()
        if self.partial_task is not None and not self.partial_task.done():
            self.partial_task.cancel()

        await self._finalize(force=True)

        if self.process is not None and self.process.returncode is None:
            self.process.kill()


@router.websocket("/ws/transcribe")
async def transcribe_socket(websocket: WebSocket) -> None:
    await websocket.accept()

    client_session_id = websocket.query_params.get("session_id") or str(uuid.uuid4())
    requested_title = (websocket.query_params.get("title") or "").strip()
    state: dict = {"record_id": None, "content": "", "language": None}
    started_at = time.monotonic()

    async def send(payload: dict) -> None:
        try:
            await websocket.send_json(payload)
        except Exception:
            pass

    async def persist(duration: float) -> None:
        async with SessionLocal() as db:
            if state["record_id"] is None:
                record = Transcription(
                    title=requested_title
                    or f"Live session {datetime.now(timezone.utc):%d %b %Y, %H:%M} UTC",
                    content=state["content"],
                    language=state["language"],
                    duration_seconds=round(duration, 1),
                )
                db.add(record)
                await db.commit()
                await db.refresh(record)
                state["record_id"] = record.id
            else:
                record = await db.get(Transcription, state["record_id"])
                if record is not None:
                    record.content = state["content"]
                    record.language = state["language"]
                    record.duration_seconds = round(duration, 1)
                    await db.commit()

    async def on_final(text: str, language: str | None) -> None:
        state["content"] = f"{state['content']} {text}".strip() if state["content"] else text
        if language:
            state["language"] = language
        try:
            await persist(session.processed_seconds)
        except Exception:
            logger.exception("Could not save transcription")
            await send({"type": "error", "message": "Could not save to the database"})
        await send(
            {
                "type": "final",
                "text": text,
                "content": state["content"],
                "language": state["language"],
                "record_id": state["record_id"],
            }
        )

    session = LiveSession(websocket, on_final)
    await send({"type": "ready", "session_id": client_session_id})

    try:
        await session.start()
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            if message.get("bytes"):
                await session.feed(message["bytes"])
            elif message.get("text"):
                try:
                    control = json.loads(message["text"])
                except json.JSONDecodeError:
                    continue
                if control.get("type") == "stop":
                    break
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Live transcription session failed")
        await send({"type": "error", "message": "Transcription session failed"})
    finally:
        try:
            await session.stop()
        except Exception:
            logger.exception("Error while closing the live session")
        if state["record_id"] is not None:
            try:
                await persist(session.processed_seconds)
            except Exception:
                logger.exception("Could not finalise transcription duration")
        await send(
            {
                "type": "stopped",
                "record_id": state["record_id"],
                "duration_seconds": round(session.processed_seconds, 1),
                "elapsed_seconds": round(time.monotonic() - started_at, 1),
            }
        )


@router.get("/api/stt/status")
async def stt_status() -> dict:
    return {
        "model": settings.whisper_model,
        "device": settings.whisper_device,
        "compute_type": settings.whisper_compute_type,
        "language": settings.whisper_language or "auto",
        "loaded": engine.loaded,
    }
