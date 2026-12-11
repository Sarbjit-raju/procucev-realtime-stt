import { useCallback, useEffect, useRef, useState } from "react";
import { wsUrl } from "./api";

export type RecorderStatus = "idle" | "connecting" | "recording" | "stopping";

export type FinalSegment = {
  id: string;
  text: string;
  language: string | null;
};

type RecorderMessage = {
  type: "ready" | "partial" | "final" | "stopped" | "error";
  text?: string;
  content?: string;
  language?: string | null;
  record_id?: string | null;
  message?: string;
};

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

export function useRecorder(onSaved?: () => void) {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [interim, setInterim] = useState("");
  const [finals, setFinals] = useState<FinalSegment[]>([]);
  const [recordId, setRecordId] = useState<string | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastLevelRef = useRef(0);
  const recordIdRef = useRef<string | null>(null);
  const stopRequestedRef = useRef(false);
  const onSavedRef = useRef(onSaved);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setLevel(0);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const teardown = useCallback(
    (showError = false) => {
      stopMeter();
      stopTimer();
      if (mediaRef.current && mediaRef.current.state !== "inactive") {
        try {
          mediaRef.current.stop();
        } catch {
          /* already stopped */
        }
      }
      mediaRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      const socket = wsRef.current;
      wsRef.current = null;
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      }

      setInterim("");
      setStatus("idle");
      if (showError) {
        setError("The live connection dropped. Please start a new recording.");
      }
      if (recordIdRef.current) {
        onSavedRef.current?.();
      }
    },
    [stopMeter, stopTimer],
  );

  const startMeter = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const context = new AudioCtx();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      audioCtxRef.current = context;
      const data = new Uint8Array(analyser.fftSize);

      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const sample of data) {
          const value = (sample - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / data.length);
        const next = Math.min(1, rms * 4.5);
        if (Math.abs(next - lastLevelRef.current) > 0.02) {
          lastLevelRef.current = next;
          setLevel(next);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* Level meter is cosmetic; continue without it. */
    }
  };

  const start = useCallback(async () => {
    if (status !== "idle") return;

    setError(null);
    setInterim("");
    setFinals([]);
    setRecordId(null);
    setLanguage(null);
    setElapsed(0);
    recordIdRef.current = null;
    stopRequestedRef.current = false;
    setStatus("connecting");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone access is not available in this browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;

      const socket = new WebSocket(wsUrl("/ws/transcribe?session_id=" + crypto.randomUUID()));
      socket.binaryType = "arraybuffer";
      wsRef.current = socket;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Connection timed out")), 15000);
        socket.onopen = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        socket.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("Could not reach the transcription service."));
        };
      });

      socket.onmessage = (event: MessageEvent<string>) => {
        let payload: RecorderMessage;
        try {
          payload = JSON.parse(event.data) as RecorderMessage;
        } catch {
          return;
        }

        if (payload.type === "partial" && payload.text) {
          setInterim(payload.text);
          if (payload.language) setLanguage(payload.language);
        } else if (payload.type === "final" && payload.text) {
          const text = payload.text;
          const detected = payload.language ?? null;
          setFinals((previous) => [
            ...previous,
            { id: crypto.randomUUID(), text, language: detected },
          ]);
          if (detected) setLanguage(detected);
          setInterim("");
          if (payload.record_id) {
            recordIdRef.current = payload.record_id;
            setRecordId(payload.record_id);
          }
        } else if (payload.type === "error") {
          setError(payload.message ?? "Transcription failed.");
        } else if (payload.type === "stopped") {
          if (payload.record_id) {
            recordIdRef.current = payload.record_id;
            setRecordId(payload.record_id);
          }
          teardown(false);
        }
      };

      socket.onclose = () => {
        if (wsRef.current === socket) {
          teardown(!stopRequestedRef.current);
        }
      };

      startMeter(stream);

      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 128_000 } : undefined,
      );
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(event.data);
        }
      };
      recorder.start(300);
      mediaRef.current = recorder;

      timerRef.current = window.setInterval(() => setElapsed((value) => value + 1), 1000);
      setStatus("recording");
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not start the microphone.";
      teardown(false);
      setError(message);
    }
  }, [status, teardown]);

  const stop = useCallback(() => {
    if (!wsRef.current) return;
    setStatus("stopping");
    stopRequestedRef.current = true;

    try {
      mediaRef.current?.stop();
    } catch {
      /* ignore */
    }
    mediaRef.current = null;

    if (wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "stop" }));
    } else {
      teardown(false);
      return;
    }

    window.setTimeout(() => {
      if (stopRequestedRef.current && wsRef.current) {
        teardown(false);
      }
    }, 45_000);
  }, [teardown]);

  useEffect(() => {
    return () => {
      stopRequestedRef.current = true;
      stopMeter();
      stopTimer();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      wsRef.current?.close();
    };
  }, [stopMeter, stopTimer]);

  return {
    status,
    interim,
    finals,
    recordId,
    language,
    level,
    error,
    elapsed,
    start,
    stop,
  };
}
