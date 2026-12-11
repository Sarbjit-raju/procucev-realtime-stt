# Procucev AI Tech Assignment — Real-time Multilingual Speech to Text

A self-hosted, real-time speech-to-text web app. Speak Hindi, English, or a mix of both
(Hinglish) and watch the transcript appear live. Every session is stored in PostgreSQL and
managed from a dashboard with full CRUD.

Built with **FastAPI + faster-whisper (self-hosted Whisper) + PostgreSQL + React**.

```
 Browser                          Backend (FastAPI)                        Storage
┌─────────────┐   webm/opus   ┌──────────────────────────────┐
│ MediaRecorder│ ───────────▶ │ /ws/transcribe                │
│ + level meter│              │  ffmpeg → 16 kHz PCM          │
│              │ ◀─────────── │  energy VAD → utterances      │
│ partial/final│   JSON       │  faster-whisper (int8, CPU)   │ ──▶ PostgreSQL
└─────────────┘              │  finals persisted via SQLAlchemy│
┌─────────────┐   REST       │ /api/transcriptions (CRUD)     │
│ Dashboard    │ ◀──────────▶ │ /api/stt/status                │
└─────────────┘              └──────────────────────────────┘
```

## Why this stack

- **faster-whisper** is a fully open-source, self-hosted implementation of OpenAI Whisper.
  The model runs inside your own container — no audio is sent to a third-party API, which
  matches the assignment's preference for a self-deployed open-source STT service.
- Whisper's multilingual model handles code-mixed Hindi/English well; language is
  auto-detected per utterance and can be forced with `WHISPER_LANGUAGE=hi`.
- **FastAPI** gives typed REST endpoints plus native WebSocket support for streaming.
- **PostgreSQL + SQLAlchemy 2.0 (async)** for durable history; **React + Vite** for the UI.

## Features

- Live multilingual transcription over a WebSocket (partial + final results).
- Server-side audio pipeline: MediaRecorder chunks → ffmpeg → 16 kHz mono → VAD → Whisper.
- Automatic utterance segmentation on silence, 25 s segment cap, pre-roll to avoid clipping.
- Sessions auto-save to PostgreSQL; duration and detected language are recorded.
- Dashboard history with search, view, edit, delete, copy, manual create, and clear-all.
- Responsive dark UI with live level meter, timer, and status indicators.

## Project layout

```
procucev-stt/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI app, CORS, startup
│   │   ├── config.py               # env-driven settings
│   │   ├── db.py                   # async engine/session, create_all with retries
│   │   ├── models.py               # Transcription table
│   │   ├── schemas.py              # Pydantic schemas
│   │   ├── stt.py                  # shared faster-whisper engine
│   │   └── routers/
│   │       ├── transcriptions.py   # REST CRUD
│   │       └── ws.py               # live audio → transcript WebSocket
│   ├── tests/                      # pytest + httpx ASGI tests
│   ├── Dockerfile
│   └── requirements*.txt
├── frontend/
│   ├── src/
│   │   ├── App.tsx                 # dashboard shell
│   │   ├── useRecorder.ts          # mic + WebSocket state machine
│   │   ├── api.ts                  # REST client, API/WS URL resolution
│   │   └── components/             # LivePanel, HistoryPanel, EditorModal
│   ├── Dockerfile / nginx.conf
│   └── package.json
├── docker-compose.yml              # db + api + web (nginx reverse proxy)
├── render.yaml                     # Render Blueprint (API + static site + Postgres)
└── .env.example
```

## Run locally (Docker — recommended)

Requirements: Docker Desktop with the engine running.

```bash
docker compose up --build
```

- App: http://localhost:3000
- API docs: http://localhost:8000/docs
- Postgres: `localhost:5433` (`stt` / `stt` / `stt`)

The first build downloads the Whisper **small** model (~500 MB) into the image, so it takes
a few minutes. The browser needs microphone permission; use Chrome or Edge for best
`webm/opus` support. `getUserMedia` requires `localhost` or HTTPS.

## Run locally without Docker

Backend (Python 3.11/3.12 recommended):

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows; use source .venv/bin/activate elsewhere
pip install -r requirements-dev.txt
# start PostgreSQL, or point at any Postgres instance:
set DATABASE_URL=postgresql+asyncpg://stt:stt@localhost:5432/stt
uvicorn app.main:app --reload --port 8000
```

ffmpeg must be installed and on `PATH`.

Frontend:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, proxies /api and /ws to :8000
```

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+asyncpg://stt:stt@localhost:5433/stt` | `postgres://`/`postgresql://` URLs are normalised automatically |
| `WHISPER_MODEL` | `small` | `tiny`, `base`, `small`, `medium`, `large-v3` |
| `WHISPER_DEVICE` | `cpu` | `cuda` if a GPU is available |
| `WHISPER_COMPUTE_TYPE` | `int8` | `float16` on GPU, `int8` on CPU |
| `WHISPER_LANGUAGE` | auto | Set `hi` to force Hindi/Devanagari output |
| `CORS_ORIGINS` | `*` | Comma-separated origins in production |
| `VITE_API_BASE_URL` | empty (same origin) | Set when the frontend and API are on different hosts |

## API

