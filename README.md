# TraceCanvas

[![CI](https://github.com/rhofield/tracecanvas/actions/workflows/ci.yml/badge.svg)](https://github.com/rhofield/tracecanvas/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/tracecanvas)](https://pypi.org/project/tracecanvas/)
[![Python versions](https://img.shields.io/pypi/pyversions/tracecanvas)](https://pypi.org/project/tracecanvas/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Local-first visual code comprehension: record a pytest execution of a Python project and explore it as an interactive workflow.

Pick a test, record it, and replay the calls it made as a graph. Step through the run, see each function's inputs and outputs, and jump to the source. Everything runs on your machine, and recordings stay in `~/.tracecanvas`.

![TraceCanvas replaying a recorded test: the call graph in the centre, the inspector showing price_order's inputs, output and source on the right](docs/images/tracecanvas-canvas.png)

See [`docs/known-limitations.md`](docs/known-limitations.md) for what TraceCanvas does not (yet) record or show.

## Quickstart

Requires Node 20+ with npm 11+, Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/rhofield/tracecanvas && cd tracecanvas
npm install && uv sync
npm run demo          # builds the UI and opens the bundled example project
```

Pick a test in the explorer, press **Record selected test**, then use the replay controls or click a node to inspect it. To use it on your own project, see [Install](#install).

## Layout

- `apps/web` — React + Vite + TypeScript frontend (npm workspace)
- `packages/contracts` — canonical trace schemas and generated types (npm workspace)
- `python/tracecanvas_agent` — recorder that runs inside the target project
- `python/tracecanvas_server` — FastAPI server and `tracecanvas` CLI
- `examples/` — sample projects to explore
- `tests/` — Python tests

## Install

```bash
pip install tracecanvas          # or: uv tool install tracecanvas / pipx install tracecanvas
```

To build from source instead, make a wheel that contains the server, the recorder and the built UI, then install it as a tool:

```bash
npm install && npm run package          # builds apps/web/dist, then dist/tracecanvas-*.whl
uv tool install dist/tracecanvas-0.1.0-py3-none-any.whl   # or: pipx install dist/tracecanvas-*.whl
```

Then, in any Python project:

```bash
tracecanvas open .            # opens the UI in your browser
tracecanvas open . --trust    # skip the trust prompt for a project you trust
```

The project's tests run in the project's own interpreter: `.venv`, `venv` or `env` in the project folder, or the one named by `TRACECANVAS_PYTHON`, else TraceCanvas's own Python. That interpreter needs `pytest` and `pydantic>=2.7`; TraceCanvas says so when they are missing. Recordings are stored in `~/.tracecanvas` (set `TRACECANVAS_HOME` to move them). `tracecanvas open --help` lists the timeout and retention options.

## Development setup

Requires Node 20+ with npm 11+ (`npm install -g npm@11`; npm 10 crashes resolving Vitest's peer dependencies), Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
npm install
uv sync
```

Run everything CI runs (ESLint, Ruff, type checks, Vitest and pytest) with `npm run check`, or pieces of it with `npm run lint`, `npm test` and `uv run pytest`. Format Python with `uv run ruff format .`.

Start the frontend dev server with `npm run dev` (it proxies `/api` to the local server on port 7420). The server requires a session token, so give both processes the same one:

```bash
export TRACECANVAS_TOKEN=dev-only-token
uv run tracecanvas open . --no-browser   # terminal 1
npm run dev                          # terminal 2
```

## Running

To try it on the bundled example project in one command:

```bash
npm run demo   # builds the UI and opens examples/basic_project
```

Or on any folder:

```bash
npm run build          # build the frontend once
uv run tracecanvas open . # start the server on http://127.0.0.1:7420 and open a browser
```

`tracecanvas open PATH` registers PATH as the workspace, serves the API under `/api` and the built UI at `/`. The URL it prints contains a session token for that launch. The server only accepts API requests that carry the token, come from its own origin and name it in the `Host` header, so other websites cannot drive it. Use `--port` and `--no-browser` as needed. For frontend development, run the server and `npm run dev` side by side.

## Secret redaction

Recorded values are redacted on a best-effort basis before they are written to a trace. By default TraceCanvas hides values stored under names such as `password`, `token`, `api_key` or `authorization`, and strings that look like secrets (bearer tokens, private keys, JWTs, AWS/GitHub/Slack tokens). Add project rules (regular expressions) in the recorded project's `pyproject.toml`:

```toml
[tool.tracecanvas.redaction]
keys = ["^ssn$", "account_number"]   # names whose values are hidden
values = ["^acct-[0-9]{8}$"]          # string values that are hidden
defaults = true                       # false drops the built-in rules
```

For a single recording, pass `--tracecanvas-redact-key REGEX` or `--tracecanvas-redact-value REGEX` (repeatable). Redaction cannot recognise every secret, so treat traces as sensitive.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and report security issues as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
