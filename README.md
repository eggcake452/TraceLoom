<p align="center"><img src="public/about/mark.svg" width="64" alt="TraceLoom logo"></p>

# TraceLoom 0.8.0

![Release](docs/badges/version.svg) ![Node.js 24](docs/badges/node.svg) [![License ISC](docs/badges/license.svg)](LICENSE) ![中文 and English](docs/badges/ui.svg)

[中文说明](README.zh-CN.md) · [32-second demo](public/about/demo.mp4) · [Contribute](CONTRIBUTING.md) · [Release notes](CHANGELOG.md)

Explore imports, jump from a finding to its source line, and search notes across files. TraceLoom works in English and Chinese. Try the built-in project using local rules. The AI models are optional.

![Five sample files, an import cycle and a source-level review](public/about/walkthrough.gif)

## One click on Windows x64

1. Extract the whole ZIP to a writable folder. Open **Start-TraceLoom.cmd**.
2. On first launch, the script uses Node.js 24 with npm if available. Otherwise it downloads the [official Windows x64 archive](https://nodejs.org/dist/v24.19.0/), checks its [SHA-256 digest](https://nodejs.org/dist/v24.19.0/SHASUMS256.txt) and extracts it under `.local/`. It installs locked npm packages without install scripts. Network access is normally needed once. No administrator rights or system PATH changes are required.
3. Keep the terminal open while using [TraceLoom](http://localhost:3721). Start with **Project review → Try sample → Review files → Map**. A second launch reopens the same running version. Stop the original terminal with Ctrl+C.

If another service occupies the port, set `TRACELOOM_PORT` to a free port before launching. A different port uses a different browser storage origin. The launcher never installs AI models or loads a local `.env` automatically. Use the manual startup instructions for custom login settings.

Run `npm run check` for the same tests configured in [GitHub Actions](.github/workflows/ci.yml). See [Contributing](CONTRIBUTING.md) and [sensitive issue reporting](SECURITY.md).

## Try it

With Docker Compose, run `docker compose up --build -d` in this folder, then open [the workspace](http://localhost:3721). Run `docker compose down` to stop. The default container includes local rules and connections to user-configured APIs. The Windows inference engine is separate.

With Node.js 24, run the following in this folder.

```sh
npm ci
npm start
```

Open [TraceLoom](http://localhost:3721) or [the project page](http://localhost:3721/about/). Change the interface language with **EN**. Choose **Sample → Preview → Run**. Check the stage details, then choose **Export results** to omit task text, filenames, model IDs and original notes. **Preview & options** can optionally add the masked prompt. Stop the Node process with Ctrl+C. Use only one server on port 3721 at a time.

## Explore a project

Choose **Project review → Try sample → Review files** to see five example files. Open **To review** to locate the syntax issue on line 2 of draft.ts, or **Dependencies** to inspect the cycle linking labels.ts and view.tsx. Click file names to view symbols, import links and nearby lines. Use the folder picker to preserve paths for nested files with identical names.

![Project review](public/about/project.png)

In the project card, ask “Who imports view.tsx?” to find both import sites in the sample. Try `start`, `F01:L4` or `cycles`. Press Enter to open the first result or Escape to clear the field. The browser matches common English and Chinese queries against the parsed structure. Saved project reports retain only IDs and structural data.

- A browser worker builds syntax trees with TypeScript 5.9.3. Project files stay in this tab. No source is executed or sent to a model. JS, TS, JSX, TSX, MJS, CJS, MTS and CTS support parsing. JSON, MD, LOG and TXT receive line counts only.
- Select up to 80 UTF-8 files, 256 KiB each and 2 MiB in total. The picker skips hidden paths, common dependency and output folders, duplicate paths and unsupported types. You can remove files before processing and skip unreadable files after confirmation.
- Counts include functions with bodies, methods, arrow functions and classes. Each file shows up to 300 symbols and records the first 250 relative references. The dependencies tab previews 40 per file. Files with parse errors show their first issue and contribute no symbols or outgoing links.
- The parser matches relative imports, re-exports, literal dynamic imports and literal require calls within the selection. Cycles include type-only references. A missing match can refer to an unselected file. This pass does not type-check, resolve project-specific aliases or determine runtime behavior.
- F01:L4 refers to file F01 at its original fourth line. IDs follow the sorted paths of valid files in this run. Saved results and default exports include only identifiers, file types, locations, counts and reference edges. To export a path key, use **Preview & options → Include file key with paths** before refreshing.

### Explore the module map

Open **Map** and select `view.tsx`. Importers are on the left and dependencies are on the right. Read from top to bottom on mobile. Orange marks references inside a cycle and dashed lines indicate unresolved references. Click a file to recenter or a line to inspect the original import. Each side pages through four references at a time. Restored reports use file IDs only.

![Module map](public/about/map.png)

## Look up a note

1. Choose **Knowledge → Sample → Add note**. Search for “Who owns Meadow?” and click the result to check line 2. Paste your own text or import UTF-8 TXT or MD files. The workspace accepts up to 100 notes of 20,000 characters each.
2. In chat, try “Search the knowledge base for the Meadow owner”. Include the **Knowledge** stage in the preview and click a citation to open the original line. Editing or deleting a note invalidates old links. Earlier excerpts can remain visible until reload.
3. Notes are temporary by default. Select **Keep in this browser** before adding or saving to retain a plain-text copy in IndexedDB. Clearing site data can remove notes. Changing the guest cookie can leave saved notes inaccessible. Avoid storing sensitive information on shared devices.

Choose **Knowledge → Try two notes** to add two temporary examples. Try “Search the knowledge base for Linden owner; Linden release date” in chat. Separate up to three questions with semicolons. Source buttons lead to the matching lines. The model can omit excerpts. Local rules show direct matches.

Search matches titles, short section headings and individual lines using keywords and a limited English and Chinese synonym list. The library shows up to ten matches. A workflow takes up to three excerpts, and a model can narrow the selection. Wording changes or details spread over several lines may lead to missed matches. Try shorter queries and check the source.

### Optional local semantic search

On Windows x64, run `.\scripts\setup-local.ps1 -SearchOnly` to install the encoder and runtime. Use `.\scripts\setup-local.ps1 -IncludeSearch` for both Qwen and the encoder. The installer verifies the pinned [multilingual E5 GGUF file](https://huggingface.co/TwinSunsLLC/multilingual-e5-small-gguf), about 132 MB. Restart the server, then choose **Local semantic search** in the library or opt in when previewing a built-in Qwen knowledge stage. Rule-only workflows and custom APIs never invoke E5.

Keywords take precedence. For semantic ranking the local server encodes the query and up to 96 candidate passages per question, using the first 455 bytes of each title, heading and text combination. The browser compares vectors by cosine similarity and caches them in tab memory only. Editing notes clears the cache. Keywords still work if the encoder is unavailable. Related passages can be irrelevant when the answer is missing. Check the source.

## Save and revisit a review

New chats are temporary. Choose **Save chat** after a run and give it a non-sensitive title. Later runs in that chat save automatically. Search by title under **Recent chats**, use **Saved** to rename or delete, or open **Reports** to download a saved report. Start a new chat for a temporary review.

| Content | Retention |
| --- | --- |
| Title, steps, status, timings, reported usage, line references and exportable results | Saved on request as plain text in `.data/history.sqlite` on the server computer. Docker uses the `history` volume. To relocate the directory, set `TRACELOOM_DATA_DIR`. |
| Task text, files, filenames, temporary notes, API keys and AI explanations | Page memory only. Restored results omit these fields. |
| Notes marked for retention | Plain text in this browser’s IndexedDB. Note titles and excerpts stay out of saved chats and exports. |
| Language, theme, model IDs, URLs, role preferences and last opened record ID | Browser storage. |

Guest access relies on the same browser profile, address, port and cookie. Removing the cookie or letting it expire loses access while leaving records on disk. Export or delete them first. GitHub sign-in separates history by account. Each saved chat can hold up to 100 turns within a 2 MiB request limit. If another tab changed the same record, export your local results before reloading.

The right panel shows progress, elapsed time and provider-reported usage. Use the panel icon on small screens. The app validates structured model responses before applying findings. With an AI default, choose **Explain** for a separate stream of general checks based on predefined topics. You can stop it anytime. Advice can be wrong and stays out of saved chats and Markdown. Providers returning ordinary JSON display the full response at once.

## Three ways to run a stage

| Option | How it works |
| --- | --- |
| Local rules | Five simple code and log heuristics, keyword retrieval, deduplication and a summary. Works without a model or API key. |
| Local AI on Windows x64 | Qwen2.5-1.5B-Instruct Q4_K_M runs through a private llama.cpp worker. On a fresh profile, this becomes the default once installed. |
| Custom API | Enter a trusted OpenAI-compatible base URL including the version path, model ID and optional key. Browser CORS must allow the workspace origin. Remote API access requires HTTPS and may incur costs. |

Under **Roles & models**, set the planner and default, then optionally override code review, log analysis, knowledge retrieval, verification or reporting. Stages run sequentially. An override has its own connection and key. The planner proposes a subset of five stages. Invalid plans show a labeled keyword preview for manual review. No generated command or uploaded code is executed.

### Optional local AI

Use Node.js on Windows x64. In PowerShell, run `.\scripts\setup-local.ps1` before `npm start`. The installer downloads about 1.15 GB from the [llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b13801) and [Qwen model repository](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) and checks the pinned SHA-256 digests. Existing valid installations need no download. Runtime and weights live in the ignored `.local/` folder and are excluded from the source archive and Docker build.

The first request loads the model. The server selects an NVIDIA Vulkan device when detected, otherwise CPU. Set `LOOM_DEVICE=none` for CPU or `LOCAL_AI=off` to disable the worker before starting Node. Inference is serialized. The worker stops after five idle minutes. Use short inputs. The local context is 8,192 tokens including prompt, notes and preceding output. Reduce input length on HTTP 413.

### Evidence and limits

The local checks cover three JavaScript-like patterns and two log event categories. They are lightweight heuristics. Model selections prioritize checks, mark source matches, choose knowledge excerpts and order findings. Reports separate pending items and preserve original line numbers. A missing match does not certify security.

Code and log checks cover the full source. AI suggestions use chunks up to 2,700 UTF-8 bytes. Verification uses groups of ten, ordering uses groups of twenty. Stopped and failed tasks retain the draft and attachment for retry. The single attachment limit in regular chat remains 64,000 bytes.

A workflow retrieves up to three excerpts across questions and sources. Regular chat accepts one UTF-8 file per task. Selecting multiple files opens Project review. Use redacted data, never paste secrets, and inspect the export before sharing it.

After confirmation, a custom planner receives up to 1,500 bytes of task text. Custom stages may send excerpts of your task, attachment and recent chat to configured endpoints. A custom knowledge stage receives the question and matching temporary excerpts only. Retained notes are available to local rules and the built-in model. Automatic masking can miss sensitive information. Original tasks remain visible in the workspace. Review all destinations. For local-only operation choose **All local AI** or **All rules** and save.

## Optional GitHub login

Create an [OAuth app](https://github.com/settings/developers) with homepage `http://localhost:3721` and callback `http://localhost:3721/auth/callback`. Put `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in a private `.env` file. Restart with `node --env-file=.env server.mjs` or Docker Compose. Without both variables the default is guest mode. Setting only one prevents startup.

OAuth requests public identity only, uses state and PKCE, and stores sessions in memory for eight hours. Static assets are public. This is a single-user loopback application. Keep it off public networks.

## Development

- `npm test` runs 79 automated tests, including retrieval, citations, project lookup, storage, concurrent updates, streaming and exports. `node scripts/oauth-check.mjs` checks redirect parameters and rejection of invalid state using dummy credentials on port 3782.
- `server.mjs` handles HTTP and login. `local.mjs` starts and stops the Windows inference worker. `history.mjs` handles SQLite persistence. The client and project page are in `public/`.
- [Express](https://github.com/expressjs/express), [Helmet](https://github.com/helmetjs/helmet) and [Lucide](https://github.com/lucide-icons/lucide) supply the web framework, HTTP headers and interface icons.
- This source is released under the [ISC license](LICENSE). Dependencies and optional downloads retain their respective licenses.

Validated on Windows with Microsoft Edge and a 4 GB RTX 3050 Laptop GPU. The sample GIF uses actual local runs with shortened waits. Docker and a live GitHub account were not tested.
