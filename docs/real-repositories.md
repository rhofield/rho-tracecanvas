# Real-repository check (APP-07)

`scripts/real_repos.py` clones pinned releases of open-source projects, installs each
into its own virtualenv (with pytest and pydantic for the agent), collects the tests and
records an evenly spread sample. For each sampled test it compares the outcome without
TraceCanvas to the outcome while recording (the primary invariant), and validates the
trace against the contracts.

```bash
uv run python scripts/real_repos.py            # all projects, 15 tests each
uv run python scripts/real_repos.py --repo attrs -n 30
uv run python scripts/real_repos.py --local path/to/project
```

It runs third-party code with your permissions; use a development machine.

## Results, 2026-11-30 (macOS, Python 3.12, 8 tests per project)

| Project | Tests collected | Collect (s) | Sampled | Same outcome | Valid traces | Median overhead |
|---|---:|---:|---:|---:|---:|---:|
| toolz 1.0.0 | 204 | 5.7 | 8 | 8 | 8 | 1.4x |
| more-itertools 10.5.0 | 664 | 1.5 | 8 | 8 | 8 | 1.7x |
| boltons 24.1.0 | 419 | 2.6 | 8 | 8 | 8 | 1.7x |
| attrs 24.2.0 | 1334 | 3.4 | 8 | 8 | 8 | 1.9x |

Overhead is the wall time of the recorded pytest process over the plain one, so it
includes interpreter start-up and is only a rough guide.

## Findings

- **No outcome changed** across the 32 sampled tests, including unittest-style classes
  (more-itertools), heavily parametrised tests (attrs) and a test that uses threads and
  sockets (boltons `test_socketutils_netstring`, recorded on the main thread only).
- **The event limit works on real code.** toolz's `bench/test_curry.py::test_get_curried`
  makes over 50,000 calls; the trace stops at 100,000 events, is marked `incomplete`, and
  the test still passes. Through the UI that run took 19 s to record, produced an 84 MB
  trace, and opened in about 2 s in Chromium (about 580 MB of JS heap). Traces near the
  limit are usable but heavy.
- **Old suites may need an older pytest.** boltons 24.1.0's `conftest.py` uses the `path`
  hook argument removed in pytest 8, so collection fails with pytest 9. That is the
  project's incompatibility, not TraceCanvas's; the harness pins `pytest<8` for it, and the
  agent works with pytest 7.
- **The project interpreter needs pydantic.** None of these projects depend on it, so
  the harness installs it. In normal use TraceCanvas reports a missing pydantic clearly
  (APP-08).
