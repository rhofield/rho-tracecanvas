# Codeflow

Local-first visual code comprehension: record a pytest execution of a Python project and explore it as an interactive workflow.

See `codeflow-implementation-plan.md` for the full plan.

## Layout

- `apps/web` — React + Vite + TypeScript frontend (npm workspace)
- `packages/contracts` — canonical trace schemas and generated types (npm workspace)
- `python/codeflow_agent` — recorder that runs inside the target project
- `python/codeflow_server` — FastAPI server and `codeflow` CLI
- `examples/` — sample projects to explore
- `tests/` — Python tests

## Setup

Requires Node 20+ with npm 11+ (`npm install -g npm@11`; npm 10 crashes resolving Vitest's peer dependencies), Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
npm install
uv sync
```

Run the Python tests with `uv run pytest` and the JavaScript checks with `npm test`.

Start the frontend dev server with `npm run dev` (it proxies `/api` to the local server on port 7420).

## Running

To try it on the bundled example project in one command:

```bash
npm run demo   # builds the UI and opens examples/basic_project
```

Or on any folder:

```bash
npm run build          # build the frontend once
uv run codeflow open . # start the server on http://127.0.0.1:7420 and open a browser
```

`codeflow open PATH` registers PATH as the workspace, serves the API under `/api` and the built UI at `/`. Use `--port` and `--no-browser` as needed. For frontend development, run the server and `npm run dev` side by side.
