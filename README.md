# Fix-It: Human-in-the-Loop Web Testing Assistant

Fix-It helps a human tester inspect a web page, design test cases, generate Playwright tests (Page Object Model), run the approved tests in a separate browser runner, and repair the tests after the page changes. A local open-source model (Ollama) does the writing; the tester reviews and approves every step.

Course project for *Generative AI for Software Testing* (Fall 2026). The full design is in [docs/project-spec.md](docs/project-spec.md); the original Phase 1 design is in `Testing_Assistant_Project_Report.pdf` and `Web_Testing_Assistant_Architecture.pdf`.

---

## Contents

1. [How it works](#1-how-it-works)
2. [Requirements](#2-requirements)
3. [Setup](#3-setup)
4. [Running](#4-running)
5. [Workflow walkthrough](#5-workflow-walkthrough)
6. [Model and resources](#6-model-and-resources)
7. [Safety and isolation](#7-safety-and-isolation)
8. [Limitations](#8-limitations)
9. [Tests](#9-tests)
10. [Repository layout](#10-repository-layout)

---

## 1. How it works

```text
 Browser (tester)
      │
      ▼
 Frontend  ── Next.js, http://localhost:3000
      │  REST + JWT
      ▼
 Backend   ── FastAPI, http://localhost:8000 ──► SQLite (Backend/FixIt.db)
      │  │                                    └► Backend/artifacts/ (screenshots, frozen bundles, traces)
      │  └── HTTP ──► Ollama (local model, http://127.0.0.1:11434)
      │
      │  job.json / result.json in runner/jobs/<uuid>/
      ▼
 Runner    ── separate Python process per job, Playwright (visible Chromium) + behave
```

* **Frontend** shows the findings and collects every decision.
* **Backend** owns the database, authentication, approval checks, prompt building, code validation and maintenance matching. It is the only part that talks to the model.
* **Runner** does browser work only (inspect a page, open link targets, run one test). It never touches the database and gets no backend secrets.
* **Ollama** runs the model locally. No paid API is used.

### Approval gates

| Gate | What the tester approves | Enforced by |
| :--- | :--- | :--- |
| 1 | Each proposed test case (purpose, steps, expected result, Gherkin) | `TestCase.approved_at`; editing what a case tests clears it |
| 2 | The exact code bundle that will run, identified by its SHA-256 hash | `TestRun.code_bundle_hash`; files are re-hashed before running; every rerun needs a new approval |
| 3 | Each locator repair after a rescan, with its evidence and diff | `POST /snapshots/{id}/repairs/apply`; ambiguous matches need the tester's choice |

---

## 2. Requirements

| Tool | Version used | Notes |
| :--- | :--- | :--- |
| Python | 3.13 | Backend and runner |
| Node.js | 22 (20.9+ needed by Next.js 16) | Frontend |
| Ollama | recent | [ollama.com](https://ollama.com), runs the model locally |
| GPU | recommended | A 7B model runs on CPU too, but much more slowly |

Developed and tested on Windows 11. The commands below are for PowerShell; on macOS/Linux use `source venv/bin/activate` instead of `venv\Scripts\activate`.

---

## 3. Setup

Run these once, from the project root.

### 3.1 Model (Ollama)

```powershell
ollama pull qwen2.5-coder:7b
ollama pull qwen2.5-coder:1.5b   # optional smaller fallback (not benchmarked)
```

Ollama must be running (`ollama serve`, or the Ollama desktop app) whenever you use the assistant.

### 3.2 Backend

```powershell
cd Backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
alembic upgrade head        # creates / updates FixIt.db
```

`Backend/.env` holds the settings. Every variable (defaults in `app/core/config.py`):

| Variable | Default | Meaning |
| :--- | :--- | :--- |
| `SQLALCHEMY_DATABASE_URL` | (required) | `sqlite:///./FixIt.db`, relative to `Backend/` |
| `JWT_SECRET` | (required, ≥ 32 chars) | Signs login tokens |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` | Login lifetime |
| `FRONTEND_ORIGIN` | `http://localhost:3000` | Allowed CORS origin |
| `RUNNER_PYTHON` | empty = backend's Python | Python used to start the runner |
| `RUNNER_HEADLESS` | `false` | `false` = visible browser |
| `INSPECTION_TIMEOUT_SECONDS` | `90` | Whole inspection job |
| `TEST_TIMEOUT_SECONDS` | `120` | Per test case (max 600) |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama server |
| `OLLAMA_MODEL` | `qwen2.5-coder:7b` | Default model (others can be picked in the UI) |
| `LLM_TIMEOUT_SECONDS` | `180` | Per model call (the first call also loads the model) |
| `LLM_TEMPERATURE` | `0.2` | Low = more predictable answers |
| `LLM_NUM_CTX` | `8192` | Context window in tokens |

### 3.3 Runner

The runner uses the backend's Python unless `RUNNER_PYTHON` is set, so install its packages into the same virtual environment:

```powershell
# still inside Backend\ with venv active
pip install -r ..\runner\requirements.txt
python -m playwright install chromium
```

### 3.4 Frontend

```powershell
cd Frontend\my-app
npm install
copy .env.example .env.local   # sets NEXT_PUBLIC_API_URL=http://localhost:8000
```

---

## 4. Running

Three terminals:

```powershell
# 1. model
ollama serve

# 2. backend (from Backend\, venv active)
uvicorn app.main:app --reload --port 8000

# 3. frontend (from Frontend\my-app\)
npm run dev
```

Open http://localhost:3000, register an account, and add the URL of the website under test. API docs: http://localhost:8000/docs. Health check: http://localhost:8000/health.

Start the backend from `Backend/`: the database path in `.env` is relative to it.

---

## 5. Workflow walkthrough

This follows the brief's required demonstration sequence.

| # | Step | Where in the UI | Backend |
| :--- | :--- | :--- | :--- |
| 1 | **Inspect** the page in a visible browser: interactive elements, labels, attributes, ranked locator candidates with match counts, screenshot | Dashboard → URL → inspect page | `POST /websites/{id}/snapshots` |
| 2 | **Choose scope**: select elements, test type (`smoke` / `regression`), goal, known requirements. Optionally open link targets to record where links go | Inspect page | `PUT /snapshots/{id}/scope`, `POST /snapshots/{id}/link-destinations` |
| 3 | **Generate cases** grounded in the selected elements; the model also asks clarification questions. Answers become confirmed requirements; cases can't be approved while a question is open | Test cases page | `POST /snapshots/{id}/test-cases/generate`, `/questions` |
| 4 | **Edit and approve cases** (Gate 1) | Test cases page | `PUT /test-cases/{id}`, `/approve`, `/decline` |
| 5 | **Generate and review code**: Gherkin + behave steps (model) + page object (built from observed locators). Static validation shows errors before running; code can be edited in Monaco | Test cases page → code view | `POST /test-cases/{id}/generate-code`, `PUT /test-cases/{id}/code` |
| 6 | **Approve execution** (Gate 2) of the exact bundle hash, then run in the visible browser | Run approval dialog | `POST /snapshots/{id}/runs/preview`, `POST /snapshots/{id}/runs` |
| 7 | **Inspect results**: pass/fail per case and step, failed step, error, screenshot, Playwright trace | Run page | `GET /runs/{id}`, `/results/{id}/screenshot`, `/trace` |
| 8 | **Feedback, revise, rerun**: edit the case or code (new revision), approve again, rerun | Run page → test cases | same as 4–6 |
| 9 | **Rescan** the modified page; compare with the earlier inspection: unchanged / changed / ambiguous / missing, with supporting and conflicting evidence | Test cases page → Rescan → new inspection → maintenance page | `POST /websites/{id}/snapshots`, `GET /snapshots/{id}/maintenance` |
| 10 | **Repair** (Gate 3): preview the page-object diff, choose a candidate for ambiguous matches, apply. Only locators change; steps and assertions stay the same. Then rerun (needs Gate 2 again) | Maintenance page | `/repairs/preview`, `/repairs/apply` |
| 11 | **Versions**: list revisions, text diff between any two, restore an earlier one as a new revision | Version history panel | `/test-cases/{id}/versions`, `/diff`, `/restore` |
| 12 | **Model usage**: per call model, tokens (with source), response time, prompt and answer; page average response time | Inspect page → usage table | `GET /snapshots/{id}/llm-calls` |

---

## 6. Model and resources

| Item | Value |
| :--- | :--- |
| Runtime | Ollama, local, free |
| Default model | `qwen2.5-coder:7b`: Qwen2.5-Coder, 7.6B parameters, Q4_K_M quantization, 4.7 GB, digest `dae161e27b0e`, Apache 2.0. Any installed Ollama model can be chosen per call in the UI (`qwen2.5-coder:1.5b` is an optional smaller fallback, not benchmarked) |
| Settings | temperature 0.2, context 8192 tokens, timeout 180 s |
| Output format | JSON schema sent to Ollama (`format`), answer validated again with Pydantic |
| Model calls | `inspection` (summary), `cases` (test case proposals), `code` (behave steps, plus at most one automatic fix-up call if validation fails) |
| Not done by the model | page objects (built from observed locators), code validation, maintenance matching and repairs (rule-based scoring of evidence) |

**Token counts and timing.** Every call is stored as an `LLMCall` row, success or error, with its model digest, prompt, answer, `duration_ms` (model time only, separate from browser/test time), and token counts. Counts come from Ollama (`prompt_eval_count`, `eval_count`) and are labelled `runtime`; when Ollama does not report them (e.g. the prompt was cached), they are estimated and labelled `estimated`. The page average response time counts successful calls only.

**Reused vs fresh results.** The assistant has no result cache: every model call shown is a fresh call. Ollama may reuse its own prompt cache internally, which is why some token counts are labelled `estimated`.

**Hardware.** Laptop with an Intel Core i7-14650HX, 32 GB RAM, and an NVIDIA GeForce RTX 4060 GPU with 8 GB VRAM (50 W power limit), on Windows 11.

**Measured performance.** These numbers come from the 28 successful model calls logged in `LLMCall` between 2026-11-20 and 2026-12-15, all with `qwen2.5-coder:7b` on the machine above. All token counts were reported by Ollama (`runtime`); none were estimated. No call failed.

| Purpose | Calls | Avg response time | Min – max | Avg input / output tokens |
| :--- | ---: | ---: | ---: | ---: |
| `cases` (test case proposals) | 5 | 15.5 s | 14.2 – 18.0 s | 4 893 / 495 |
| `code` (behave step definitions) | 22 | 3.9 s | 2.7 – 5.7 s | 1 604 / 134 |
| `inspection` (selection summary) | 1 | 84.3 s | n/a | 4 811 / 1 515 |

The single `inspection` call is not representative. It was the first call of a session, so its time probably includes loading the model into GPU memory, and it produced a long answer. Most of the response time goes into generating the output: `cases` produce about 4× more output tokens than `code` and take about 4× longer.

To repeat the measurement from `Backend\` (read-only):

```powershell
python -c "import sqlite3; c=sqlite3.connect('file:FixIt.db?mode=ro', uri=True); [print(r) for r in c.execute('SELECT model_name, purpose, COUNT(*), ROUND(AVG(duration_ms)/1000.0,1), ROUND(AVG(input_tokens)), ROUND(AVG(output_tokens)) FROM LLMCall WHERE status=\'success\' GROUP BY model_name, purpose')]"
```

**Limits.** No rate limits (local model). One model call at a time per request; the first call after a pause is slower because Ollama loads the model into memory. The 4.7 GB Q4_K_M model fits in the 8 GB of VRAM, together with the 8 192-token context. Prompts include at most 60 selected elements to stay inside the context window.

---

## 7. Safety and isolation

* **Separate runner process.** Every browser job runs in its own `python -m runner_app.main` process with a timeout, so a crash or hung page never takes down the backend. Only one browser job runs at a time (`409` otherwise).
* **No secrets in the runner.** `JWT_SECRET` and the database URL are removed from the runner's environment.
* **Minimal environment for test code.** The behave process that runs generated code gets only the variables Python, Playwright and the browser need to start (Windows system, temp and user folders; the display on Linux). Its `PATH` holds only Python's own folder, so no other program can be started by name (`runner_app/test_executor.py`).
* **Target restriction.** Pages must have the same scheme and host as the registered website, checked by the backend and again by the runner (`job_schema.py`). During inspection, link observation and test runs, page navigations to other hosts are blocked; link observation and test runs also block known ad and tracker hosts.
* **Fixed job types.** The runner accepts only `inspect`, `run_test` and `observe_links`, with bounded timeouts.
* **Generated code is checked before it can run.** Static checks only (the code is never imported by the backend): Gherkin parser, Python `ast`, every step bound to exactly one definition, imports limited to `behave`, `playwright.sync_api` and `re`; no `open`, `eval`, `exec`, `compile`, `__import__`, `getattr`/`setattr` (called or merely referenced) and no `__` names or attributes; no Playwright methods that read or write local files, run scripts or open other pages (`set_input_files`, `screenshot`, `pdf`, `save_as`, `new_page`, `launch`, `evaluate_handle`, …) and no `str.format`; from behave's `context` only `page`, `po`, `table` and `text`, so step code can't reach the browser objects or change the result record; elements used only through the page object, page-object locators must be observed and unique, `Then` steps must assert.
* **Frozen bundles.** The approved files are hashed; a changed file blocks the run.
* **Page content is data.** Prompts wrap page text in `<<<PAGE_DATA … PAGE_DATA>>>` and tell the model it is data, not instructions; the model's answers are validated against the observed elements; element IDs outside the tester's selection are removed with a warning.

---

## 8. Limitations

* **No OS-level sandbox.** The runner is a separate process, not a container. Filesystem access and host commands are controlled by the code checks and the minimal environment above, which close the obvious ways out, but generated test code still runs with the current user's permissions and there are no CPU/memory limits. A container would be the real sandbox.
* **One page per inspection, main frame only.** Elements inside iframes are not inspected. At most 300 visible interactive elements are recorded per page.
* **Inspection is synchronous.** The request waits for the browser (up to 90 s). Test runs are asynchronous and polled.
* **Link targets** are observed by opening the link's `href`; links that only run JavaScript are not covered.
* **Maintenance is rule-based.** Matching scores evidence (test id, id, accessible name, href, attributes, label, form). Missing elements are reported, not repaired; repairs change locators only, never steps or assertions. An earlier version can only be restored onto the same inspection, because its locators belong to that page.
* **Small local model.** A 7B model sometimes writes invalid or weak code. The assistant gives it one automatic fix-up attempt, then the tester edits the code or regenerates.
* **Test types** are `smoke` and `regression` only.
* **Dashboard** shows the website count and the overall pass rate (all runs of all websites); there is no recent-runs list there; runs are listed on each website's history page.
* **Local single-machine setup.** SQLite, JWT without refresh tokens (60-minute sessions), backend and runner on the same machine.

---

## 9. Tests

```powershell
cd Frontend\my-app
npm test        # schema and API-client tests (tsx --test)
npm run lint
```

---

## 10. Repository layout

```text
Backend/            FastAPI app, SQLite database, Alembic migrations, artifacts/
  app/routers/      HTTP endpoints
  app/services/     workflow logic (inspection, test cases, code, runs, maintenance, chat, llm)
  app/codegen/      page objects, code validation, frozen bundles
  app/llm/          Ollama client, prompts, guidelines, output schemas
  app/integrations/ runner_client.py (starts runner jobs)
runner/             browser runner (inspector, link observer, test executor)
Frontend/my-app/    Next.js app (app/, components/, hooks/api/, lib/, stores/)
docs/               project-spec.md (requirements, design, API, database)
```
