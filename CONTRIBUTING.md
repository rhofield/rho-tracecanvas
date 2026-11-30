# Contributing to TraceCanvas

Thanks for your interest in improving TraceCanvas. Bug reports, ideas and pull requests are all welcome.

## Before you start

- **Bugs and ideas:** open an issue using one of the templates. For security problems, follow [SECURITY.md](SECURITY.md) instead.
- **Larger changes:** open an issue first so we can agree on the approach before you write code.
- Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements: Node 20+ with npm 11+ (`npm install -g npm@11`), Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
npm install
uv sync
```

Useful commands:

| Command | What it does |
| --- | --- |
| `npm run demo` | Build the UI and open the bundled example project |
| `npm run dev` | Frontend dev server (proxies `/api` to port 7420) |
| `uv run rho-tracecanvas open .` | Run the local server on a folder |
| `npm run check` | Everything CI runs: ESLint, Ruff, type checks, Vitest, pytest |
| `uv run ruff format .` | Format Python |

See [README.md](README.md#layout) for the repository layout.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Keep each PR focused on one change, and link the issue it addresses.
3. Add or update tests for behaviour changes.
4. Run `npm run check` and make sure it passes.
5. Fill in the PR template.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
