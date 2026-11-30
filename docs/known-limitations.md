# Known limitations

TraceCanvas is an MVP. This page lists what it does not do, or does only partly, so a
recording is not read as more complete than it is. Limits are proposed defaults, not
benchmarked values.

## What gets recorded

- **pytest only.** Tests are found and run through pytest. unittest suites work when
  pytest can collect them; other runners (nose, ward, Django's runner) are not supported.
- **Only the test's call phase.** Fixture setup and teardown run but are not recorded
  (`metadata.phases` in the trace says so). Work done in fixtures does not appear on the
  canvas.
- **Project code only.** Calls into the standard library, `site-packages` and folders
  such as `.venv`, `build` or `node_modules` are not recorded. A project call made *from*
  library code (a callback, a framework handler) is recorded, but the library frames
  between them are not shown.
- **One thread, synchronous calls.** The recorder uses `sys.settrace` on the thread that
  runs the test. Work on other threads, in subprocesses or in other processes is not
  recorded. Generators, coroutines and async generators are recorded once, marked
  `incomplete` with an `unsupported` reason; their resumptions and `await` points are not
  followed, so async code is not meaningfully visualised yet.
- **No line or branch events.** Exit events carry the lines a call executed
  (`linesExecuted`), but there is no per-line timeline. Branch arms come from a static
  prototype index and are often `unknown`.
- **Timing is distorted.** Tracing slows code down (aim: under 3× on typical tests; it can
  be much worse for call-heavy code). Durations are useful for comparison within one
  recording, not as performance measurements. Code that depends on timing (timeouts,
  races) can behave differently while recorded.
- **Recording changes nothing else, as far as we know.** The primary invariant is that a
  test has the same outcome with and without recording. `scripts/real_repos.py` checks
  this on sample tests from real projects; it is not proven in general.

## Captured values

- **Bounded snapshots.** Values are serialised to depth 5, 100 items per container and
  2,000 characters per string. Deeper or longer data is truncated and marked as such.
  Objects with custom `__repr__` side effects may be called while snapshotting.
- **Only some adapters.** pandas, NumPy and similar types get a bounded summary when an
  adapter exists; other objects are shown by their attributes.
- **Redaction is best-effort.** Names like `password` or `token` and secret-looking
  strings are hidden, plus any project rules. It cannot recognise every secret: treat
  traces as sensitive data.
- **Whole-trace limits.** A trace stops at 100,000 events or about 100 MB; the run is then
  marked `incomplete` with the reason. Source embedded in a trace is capped at 1 MB per
  file and 8 MB in total; larger files fall back to the current file on disk.

## Static analysis

- Symbols, signatures and call references come from parsing source, never running it.
  Dynamic dispatch, decorators that replace functions, `getattr` and monkeypatching are
  resolved only when a simple rule matches (inherited methods, `super()`, annotated
  receivers); otherwise callers and callees are missing rather than guessed.
- Files over 1 MB and folders such as `.venv` or `build` are not indexed.
- A recording made against older source is flagged as stale (by file hash). Hover docs and
  navigation always describe the *current* source.

## Running tests

- **Trust is required and is not a sandbox.** Collecting tests imports project code, and
  recording runs it, with your user's permissions: network, files and credentials
  included. Only trust projects you would run `pytest` on yourself.
- **One recording at a time.** Runs queue and execute one after another. Cancelling or a
  timeout (default 300 s) sends Ctrl-C to pytest and its child processes, then kills them
  after 5 s; a partial trace is kept when pytest manages to write one.
- **The project's interpreter needs `pytest` and `pydantic>=2.7`.** TraceCanvas uses `.venv`,
  `venv` or `env` in the project folder, or `RHO_TRACECANVAS_PYTHON`, else its own Python. Other
  environment managers (conda, Poetry or Hatch environments outside the folder, tox) need
  `RHO_TRACECANVAS_PYTHON`. pydantic is loaded into the project's process and can conflict with a
  project that pins pydantic 1.
- Discovery results are cached until you press refresh in the Tests tab.

## Storage and the server

- Recordings live in `~/.rho-tracecanvas/runs` (`RHO_TRACECANVAS_HOME` moves them) as plain files. By
  default TraceCanvas keeps the last 50 runs per workspace, for up to 30 days and 1 GB in
  total (`--keep-runs`, `--max-age-days`, `--max-history-mb`).
- Open workspaces and trust decisions last for one server process; history persists.
- The server binds to `127.0.0.1` and has no authentication or origin checks yet. Do not
  expose it on a network interface (`--host 0.0.0.0`): anyone who can reach it can run
  the trusted project's tests and read its recordings and source.
- There is no live progress stream; the UI polls run state while a recording is active.

## Interface

- Replay is step-based; there is no time-proportional playback mode.
- Large scopes are wrapped into rows (over 16 calls) or laid out as plain rows of calls
  (over 400); the layered layout and edge labels are kept only for small graphs.
- Repeated calls from the same call site are grouped into one node; choose an invocation
  to see the others.
- Comparing runs and editing inputs to start a new run are not built.
- Tested in Chromium; other browsers are untested.
