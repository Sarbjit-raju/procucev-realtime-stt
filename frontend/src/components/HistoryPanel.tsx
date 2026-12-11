import type { Transcription } from "../types";
import { formatDate, formatDuration, languageLabel } from "../utils";

type Props = {
  items: Transcription[];
  total: number;
  loading: boolean;
  error: string | null;
  search: string;
  expandedId: string | null;
  onSearchChange: (value: string) => void;
  onToggle: (id: string) => void;
  onEdit: (item: Transcription) => void;
  onDelete: (item: Transcription) => void;
  onNew: () => void;
  onClearAll: () => void;
  onRetry: () => void;
};

export function HistoryPanel({
  items,
  total,
  loading,
  error,
  search,
  expandedId,
  onSearchChange,
  onToggle,
  onEdit,
  onDelete,
  onNew,
  onClearAll,
  onRetry,
}: Props) {
  return (
    <section className="card history" aria-label="Transcription history">
      <header className="history-head">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h2 className="history-title">
            Transcription history
            <span className="count">{total}</span>
          </h2>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-primary" onClick={onNew}>
            + New entry
          </button>
        </div>
      </header>

      <div className="history-tools">
        <div className="searchbox">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.24 4.24 1.42-1.42-4.24-4.24A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z"
              fill="currentColor"
            />
          </svg>
          <input
            type="search"
            placeholder="Search titles and transcripts…"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label="Search transcriptions"
          />
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={onClearAll}
          disabled={total === 0}
          title="Delete every transcription"
        >
          Clear all
        </button>
      </div>

      {error ? (
        <div className="alert alert-row">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="list">
        {loading && items.length === 0 ? (
          <p className="empty">Loading transcriptions…</p>
        ) : items.length === 0 ? (
          <div className="empty">
            <p>
              {search
                ? `No results for “${search}”.`
                : "Nothing here yet. Start a live session or add an entry manually."}
            </p>
          </div>
        ) : (
          items.map((item) => {
            const expanded = expandedId === item.id;
            const language = languageLabel(item.language);
            return (
              <article
                key={item.id}
                className={`item ${expanded ? "item-expanded" : ""}`}
                onClick={() => onToggle(item.id)}
                role="button"
                tabIndex={0}
                aria-expanded={expanded}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onToggle(item.id);
                  }
                }}
              >
                <div className="item-top">
                  <div className="item-title-wrap">
                    <h3>{item.title}</h3>
                    <div className="meta">
                      <span>{formatDate(item.created_at)}</span>
                      {item.duration_seconds > 0 ? (
                        <span>{formatDuration(item.duration_seconds)}</span>
                      ) : null}
                      {language ? <span className="badge">{language}</span> : null}
                    </div>
                  </div>
                  <span className="chevron" aria-hidden="true">
                    {expanded ? "−" : "+"}
                  </span>
                </div>

                <p className={expanded ? "full" : "preview"}>
                  {item.content || "No transcript text."}
                </p>

                {expanded ? (
                  <div className="actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={(event) => {
                        event.stopPropagation();
                        onEdit(item);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small btn-danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        onDelete(item);
                      }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={(event) => {
                        event.stopPropagation();
                        void navigator.clipboard
                          ?.writeText(item.content)
                          .catch(() => undefined);
                      }}
                    >
                      Copy
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