REST (`/api/transcriptions`):

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/transcriptions?search=&limit=&offset=` | List with optional full-text-ish search |
| POST | `/api/transcriptions` | Create (`title`, `content`, optional `language`, `duration_seconds`) |
| GET | `/api/transcriptions/{id}` | Read one |
| PATCH | `/api/transcriptions/{id}` | Update title/content/language/duration |
| DELETE | `/api/transcriptions/{id}` | Delete one |
| DELETE | `/api/transcriptions` | Clear all |

Other: `GET /api/health`, `GET /api/stt/status`.

WebSocket `/ws/transcribe?title=…&session_id=…`:

- Client → server: binary audio chunks (one continuous MediaRecorder stream), then
  `{"type":"stop"}`.
- Server → client: `ready`, `partial`, `final`, `error`, `stopped` JSON events.
  `final` events include the record id; the session record is created on the first final
  and updated on every subsequent one.

## How the streaming works

1. The browser records with `MediaRecorder` (`webm/opus`, or `mp4` on Safari) and sends
   300 ms chunks over the WebSocket.
2. The server pipes the stream into `ffmpeg`, which decodes to 16 kHz mono `s16le` PCM.
3. An energy-based VAD keeps a rolling utterance buffer: ≥ 700 ms of silence closes an
   utterance and triggers a final transcription; ongoing speech produces throttled interim
   results (max one inference at a time).
4. Utterances are capped at 25 s. On stop, ffmpeg is flushed and the reader is allowed to
   finish queued audio so the tail of the recording is never dropped.
5. Finals are appended to a PostgreSQL record via SQLAlchemy.

## Tests

```bash
cd backend
pip install -r requirements-dev.txt
pytest -q
```

Covers health, create/list/get/update/delete, search, clear-all, and 404 handling against
an in-memory SQLite database (the production path uses PostgreSQL).

An end-to-end Playwright smoke test was also used during development to verify the
recorder state machine (with a fake microphone), create/edit/delete flows, UTF-8 Hindi
round-tripping, and responsive layout without console errors.

The GitHub Actions pipeline is kept at [`ci/github-actions.yml`](ci/github-actions.yml).
Copy it to `.github/workflows/ci.yml` when your git token/account has the `workflow` scope
(the GitHub CLI token used to create this repo did not, so the file was left out of the
workflow directory).

## Deploy to Render

[`render.yaml`](render.yaml) defines three resources: a free PostgreSQL database, a Docker
web service for the API, and a static site for the frontend.

1. Push this repository to GitHub.
2. Render → **New + → Blueprint** → select the repo. Render creates the database, API, and
   static site.
3. Wait for the API deploy, then copy its URL (e.g. `https://procucev-stt-api.onrender.com`).
4. Open the `procucev-stt-web` service → Environment → set
   `VITE_API_BASE_URL=https://procucev-stt-api.onrender.com` → redeploy the static site.
5. Open the static site URL, allow the microphone, and record a test session.

Notes:

- The free API instance is CPU-only with 512 MB RAM, so the Blueprint uses
  `WHISPER_MODEL=base`. For better accuracy, upgrade the instance and set `WHISPER_MODEL=small`.
- Free instances sleep after inactivity; the first request after a sleep has a cold start.
- Free PostgreSQL instances on Render expire after 30 days; upgrade for a long-lived demo.
- Restrict `CORS_ORIGINS` to your static site origin once you know it.
- Any Docker host also works: `docker compose up` serves everything behind nginx on one port.

## Assignment mapping

| Requirement | Where |
| --- | --- |
| Real-time multilingual speech to text | `backend/app/routers/ws.py`, `frontend/src/useRecorder.ts` |
| Self-deployed open-source STT | `backend/app/stt.py` (faster-whisper, models baked into the image) |
| Store transcriptions in a relational DB | `backend/app/models.py` (PostgreSQL via SQLAlchemy async) |
| History dashboard | `frontend/src/components/HistoryPanel.tsx` |
| CRUD operations | REST router + dashboard edit/delete/create/clear |
| GitHub + deployed link | repository + `render.yaml` (deploy steps above) |

## Limitations & next steps

- The free CPU tier trades latency for cost; partial results can lag on long utterances.
  A GPU or the `tiny`/`base` model improves responsiveness. Partials are throttled and
  skipped for utterances over 12 s to avoid starving finals. Each API instance runs one
  shared model, so inferences from concurrent sessions are serialised.
- No authentication or per-user tenancy — anyone with the URL can read/write the history
  (fine for an assignment demo; add auth before production use).
- MediaRecorder support varies by browser; Chrome/Edge are the primary targets.
- Text-to-speech (mentioned in the brief's note 2) is out of scope here; a browser
  `speechSynthesis` playback button would be the smallest follow-up.
- Audio itself isn't retained — only transcripts — which keeps storage and privacy simple.

## Submission checklist

- [ ] Push the repo to GitHub and make it public.
- [ ] Deploy via Render (or another host) and verify a live recording end-to-end.
- [ ] Add the repo and deployed links to the email.
- [ ] Attach the latest resume.
- [ ] Answer the seven questions in the brief (relocation, experience, availability,
      CTC, git/PR links, joining date, AI coding agents used).
