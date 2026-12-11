import type { ServerStatus, Transcription, TranscriptionList } from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function wsUrl(path: string): string {
  if (API_BASE) {
    return `${API_BASE.replace(/^http/, "ws")}${path}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function listTranscriptions(search = ""): Promise<TranscriptionList> {
  const params = new URLSearchParams({ limit: "100" });
  if (search.trim()) params.set("search", search.trim());
  return request<TranscriptionList>(`/api/transcriptions?${params.toString()}`);
}

export function createTranscription(payload: {
  title: string;
  content: string;
  language?: string | null;
  duration_seconds?: number;
}): Promise<Transcription> {
  return request<Transcription>("/api/transcriptions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTranscription(
  id: string,
  payload: Partial<Pick<Transcription, "title" | "content" | "language" | "duration_seconds">>,
): Promise<Transcription> {
  return request<Transcription>(`/api/transcriptions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteTranscription(id: string): Promise<void> {
  return request<void>(`/api/transcriptions/${id}`, { method: "DELETE" });
}

export function clearTranscriptions(): Promise<void> {
  return request<void>("/api/transcriptions", { method: "DELETE" });
}

export function getServerStatus(): Promise<ServerStatus> {
  return request<ServerStatus>("/api/stt/status");
}
