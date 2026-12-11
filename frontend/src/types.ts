export type Transcription = {
  id: string;
  title: string;
  content: string;
  language: string | null;
  duration_seconds: number;
  created_at: string;
  updated_at: string;
};

export type TranscriptionList = {
  items: Transcription[];
  total: number;
};

export type ServerStatus = {
  model: string;
  device: string;
  compute_type: string;
  language: string;
  loaded: boolean;
};
