import { useEffect, useMemo, useState } from "react";
import { clearTranscriptions, deleteTranscription, getServerStatus, listTranscriptions } from "./api";
import { EditorModal } from "./components/EditorModal";
import { HistoryPanel } from "./components/HistoryPanel";
import { LivePanel } from "./components/LivePanel";
import { useRecorder } from "./useRecorder";
import type { ServerStatus, Transcription } from "./types";

export default function App() {
  const [items, setItems] = useState<Transcription[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Transcription | null>(null);
  const [server, setServer] = useState<ServerStatus | null>(null);

  const refresh = () => setRefreshKey((value) => value + 1);
  const recorder = useRecorder(refresh);

  useEffect(() => {
    let cancelled = false;
    getServerStatus()
      .then((status) => {
        if (!cancelled) setServer(status);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      listTranscriptions(search)
        .then((data) => {
          if (cancelled) return;
          setItems(data.items);
          setTotal(data.total);
          setListError(null);
        })
        .catch(() => {
          if (!cancelled) setListError("Could not load the transcription history.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, refreshKey]);

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (item: Transcription) => {
    setEditing(item);
    setModalOpen(true);
  };

  const remove = async (item: Transcription) => {
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
    try {
      await deleteTranscription(item.id);
      refresh();
    } catch {
      setListError("Could not delete that entry.");
    }
  };

  const clearAll = async () => {
    if (!window.confirm("Delete every transcription? This cannot be undone.")) return;
    try {
      await clearTranscriptions();
      setExpandedId(null);
      refresh();
    } catch {
      setListError("Could not clear the history.");
    }
  };

  const modelLabel = useMemo(() => {
    if (!server) return "Whisper · loading status";
    const language = server.language === "auto" ? "auto language" : server.language;
    return `Whisper ${server.model} · ${language}`;
  }, [server]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={46} height={46} />
          <div>
            <h1>Procucev Speech to Text</h1>
            <p>Real-time multilingual transcription · saved to PostgreSQL</p>
          </div>
        </div>
        <span className="status-chip" title="Self-hosted faster-whisper engine">
          <span className={`dot ${server?.loaded ? "dot-ok" : "dot-busy"}`} />
          {modelLabel}
        </span>
      </header>

      <main className="layout">
        <LivePanel
          status={recorder.status}
          elapsed={recorder.elapsed}
          level={recorder.level}
          finals={recorder.finals}
          interim={recorder.interim}
          language={recorder.language}
          error={recorder.error}
          recordId={recorder.recordId}
          onStart={() => void recorder.start()}
          onStop={recorder.stop}
        />

        <HistoryPanel
          items={items}
          total={total}
          loading={loading}
          error={listError}
          search={search}
          expandedId={expandedId}
          onSearchChange={setSearch}
          onToggle={(id) => setExpandedId((current) => (current === id ? null : id))}
          onEdit={openEdit}
          onDelete={(item) => void remove(item)}
          onNew={openNew}
          onClearAll={() => void clearAll()}
          onRetry={refresh}
        />
      </main>

      <footer className="footer">
        <span>
          Streaming audio → ffmpeg → faster-whisper · CRUD API on FastAPI · React dashboard
        </span>
        <span className="footer-sep" />
        <span>Built for the Procucev AI tech assignment</span>
      </footer>

      {modalOpen ? (
        <EditorModal
          key={editing?.id ?? "new"}
          initial={editing}
          onClose={() => setModalOpen(false)}
          onSaved={refresh}
        />
      ) : null}
    </div>
  );
}
