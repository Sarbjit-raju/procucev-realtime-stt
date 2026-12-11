import { useEffect, useRef, useState, type FormEvent } from "react";
import { createTranscription, updateTranscription } from "../api";
import type { Transcription } from "../types";
import { formatDuration, languageLabel } from "../utils";

type Props = {
  initial: Transcription | null;
  onClose: () => void;
  onSaved: () => void;
};

export function EditorModal({ initial, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Give the entry a title.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (initial) {
        await updateTranscription(initial.id, { title: trimmed, content });
      } else {
        await createTranscription({ title: trimmed, content });
      }
      onSaved();
      onClose();
    } catch {
      setError("Could not save this entry. Please try again.");
      setSaving(false);
    }
  };

  const language = languageLabel(initial?.language);

  return (
    <div className="overlay" role="presentation" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={initial ? "Edit transcription" : "New transcription"}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">{initial ? "Edit entry" : "Manual entry"}</p>
            <h2>{initial ? "Update transcription" : "Add a transcription"}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        {initial ? (
          <div className="modal-meta">
            {formatDuration(initial.duration_seconds)} · {language ?? "language n/a"} ·{" "}
            {new Date(initial.created_at).toLocaleString()}
          </div>
        ) : null}

        <form onSubmit={submit} className="modal-form">
          <label className="field">
            <span>Title</span>
            <input
              ref={titleRef}
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Client call — product demo"
            />
          </label>
          <label className="field">
            <span>Transcript</span>
            <textarea
              value={content}
              rows={9}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Paste or type the transcript…"
            />
          </label>

          {error ? <p className="alert">{error}</p> : null}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving…" : initial ? "Save changes" : "Create entry"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
