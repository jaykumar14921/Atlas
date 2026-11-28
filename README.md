# ⛰️ Atlas

**AI-powered vibe coding studio.** Describe what you want in plain language — Atlas generates clean, working web pages with [Claude](https://www.anthropic.com) and streams the code into a live editor + instant preview in real time. Upload a screenshot for design reference, or drop an entire project ZIP and ask Atlas to upgrade, fix, or extend it.

![React](https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-black?logo=express&logoColor=white)
![Claude](https://img.shields.io/badge/Claude-Sonnet%204-d97757?logo=anthropic&logoColor=white)
![Bootstrap](https://img.shields.io/badge/Bootstrap-5.3-7952b3?logo=bootstrap&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-CSS-38bdf8?logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/License-ISC-blue)

---

## ✨ Features

- 📝 **Prompt-to-page generation** — type a description and get a complete, functional, responsive web page (single self-contained HTML file with embedded CSS/JS, Tailwind via CDN).
- 🖼️ **Image references** — attach screenshots, mockups, or design images (JPEG, PNG, GIF, WebP) and Claude will match the visual style.
- 📦 **Project-aware upgrades** — upload up to 4 project ZIP files (50 MB each) plus images, and Atlas analyzes your existing codebase, then returns complete updated files with changes implemented.
- ⚡ **Real-time streaming** — generated code streams token-by-token into a [Monaco Editor](https://microsoft.github.io/monaco-editor/) (the editor that powers VS Code).
- 👀 **Live preview** — a sandboxed iframe preview that updates with smart debouncing: every ~3 s while streaming (to avoid flicker), ~1 s while you edit manually, and instantly when generation completes.
- 📁 **File explorer** — browse multi-file project output as a nested folder tree; click any file to open it in the editor.
- 📱 **Device preview toggle** — switch between desktop and a mobile phone-frame preview (317×610 viewport with notch styling).
- ⛶ **Fullscreen preview** — collapse the editor and inspect your page at full size.
- ↕️ **Draggable split view** — resize the editor/preview panes anywhere between 20–80 %.
- 🛑 **Stop generation** — abort an in-flight stream at any time.
- 💾 **Smart caching** — identical prompts (including attached-file fingerprints) are served from cache instantly, with no re-generation and no extra API cost.
- 📥 **Download as ZIP** — export the full generated project as `atlas-project.zip`.
- ⌨️ **Keyboard shortcut** — `Ctrl/Cmd + Enter` to generate.

---

## 🏗️ Architecture

Atlas is a small full-stack app:

```
┌──────────────────────────────────────────────────────────┐
│                        Frontend                          │
│  React 18 (Create React App)                             │
│  ├─ InputComponent        → prompt, image & ZIP upload   │
│  ├─ CodeEditor            → Monaco editor + iframe       │
│  │                         preview + device toggle       │
│  ├─ FileExplorerComponent → nested project file tree     │
│  ├─ NavBarComponent       → zip download, fullscreen,    │
│  │                         refresh, device switch        │
│  └─ utils                 → cache manager, error handler │
└──────────────────────┬───────────────────────────────────┘
                       │  multipart/form-data (fetch stream)
                       ▼
┌──────────────────────────────────────────────────────────┐
│                     Backend (Express 5)                  │
│  ├─ POST /generate-stream        → prompt + images       │
│  ├─ POST /generate-from-project  → prompt + ZIPs + imgs  │
│  ├─ POST /cache/check | /cache/store                     │
│  └─ GET  /health                                         │
│                                                          │
│  Anthropic SDK ──► claude-sonnet-4-20250514 (streaming)  │
│  multer (memory upload) · adm-zip (ZIP extraction)       │
└──────────────────────────────────────────────────────────┘
```

**Two generation modes:**

| Mode | Endpoint | Input | Output |
|------|----------|-------|--------|
| 🆕 New page | `POST /generate-stream` | prompt + up to 10 images | Single HTML file, streamed |
| 🔧 Project upgrade | `POST /generate-from-project` | prompt + up to 4 ZIPs + images | Multi-file output with `=== path/to/file ===` headers and a `FILE_STRUCTURE:` JSON manifest |

In project mode, the server extracts the ZIP(s) with `adm-zip`, feeds the full source code plus your request to Claude as a *senior full-stack developer* prompt, and streams back complete updated files — with file structure streamed first so the file explorer populates live.

**Caching happens at two levels:**
- *Server* — an in-memory `Map` keyed by `prompt + image/zip fingerprint`, exposed via `/cache/check` and `/cache/store` (used for single-page generation; project upgrades are always regenerated).
- *Client* — a `CacheManager` singleton (`src/utils/cacheManager.js`) with base64url prompt hashing, code hashing, line-level diffing, file comparison, and session history with undo/redo support.

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org) 18+
- npm
- An [Anthropic API key](https://console.anthropic.com)

### Installation

```bash
# 1. Clone the repo
git clone https://github.com/jaykumar14921/Atlas.git
cd Atlas

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# → edit .env and paste your key
```

`.env`:

```bash
ANTHROPIC_API_KEY=sk-ant-...
REACT_APP_API_URL=http://localhost:5000
# Optional (defaults to 5000):
# PORT=5000
```

### Running locally

You need **two processes** (two terminals):

```bash
# Terminal 1 — Express backend on :5000 (also serves as the npm start script)
npm start

# Terminal 2 — React dev server on :3000
npm run dev
```

Then open http://localhost:3000. CORS is pre-configured for `http://localhost:3000`.

> The production frontend is deployed on Vercel (`https://atlas-drab-eta.vercel.app`) and is already whitelisted in the server's CORS origins — you can also point the local backend at it via `REACT_APP_API_URL`.

### Other scripts

| Script | Description |
|--------|-------------|
| `npm start` | Runs the Express API server (`node server.js`) |
| `npm run dev` | Runs the React dev server |
| `npm test` | Launches the CRA test runner |
| `npm run build` | Builds the React frontend for production |
| `npm run eject` | Ejects CRA config (**irreversible**) |

---

## 🌐 API Reference

Base URL: `http://localhost:5000` (or your `PORT`)

### `POST /generate-stream`

Generate a new single-file web page.

**Request** — `multipart/form-data`

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `prompt` | string | ✅ | Description of the page to build |
| `images` | file[] | ➖ | JPEG / PNG / GIF / WebP reference images |

**Response** — `text/plain` chunked stream of the generated HTML, terminated by `\n[DONE]`.

### `POST /generate-from-project`

Modify / upgrade an existing project supplied as ZIP archive(s).

**Request** — `multipart/form-data`

| Field | Type | Required | Limits |
|-------|------|----------|--------|
| `prompt` | string | ✅ | What to change / add / fix |
| `projectZip` | file[] | ✅ | Max **4** ZIP files |
| `images` | file[] | ➖ | Max **10** images |

**Response** — `text/plain` chunked stream:

```
FILE_STRUCTURE:[{"path":"src/App.js","name":"App.js","size":1024}, ...]

=== src/App.js ===
<complete updated file content>

=== src/index.css ===
<complete updated file content>

[DONE]
```

### `POST /cache/check` · `POST /cache/store`

Body: `{ "prompt": "...", "imageAnalysis": "...", "code": "...", "files": [...] }`
Check for / store a cached generation keyed by `prompt:imageAnalysis`.

### `GET /health`

```json
{ "status": "ok", "hasApiKey": true }
```

---

## 📂 Project Structure

```
Atlas/
├── server.js                  # Express API: streaming, ZIP handling, cache, health
├── package.json               # `npm start` → server.js · `npm run dev` → CRA
├── .env.example               # ANTHROPIC_API_KEY + REACT_APP_API_URL template
├── tailwind.config.js         # Tailwind (used by the UI & PostCSS pipeline)
├── postcss.config.js
├── public/                    # static assets (logo, icons, manifest)
└── src/
    ├── index.js               # bootstrap: Error handling + <IndexComponent/>
    └── Components/
        ├── indexComponents/       indexComponent.jsx — root layout
        ├── inputComponents/       inputComponent.jsx — prompt bar, uploads,
        │                          streaming, cache check, abort, toasts
        ├── resultComponents/      resultComponent.jsx — CodeEditor: Monaco,
        │                          debounced iframe preview, splitter, device
        │                          frames, fullscreen, ZIP download
        ├── fileExplorerComponents/  fileExplorerComponent.jsx — nested file tree
        ├── navBarComponents/        navBarComponent.jsx — top toolbar
        └── loginComponents/         loginComponent.jsx — login modal (WIP)
    └── utils/
        ├── cacheManager.js      # singleton: hashing, diffing, history, undo/redo
        ├── useCacheManager.js   # hook wrapping server cache endpoints
        └── errorHandler.js      # suppresses harmless ResizeObserver errors
```

---

## 🔒 Environment & Security Notes

- **Never commit your real `.env`** — only `.env.example` is in the repo.
- Uploaded files are held in **memory only** (`multer.memoryStorage()`); nothing is written to disk on the server.
- The iframe preview is sandboxed (`allow-scripts allow-forms allow-modals allow-popups`) — generated code runs isolated from the parent app.
- The CORS allow-list is explicit — add your own deployed frontend origin in `server.js` if you host elsewhere.

---

## 🛣️ Roadmap / Known Limitations

- [ ] Server cache is **in-memory** — entries are lost on restart; a persistent store (Redis/Postgres) would fix this.
- [ ] The login modal (`loginComponent.jsx`) is a UI stub — authentication is not wired up yet.
- [ ] `npm run eject` hasn't been used — the app still lives on react-scripts 5 / webpack.
- [ ] Rate limiting (`express-rate-limit` is already a dependency) is not yet enforced on the generation endpoints.
- [ ] Streaming preview debounce (3 s during generation) is a trade-off between smoothness and freshness.

## 🤝 Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feat/amazing-feature`
3. Commit your changes: `git commit -m "feat: add amazing feature"`
4. Push: `git push origin feat/amazing-feature`
5. Open a Pull Request

## 📄 License

ISC (see `package.json`).

---

Built with React, Express, Monaco Editor, and Anthropic Claude.
