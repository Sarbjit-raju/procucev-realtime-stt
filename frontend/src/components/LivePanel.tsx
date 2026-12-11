import { useEffect, useRef } from "react";
import type { FinalSegment, RecorderStatus } from "../useRecorder";
import { formatDuration, languageLabel } from "../utils";

type Props = {
  status: RecorderStatus;
  elapsed: number;
  level: number;
  finals: FinalSegment[];
  interim: string;
  language: string | null;
  error: string | null;
  recordId: string | null;
  onStart: () => void;
  onStop: () => void;
};

const STATUS_TEXT: Record<RecorderStatus, string> = {
  idle: "Ready",
  connecting: "Connecting…",
  recording: "Recording",
  stopping: "Finishing…",
};

const BAR_COUNT = 36;

export function LivePanel({
  status,
  elapsed,
  level,
  finals,
  interim,
  language,
  error,
  recordId,
  onStart,
  onStop,
}: Props) {
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = transcriptRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [finals, interim]);

  const busy = status === "connecting" || status === "stopping";
  const recording = status === "recording";
  const hasTranscript = finals.length > 0 || interim.length > 0;

  return (
    <section className="card live" aria-label="Live transcription">
      <header className="live-head">
        <div>
          <p className="eyebrow">Live transcription</p>
          <h2 className="live-title">Speak in Hindi, English, or both</h2>
        </div>
        <span className={`pill ${recording ? "pill-recording" : ""}`}>
          <span className={`dot ${busy ? "dot-busy" : ""} ${recording ? "dot-live" : ""}`} />
          {STATUS_TEXT[status]}
        </span>
      </header>

      <div className={`meter ${recording ? "" : "meter-idle"}`} aria-hidden="true">
        {Array.from({ length: BAR_COUNT }).map((_, index) => {
          const pattern = 0.35 + 0.65 * Math.abs(Math.sin(index * 0.65 + 0.4));
          const scale = recording ? 0.12 + level * pattern : 0.12;
          return (
            <span
              key={index}
              style={{ transform: `scaleY(${Math.max(0.08, Math.min(1, scale))})` }}
            />
          );
        })}
      </div>

      <div className="transcript" ref={transcriptRef} aria-live="polite">
        {hasTranscript ? (
          <>
            {finals.map((segment) => (
              <p className="final" key={segment.id}>
                {segment.text}
              </p>
            ))}
            {interim ? (
              <p className="interim">
                {interim}
                <span className="caret" />
              </p>
            ) : null}
          </>
        ) : (
          <div className="placeholder">
            <strong>Tap the microphone</strong> and start speaking.
            <br />
            Your words appear here in real time and are saved to the dashboard.
          </div>
        )}
      </div>

      <div className="controls">
        <button
          type="button"
          className={`record-btn ${recording ? "recording" : ""}`}
          onClick={recording ? onStop : onStart}
          disabled={busy}
          aria-label={recording ? "Stop recording" : "Start recording"}
        >
          {recording ? (
            <span className="square" />
          ) : (
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
              <path
                d="M12 3a3.5 3.5 0 0 0-3.5 3.5v4a3.5 3.5 0 1 0 7 0v-4A3.5 3.5 0 0 0 12 3Z"
                fill="currentColor"
              />
              <path
                d="M5.5 10.5a.9.9 0 0 1 1.8 0 4.7 4.7 0 0 0 9.4 0 .9.9 0 0 1 1.8 0 6.5 6.5 0 0 1-5.6 6.42V19h2.3a.9.9 0 0 1 0 1.8H8.8a.9.9 0 0 1 0-1.8h2.3v-2.08A6.5 6.5 0 0 1 5.5 10.5Z"
                fill="currentColor"
              />
            </svg>
          )}
        </button>

        <div className="timer-block">
          <span className="timer">{formatDuration(elapsed)}</span>
          <span className="timer-label">
            {recording ? "Hold the thought — finals appear after a pause" : "Microphone idle"}
          </span>
        </div>

        <div className="meta-right">
          {language ? (
            <span className="badge" title="Detected language">
              {languageLabel(language)}
            </span>
          ) : null}
          {recordId ? <span className="saved-note">Saved to history</span> : null}
        </div>
      </div>

      {error ? <p className="alert">{error}</p> : null}

      <p className="hint">
        Audio is streamed to your own server, decoded with ffmpeg, and transcribed by a
        self-hosted Whisper model — no audio ever leaves your infrastructure.
      </p>
    </section>
  );
}
