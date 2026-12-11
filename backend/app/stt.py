"""Self-hosted speech-to-text using faster-whisper (open source Whisper models).

A single model instance is shared by every live session. Whisper inference is
CPU-bound and not guaranteed to be re-entrant, so all calls are serialised by an
asyncio lock and executed in a worker thread.
"""

from __future__ import annotations

import asyncio
import logging
import threading

import numpy as np
from faster_whisper import WhisperModel

from .config import settings

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16_000


class WhisperEngine:
    def __init__(self) -> None:
        self._model: WhisperModel | None = None
        self._load_lock = threading.Lock()
        self._infer_lock = asyncio.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def load(self) -> WhisperModel:
        if self._model is None:
            with self._load_lock:
                if self._model is None:
                    logger.info(
                        "Loading Whisper model '%s' (%s/%s)",
                        settings.whisper_model,
                        settings.whisper_device,
                        settings.whisper_compute_type,
                    )
                    self._model = WhisperModel(
                        settings.whisper_model,
                        device=settings.whisper_device,
                        compute_type=settings.whisper_compute_type,
                    )
                    logger.info("Whisper model ready")
        return self._model

    async def warmup(self) -> None:
        try:
            await asyncio.to_thread(self.load)
        except Exception:  # pragma: no cover - degraded but server still runs
            logger.exception("Could not preload the Whisper model")

    async def transcribe(self, audio: np.ndarray) -> tuple[str, str | None, float]:
        if audio.size == 0:
            return "", None, 0.0
        async with self._infer_lock:
            return await asyncio.to_thread(self._transcribe_sync, audio)

    def _transcribe_sync(self, audio: np.ndarray) -> tuple[str, str | None, float]:
        model = self.load()
        segments, info = model.transcribe(
            audio,
            language=settings.whisper_language,
            beam_size=1,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 300},
            condition_on_previous_text=False,
            without_timestamps=True,
        )
        text = " ".join(segment.text.strip() for segment in segments).strip()
        return text, info.language, float(info.language_probability)


engine = WhisperEngine()
