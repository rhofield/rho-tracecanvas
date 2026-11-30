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

Requires Node 20+, Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
npm install
uv sync
```

Run the Python tests with `uv run pytest` and the JavaScript checks with `npm test`.
