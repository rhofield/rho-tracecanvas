# Codeflow — Visual Codebase Explorer

> Implementation plan for a local-first, n8n-style tool for understanding and verifying AI-generated software through interactive code graphs and recorded execution replay.

## 1. Product definition

Build a developer tool that automatically converts an existing codebase into an interactive workflow, allowing developers to explore, execute and understand software without reading every line of its implementation. The primary use case is understanding and verifying code written by AI coding agents.

### Product principles

- **Code is the source of truth:** workflows are generated, not manually authored.
- **Runtime-first:** show observed behaviour before modelling possible behaviour.
- **Progressive disclosure:** start with high-level behaviour and drill into implementation details.
- **Data visibility:** make arguments, outputs, mutations and transformations easy to inspect.
- **Non-destructive replay:** replay never executes underlying code again.
- **Language extensibility:** start with Python, keeping language-specific instrumentation separate from shared contracts.
- **Local-first:** source and captured execution data remain on the developer's machine by default.

## 2. MVP scope

The first version works against existing synchronous Python projects with pytest tests, without requiring users to rewrite application code or manually define workflows.

| Feature | MVP | Later |
|---|:---:|:---:|
| Open a local repository | Yes | |
| Discover Python functions and classes | Yes | |
| Discover pytest tests | Yes | |
| Generate n8n-style workflow graphs | Yes | |
| Record function calls | Yes | |
| Highlight executed nodes and connections | Yes | |
| Automatic playback and timeline scrubbing | Yes | |
| Inspect arguments, return values and exceptions | Yes | |
| Hover for signatures and docstrings | Yes | |
| Drill into nested function calls | Yes | |
| View and jump to source code | Yes | |
| Static analysis of unexecuted branches | Limited | |
| Compare test executions | | Yes |
| Rich DataFrame and tensor visualisations | | Yes |
| Statement-level execution | | Yes |
| Edit input and rerun | | Yes |
| Git behavioural diffs | | Yes |
| TypeScript support | | Yes |
| Distributed service tracing | | Yes |
| AI-generated explanations | | Yes |

**MVP hypothesis:** Can a developer understand an unfamiliar feature more quickly by visually replaying its tests than by reading its source code?

## 3. User interface design

The workflow canvas is the primary interface. Borrow n8n's infinite dotted canvas, rounded nodes, curved connections, input/output ports, pan and zoom, minimap, nested workflows and execution indicators. Combine these with IDE source navigation and a time-travel debugger.

### 3.1 Layout

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Codeflow / workspace / feature                  Explore | Runs | Run test │
├─────────────────┬───────────────────────────────────┬────────────────────┤
│ WORKSPACE       │ WORKFLOW CANVAS                   │ NODE INSPECTOR     │
│  src/           │                                   │ predict()          │
│   inference/    │   Request → Validate → Predict    │ model.py:42        │
│    model.py     │                  │        ├→ High  │                    │
│    features.py  │                  ↓        └→ Low   │ Data | Source | Info│
│  tests/         │                Reject             │                    │
│                 │                                   │ Input: [0.35, 0.8] │
│ TEST CASES      │   Green: completed path           │ Output: 0.87       │
│  positive       │   Amber: active operation         │ Duration: 12.4 ms  │
│  negative       │   Grey: other possible paths      │                    │
│  invalid        │   Red: exceptional path           │ Expand function ↳  │
├─────────────────┴───────────────────────────────────┴────────────────────┤
│ REPLAY     Reset | Back | Play/Pause | Step   ●──●──●──○──○    Speed 1×   │
└──────────────────────────────────────────────────────────────────────────┘
```

| Component | Responsibilities |
|---|---|
| Repository explorer | Navigate modules, classes, functions and entry points |
| Test explorer | Discover, search, select and execute tests |
| Workflow canvas | Nodes, edges, execution states and nested workflows |
| Node inspector | Source, documentation, arguments, returns and exceptions |
| Execution timeline | Play, pause, step, scrub and speed |
| Breadcrumb navigation | Navigate into and out of nested functions |
| Execution history | Access previous recordings |
| Search | Find symbols and jump to their graph representation |

### 3.2 Interaction model

| Interaction | Behaviour |
|---|---|
| Hover node | Signature, docstring and type information |
| Hover connection | Preview data where a dependency is established |
| Click node | Inspect captured arguments, output, source and duration |
| Double-click node | Open internal workflow |
| Click connection | Inspect known relationship and associated data |
| Run test | Record execution, then animate the workflow |
| Scrub timeline | Move backwards and forwards without re-execution |
| Collapse node | Hide implementation complexity |
| Edit input (later) | Start a new explicitly triggered run |
| Compare runs (later) | Highlight behavioural differences |

### 3.3 Node types and visual states

MVP node types: entry point, function, exception, return and subworkflow. Add conditional, loop, database and external API nodes as supported by the analyser and adapters.

| State | Colour | Meaning |
|---|---|---|
| Not executed | Grey | Not yet observed at current replay position, or potential unexecuted path |
| Executing | Amber | Active invocation |
| Completed | Green | Successfully returned |
| Exception | Red | Invocation terminated by an exception |
| Selected | Blue outline | Currently being inspected, independent of execution state |

Connections animate with moving pulses or dashed-line motion. Completed paths stay green. A selected node can be inspected without changing playback position. Provide icons or labels as well as colours for accessibility.

```mermaid
flowchart LR
    A[Request] --> B[Validate]
    B --> C[Normalise]
    C --> D[Predict]
    D --> E{Threshold}
    E -->|True| F[Positive]
    E -->|False| G[Negative]
    B -->|Error| H[Reject]
    classDef done fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef active fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef pending fill:#f1f5f9,stroke:#94a3b8,color:#475569
    class A,B,C done
    class D active
    class E,F,G,H pending
    linkStyle 0,1,2 stroke:#16a34a,stroke-width:3px
```

The diagram is illustrative. The application generates and animates graphs from real recordings; alternate branches require static evidence or other observed runs.

## 4. System architecture

Separate language analysis and instrumentation, canonical execution data, graph projection, and UI rendering.

```mermaid
flowchart TD
    Repo[Python repository] --> Static[Static analyser: AST and symbol index]
    Pytest[pytest execution] --> Recorder[Runtime recorder: tracing and snapshots]
    Static --> Model[Canonical data model]
    Recorder --> Model
    Model --> Storage[SQLite, trace files and source snapshots]
    Storage --> Projection[Graph projection engine]
    Projection --> API[Local API]
    Storage --> API
    API --> UI[React application]
    UI --> Canvas[Workflow canvas]
    UI --> Replay[Replay engine]
    UI --> Inspector[Data and source inspector]
```

### 4.1 Technology stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React + TypeScript | Application UI |
| Build tooling | Vite | Frontend development |
| Graph rendering | `@xyflow/react` | Interactive canvas |
| Automatic layout | ELK.js | Node positioning |
| State management | Zustand | Selection, replay and navigation |
| Server state | TanStack Query | API queries and caching |
| Styling | Tailwind CSS | UI styling and dark mode |
| Code viewer | Monaco | Syntax-highlighted source |
| Backend | Python + FastAPI | Local API |
| Runtime tracing | `sys.settrace` | Calls, frames, returns, exceptions |
| Future tracing backend | `sys.monitoring` | Lower-overhead Python 3.12+ instrumentation |
| Static analysis | Python `ast` | Symbols and source metadata |
| Test integration | pytest plugin | Discover and record tests |
| Data validation | Pydantic | Backend schemas |
| Persistence | SQLite + JSONL | Metadata and execution recordings |
| Frontend testing | Vitest + Playwright | Unit and end-to-end tests |
| Backend testing | pytest | Recorder and projection tests |
| Editor integration (later) | VS Code extension API | Cursor integration |

### 4.2 Deployment

Start with a standalone local web application rather than Electron or an IDE extension. Proposed CLI:

```bash
codeflow open .
```

Start the local backend and open a browser. The standalone canvas gives more space and simplifies development; the frontend can later be reused in an editor webview.

## 5. Repository structure

```text
codeflow/
├── apps/
│   └── web/
│       └── src/
│           ├── canvas/
│           │   ├── nodes/
│           │   ├── edges/
│           │   └── layout/
│           ├── explorer/
│           ├── inspector/
│           ├── replay/
│           ├── executions/
│           ├── api/
│           └── stores/
├── packages/
│   └── contracts/
│       ├── schemas/
│       └── generated/
├── python/
│   ├── codeflow_agent/
│   │   ├── tracing/
│   │   ├── serialization/
│   │   ├── analysis/
│   │   ├── adapters/
│   │   └── pytest_plugin.py
│   └── codeflow_server/
│       ├── api/
│       ├── graph/
│       ├── storage/
│       ├── services/
│       └── cli.py
├── examples/
│   ├── basic_project/
│   ├── fastapi_project/
│   └── ml_pipeline/
├── tests/
│   ├── integration/
│   ├── golden_traces/
│   └── e2e/
├── docs/
│   └── architecture/
├── AGENTS.md
└── README.md
```

The agent runs inside the target project's Python environment; the server may use its own environment. Initially communicate through versioned trace files. Generate Python and TypeScript contracts from one canonical schema rather than manually maintaining duplicate definitions.

## 6. Core data model

A function definition, an individual execution of that function, and its representation on the canvas are different concepts. One symbol might be called from three locations, invoked 100 times in a test, and appear as one collapsed node.

### 6.1 Entities

| Entity | Description |
|---|---|
| Workspace | Repository, configuration and interpreter |
| SourceRevision | Source version associated with recording |
| Symbol | Function, class, method or module definition |
| CallSite | Location from which a function is invoked |
| TestCase | Discoverable test, including parametrised variants |
| ExecutionRun | One recorded test execution |
| Invocation | One execution of a function |
| TraceEvent | Individual event in an execution |
| ValueSnapshot | Captured argument, return or variable state |
| GraphNode | Visual projection of entities |
| GraphEdge | Visual relationship between nodes |

### 6.2 Example TypeScript contracts

```typescript
interface Symbol {
  id: string;
  revisionId: string;
  language: string;
  name: string;
  qualifiedName: string;
  kind: "function" | "method" | "class" | "module";
  filePath: string;
  startLine: number;
  endLine: number;
  signature?: string;
  docstring?: string;
  parentSymbolId?: string;
}

interface Invocation {
  id: string;
  runId: string;
  symbolId: string;
  parentInvocationId?: string;
  callSiteId?: string;
  startTimeNs: string;
  endTimeNs?: string;
  inputSnapshotId?: string;
  outputSnapshotId?: string;
  exceptionSnapshotId?: string;
  status: "running" | "returned" | "raised" | "incomplete";
  threadId: string;
  taskId?: string;
}

type TraceEventType =
  | "call" | "return" | "exception" | "unwind"
  | "branch" | "line" | "mutation" | "suspend" | "resume";

interface TraceEvent {
  id: string;
  runId: string;
  sequence: number;
  timestampNs: string;
  type: TraceEventType;
  invocationId: string;
  symbolId: string;
  parentInvocationId?: string;
  line?: number;
  snapshotId?: string;
  metadata?: Record<string, unknown>;
}

interface ValueSnapshot {
  id: string;
  type: string;
  representation: string;
  encoding: "json" | "summary" | "artifact";
  value?: unknown;
  sizeBytes?: number;
  truncated: boolean;
  redacted: boolean;
  metadata?: Record<string, unknown>;
}
```

Use strings for nanosecond timestamps to avoid JavaScript integer precision loss. Keep snapshots separate for lazy loading, deduplication and type-specific rendering. The event schema is extensible; not every event type is required for the MVP.

## 7. Runtime recording engine

### 7.1 Execution lifecycle

```mermaid
flowchart TD
    A[Select test and interpreter] --> B[Launch pytest subprocess]
    B --> C[Register recording plugin and tracing callbacks]
    C --> D[Execute test and capture events]
    D --> E[Finalise trace, source revision and test result]
    E --> F[Generate hierarchical workflow]
    F --> G[Replay recorded events in browser]
```

### 7.2 pytest integration

Implement a plugin for structured discovery, recording boundaries and results. Conceptual commands:

```bash
python -m pytest --collect-only -q

python -m pytest \
  tests/test_prediction.py::test_positive_prediction \
  -p codeflow_agent.pytest_plugin \
  --codeflow-record \
  --codeflow-output=/path/to/trace
```

Use structured plugin output rather than terminal parsing. Relevant hooks include `pytest_collection_modifyitems`, `pytest_runtest_protocol`, `pytest_runtest_call`, and `pytest_runtest_makereport`. Define whether setup/teardown are captured, and label those phases separately if included. Preserve expected pytest exceptions and test outcome independently of individual invocation outcomes.

### 7.3 Python instrumentation

Start with `sys.settrace` for a correctness-first implementation.

| Event | Capture |
|---|---|
| Call | Function identity, parent invocation, arguments |
| Return | Return value, timestamp |
| Exception | Type, message, location |
| Line | Optional source-level execution information |
| Unwind | Invocation terminated by escaping exception (derived when using `sys.settrace`) |

Restrict tracing to workspace source directories. Exclude standard libraries, virtual environments and third-party dependencies by default. Trace one test at a time, capture function boundaries rather than all local variables, distinguish handled exceptions from unwind, and mark unsupported or incomplete traces explicitly.

Python's `sys.settrace` does not directly expose a separate unwind event; handle exception/return semantics carefully and validate them with golden tests. Investigate `sys.monitoring` on Python 3.12+ once correctness is established. Generators, coroutines, threads and subprocesses are outside the first synchronous recorder's scope; do not silently represent them as ordinary synchronous calls.

### 7.4 Value serialization

```python
from typing import Protocol

class ValueSerializer(Protocol):
    def supports(self, value: object) -> bool: ...
    def serialize(self, value: object) -> ValueSnapshot: ...
```

| Type | Initial representation |
|---|---|
| Primitive | Full value subject to limits |
| Dict | Bounded JSON tree |
| List, tuple, set | Bounded collection |
| Dataclass | Supported fields |
| Pydantic model | Safe field inspection |
| Arbitrary object | Type and bounded summary |
| Exception | Type, message and traceback |
| NumPy array | Shape, dtype and small sample |
| Pandas DataFrame | Columns, shape and sample |
| PyTorch tensor | Shape, dtype, device and optional sample |

Basic containers and primitives are the MVP priority; rich ML-specific adapters can follow. Snapshot at capture time rather than retaining references to mutable objects. For in-place modifications, the pre-call snapshot must remain unchanged. Capturing post-call argument snapshots can later reveal mutations even when the return value is `None`.

| Configurable capture limit | Starting default |
|---|---:|
| Object depth | 5 |
| Collection items | 100 |
| String length | 2,000 characters |
| Individual snapshot | 64 KB |
| Trace size | 100 MB |
| Trace events | 100,000 |

Detect circular references, redact secrets, truncate large values and avoid automatically invoking arbitrary properties or custom representation methods. These limits are proposed, not benchmarked.

## 8. Graph generation engine

The graph is a projection of execution data, not the primary data structure. The same recording can be represented at different levels of abstraction.

### 8.1 Graph modes

- **Execution workflow:** ordered operations within a selected execution scope; default n8n-style view.
- **Call graph:** parent-child relationships between function invocations.
- **Data flow:** confirmed or explicitly inferred relationships between inputs, transformations and outputs; progressively introduced after the MVP.

```mermaid
flowchart LR
    A[Validate] --> B[Predict] --> C[Respond]
```

```mermaid
flowchart TD
    A[predict_endpoint] --> B[validate]
    A --> C[predict]
    A --> D[respond]
```

### 8.2 Edge semantics

Consider:

```python
def process(data):
    a = validate(data)
    b = fetch_config()
    c = transform(a, b)
    return c
```

Execution order:

```mermaid
flowchart LR
    V[validate] --> F[fetch_config] --> T[transform]
```

Data dependencies:

```mermaid
flowchart LR
    V[validate] -->|a| T[transform]
    F[fetch_config] -->|b| T
```

| Edge type | Meaning |
|---|---|
| `calls` | Function invokes another function |
| `next` | Execution proceeds to another operation |
| `returns_to` | Execution returns to caller |
| `data_dependency` | Operation supplies data to another |
| `branch_true` | Conditional true path |
| `branch_false` | Conditional false path |
| `exception` | Exceptional control flow |

**Do not imply data dependency just because two functions execute sequentially.** Function boundary snapshots alone do not establish full data lineage. Additional static analysis or targeted instrumentation is required.

### 8.3 Projection algorithm

1. Reconstruct the invocation tree from recorded events.
2. Select a root invocation.
3. Find its immediate child invocations.
4. Order them by execution sequence.
5. Generate visual nodes for invocations or invocation groups.
6. Generate execution-order edges.
7. Mark nodes containing further nested invocations.
8. Apply ELK layout.
9. Associate nodes and edges with trace event IDs.

Double-clicking a node changes the selected root invocation. Preserve breadcrumb navigation and global playback position when switching scope. Keep graph positions stable while replaying a given projection.

### 8.4 Repeated calls

```python
for item in items:
    validate(item)
    transform(item)
```

Avoid producing 1,000 visually identical nodes for 500 iterations. Group repeated calls by call site and execution context, not name alone. Offer an invocation selector, execution counts and a link to the individual invocation's captured data. Explicit loop grouping can be added once static analysis identifies the corresponding loop.

```mermaid
flowchart LR
    subgraph L[Loop — 500 iterations]
      V[validate ×500] --> T[transform ×500]
      T -.-> V
    end
```

## 9. Execution replay engine

Implement a deterministic state machine independently of React Flow.

```typescript
interface ReplayState {
  runId: string;
  cursor: number;
  playing: boolean;
  speed: number;
  activeInvocationIds: Set<string>;
  completedInvocationIds: Set<string>;
  failedInvocationIds: Set<string>;
  traversedEdgeIds: Set<string>;
}
```

### 9.1 Event processing

| Event | Visual effect |
|---|---|
| Function call | Highlight incoming edge and activate node |
| Function return | Mark complete and expose return value |
| Branch | Highlight selected branch |
| Exception | Display exception indicator |
| Unwind | Mark invocation as failed |
| Nested invocation | Update subworkflow execution state |
| End of execution | Stop and display test result |

### 9.2 Controls

- Play, pause, restart and adjustable speed.
- Forward and reverse step, including step into, over and out.
- Timeline scrubbing and jump to exception or completion.
- Independent node selection and invocation inspection.
- Keep cursor and active execution state when navigating nested workflows.

Initially, seeking backwards can reconstruct state by processing events from the start. For large traces, generate periodic checkpoints and process only events after the closest checkpoint. Never re-execute application code when seeking or replaying.

### 9.3 Timing modes

| Mode | Behaviour |
|---|---|
| Step-based (default) | Each important operation receives a visible animation interval |
| Time-based | Preserve relative execution timing with adjustable speed |

Optimise for comprehension rather than performance profiling. Function calls measured in microseconds still need enough visual time to be understood.

## 10. Static analysis engine

### 10.1 Symbol indexing

Parse files with Python `ast` without importing or executing them. Extract functions, methods, classes, signatures, annotations, docstrings, imports, call sites, source ranges and nesting relationships.

### 10.2 Correlation

Associate runtime code objects with indexed symbols using repository-relative path, qualified name, source location, revision and fingerprint where necessary. Maintain separate logical identity for cross-revision comparison.

Decorators, lambdas, dynamically generated code and monkey-patching may require fallback matching. When uncertain, show runtime identity rather than attaching incorrect static metadata.

### 10.3 Alternative paths

Incrementally extract a basic control-flow graph for `if`, `else`, `match`, loops and exception handling. Correlate observed paths to static branches only where evidence is sufficient.

```mermaid
flowchart TD
    A[validate] --> B{is_valid?}
    B -->|True| C[predict]
    B -.->|False| D[raise Error]
    classDef done fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef inferred fill:#f1f5f9,stroke:#94a3b8,color:#475569,stroke-dasharray:5 5
    class A,B,C done
    class D inferred
```

Mark provenance on every relevant graph element: runtime-observed, statically inferred or unresolved. A potential path is not necessarily reachable. In the MVP, if alternative paths cannot be resolved, show only the observed graph rather than fabricating missing branches.

## 11. Local backend API

REST initially; use Server-Sent Events for live recording progress when stable.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/workspaces` | Open repository |
| GET | `/workspaces/{id}` | Workspace info |
| GET | `/workspaces/{id}/symbols` | Symbol search |
| GET | `/workspaces/{id}/tests` | Discover tests |
| GET | `/symbols/{id}` | Symbol metadata |
| GET | `/symbols/{id}/source` | Source code |
| POST | `/runs` | Record a test |
| GET | `/runs/{id}` | Run metadata |
| GET | `/runs/{id}/events` | Paginated trace events |
| GET | `/runs/{id}/graph` | Graph projection |
| GET | `/runs/{id}/invocations` | Invocation details |
| GET | `/snapshots/{id}` | Captured data |
| GET | `/runs/{id}/stream` | Recording progress |
| POST | `/runs/{id}/cancel` | Cancel run |
| DELETE | `/runs/{id}` | Delete recording |

Graph queries accept root invocation, grouping strategy and maximum depth. Do not transmit an entire large codebase to the frontend in one request.

## 12. Implementation milestones

Estimates assume one experienced developer using AI assistance and a limited synchronous Python MVP. Baseline: **77 hours**; plan for approximately **80–120 hours** with integration contingencies. These are planning estimates, not validated benchmarks.

| Milestone | Range | Baseline |
|---|---:|---:|
| Foundation | 4–6 h | 5 h |
| Runtime recorder | 10–18 h | 14 h |
| Workflow canvas | 8–16 h | 12 h |
| Replay engine | 8–14 h | 10 h |
| Data inspector | 8–14 h | 10 h |
| Static analysis | 8–18 h | 12 h |
| Integration and polish | 10–20 h | 14 h |

### M1 — Project foundation

- [ ] CORE-01: Initialise monorepo and dependency management.
- [ ] CORE-02: Scaffold React, Vite and TypeScript frontend.
- [ ] CORE-03: Scaffold FastAPI server and CLI.
- [ ] CORE-04: Define versioned trace contracts.
- [ ] CORE-05: Create example Python repository.
- [ ] CORE-06: Configure linting, tests and CI.

**Acceptance:** One command launches the local application, opens an example workspace and displays a basic interface.

### M2 — Python runtime recorder

- [ ] TRACE-01: Implement pytest discovery.
- [ ] TRACE-02: Implement subprocess runner.
- [ ] TRACE-03: Implement project source filtering.
- [ ] TRACE-04: Capture calls and parent relationships.
- [ ] TRACE-05: Capture immutable argument snapshots.
- [ ] TRACE-06: Capture return values.
- [ ] TRACE-07: Capture exceptions and unwind behaviour.
- [ ] TRACE-08: Persist versioned trace files.
- [ ] TRACE-09: Implement recording size limits.
- [ ] TRACE-10: Test recursion, repeated calls and mutable objects.

**Acceptance:** Run an existing pytest test and produce a valid trace of project-level calls, arguments, returns and exceptions.

### M3 — Workflow canvas

- [ ] GRAPH-01: Implement invocation tree builder.
- [ ] GRAPH-02: Implement graph projection.
- [ ] GRAPH-03: Integrate React Flow.
- [ ] GRAPH-04: Create n8n-style custom function nodes.
- [ ] GRAPH-05: Implement curved connections.
- [ ] GRAPH-06: Integrate ELK layout.
- [ ] GRAPH-07: Implement minimap, pan and zoom.
- [ ] GRAPH-08: Implement nested workflow navigation.
- [ ] GRAPH-09: Preserve node positions during replay.

**Acceptance:** A real test recording becomes a navigable workflow with expandable nested calls.

### M4 — Execution replay

- [ ] REPLAY-01: Implement deterministic event reducer.
- [ ] REPLAY-02: Map trace events to graph elements.
- [ ] REPLAY-03: Implement node execution states.
- [ ] REPLAY-04: Implement animated edge traversal.
- [ ] REPLAY-05: Implement play, pause and step.
- [ ] REPLAY-06: Implement timeline scrubbing.
- [ ] REPLAY-07: Implement speed controls.
- [ ] REPLAY-08: Implement reverse stepping.
- [ ] REPLAY-09: Maintain state across nested graphs.

**Acceptance:** Play a test recording and watch nodes and connections illuminate in the correct order. Rewinding never executes Python again.

### M5 — Node and data inspector

- [ ] DATA-01: Implement bounded value serializer.
- [ ] DATA-02: Implement lazy snapshot loading.
- [ ] DATA-03: Build expandable JSON inspector.
- [ ] DATA-04: Build input/output comparison.
- [ ] DATA-05: Build exception inspector.
- [ ] DATA-06: Add repeated invocation selector.
- [ ] DATA-07: Integrate Monaco source viewer.
- [ ] DATA-08: Implement configurable secret redaction.

**Acceptance:** Inspect actual arguments, return values, duration and source code for any recorded function; repeated invocations are individually inspectable.

### M6 — Static code analysis

- [ ] STATIC-01: Scan project source files.
- [ ] STATIC-02: Build AST symbol index.
- [ ] STATIC-03: Extract signatures and docstrings.
- [ ] STATIC-04: Correlate invocations with symbols.
- [ ] STATIC-05: Implement hover documentation.
- [ ] STATIC-06: Implement basic symbol and caller navigation.
- [ ] STATIC-07: Prototype conditional branch indexing.
- [ ] STATIC-08: Detect stale source revisions.

**Acceptance:** Nodes show accurate documentation, signatures and source locations, with basic statically inferred paths where supported.

### M7 — Integration and polish

- [ ] APP-01: Implement workspace explorer.
- [ ] APP-02: Implement test search and selection.
- [ ] APP-03: Implement execution history.
- [ ] APP-04: Implement cancellation and timeouts.
- [ ] APP-05: Implement retention and deletion.
- [ ] APP-06: Improve large graph rendering.
- [ ] APP-07: Test against real repositories.
- [ ] APP-08: Package CLI installation.
- [ ] APP-09: Document known limitations.

**Acceptance:** Install the application, open an unfamiliar Python project and visually explore a selected test without modifying application source.

## 13. Progress tracking

Use the milestone checkboxes above as the repository's canonical implementation checklist. Update them only after the associated automated tests and acceptance criteria pass. Keep pull requests scoped to one milestone or a small set of related tickets.

## 14. Testing strategy

Invest in golden execution traces: small fixture projects with predictable behaviour and expected invocation structures, excluding nondeterministic IDs and timings.

| Scenario | Expected behaviour |
|---|---|
| Sequential calls | Correct execution order |
| Nested calls | Correct parent-child relationships |
| Conditional branches | Correct selected path when captured |
| Repeated calls | Separate invocation identities |
| Recursion | Correct depth and parent relationships |
| Handled exception | Recorded without falsely failing invocation |
| Unhandled exception | Correct propagation and unwind |
| Expected pytest exception | Passing test despite exceptional path |
| In-place mutation | Original input snapshot preserved |
| Circular reference | Serialization terminates safely |
| Large DataFrame | Bounded snapshot when adapter available |
| Secret in arguments | Configured redaction applied |
| Interrupted run | Marked incomplete |
| Source changed | Stale recording warning |
| Reverse replay | Identical state when seeking to same event |
| Replay side effects | No repeated database writes or network calls |

**Primary invariant:** enabling recording should not change the functional outcome of a test. Instrumentation may affect timing; document cases where recording cannot faithfully represent execution.

Run unit tests for the reducer, serializer, symbol indexing and graph projection; integration tests for discovery, recording and storage; and Playwright end-to-end tests for selecting a test, replaying, inspecting, drilling down and seeking backwards.

## 15. Performance targets

| Metric | Initial target |
|---|---|
| Initial graph rendering | Under 1 s for 100 nodes |
| Node selection | Under 100 ms for loaded data |
| Timeline seeking | Under 100 ms for typical traces |
| Trace size | At least 100,000 events within storage limits |
| Recording overhead | Aim for under 3× on representative tests |
| Application startup | Under 5 s |
| Typical snapshot retrieval | Under 100 ms |
| Repository indexing | Under 10 s for 1,000 typical Python files |

These are proposed engineering targets, not measured claims. Prioritise correctness and clarity over premature optimisation.

## 16. Security and isolation

Captured values can include credentials, API tokens, personal data, database records and proprietary information.

- Bind the server to loopback; validate request origins and use an appropriate session token.
- Require trusted workspace selection and explicit user-triggered execution. Test discovery can itself execute code, so it also requires trust.
- Treat target repository code as executable, not merely passive data.
- Use safe source-path resolution and argument-list subprocess launching, avoiding shell interpolation.
- Redact configured sensitive keys and values; redaction is best-effort and does not guarantee all secrets are removed.
- Bound storage, apply retention policies, support deletion, cancellation and timeouts.
- Store trace files in a dedicated local application directory and exclude them from Git by default.
- Do not upload trace data or source code without an explicit future feature and user consent.
- A subprocess is **not** a security sandbox. It can access resources available to the user's account, perform network requests and write files. Use trusted tests and development environments.
- Future IDE integration should respect VS Code workspace trust.

## 17. Post-MVP roadmap

| Release | Focus | Features |
|---|---|---|
| V0.2 | Execution comparison | Side-by-side traces, different branches, changed returns and calls |
| V0.3 | Advanced data inspection | DataFrame diffs, tensors, mutations, images and richer lineage |
| V0.4 | Interactive simulation | Edit inputs, start a new run with modified fixtures, inspect downstream effects |
| V0.5 | Behavioural Git diffs | Compare before/after AI changes, new side effects, changed outputs and paths |
| V0.6 | IDE and agent integration | Cursor extension, jump to source, agent trace queries, suggested tests |
| V1.0 | Multilanguage and distributed systems | TypeScript, async execution, HTTP/gRPC, databases and cross-service graphs |

## 18. Suggested AGENTS.md

Copy this section into the repository's `AGENTS.md` as engineering guidance for AI coding agents.

---

### Codeflow — Engineering Instructions

**Product objective:** Build a local-first visual code comprehension tool that automatically generates interactive n8n-style workflows from existing software and recorded test executions. The application is intended for developers understanding and verifying AI-generated code.

**Engineering principles:**

- Prioritise runtime accuracy over visual completeness.
- Source code is the source of truth.
- Never require manual workflow authoring.
- Keep language-specific instrumentation separate from the canonical model.
- Keep graph projection separate from raw recordings.
- Keep replay separate from actual execution.
- Distinguish execution order, calls and data dependencies.
- Clearly label inferred behaviour and unsupported execution features.
- Capture immutable snapshots rather than references to mutable objects.
- Prefer simple, deterministic implementations over unnecessary abstraction.
- Do not introduce cloud infrastructure or external AI services for the MVP.

**Initial scope:** Synchronous Python projects using pytest. Implement function-level recording, nested workflows, execution replay, argument and return inspection, and source metadata. Do not attempt comprehensive control-flow analysis, distributed tracing or multilanguage support until the core experience works.

**Development methodology:**

- Implement one milestone at a time.
- Every feature needs appropriate automated tests and a demonstrable example.
- Before changing shared schemas, identify affected components and regenerate contracts.
- Do not silently expand scope.
- Document limitations rather than presenting incomplete or inferred information as fact.

**Definition of done:** A developer opens a local Python repository, selects an existing test, records its execution, replays the highlighted workflow, inspects captured data and drills into nested calls without modifying application source.

---

## 19. First vertical slice

Start with a tiny example rather than implementing all infrastructure before proving the experience.

`examples/basic_project/pipeline.py`:

```python
def validate(value: int) -> int:
    if value < 0:
        raise ValueError("Negative input")
    return value


def normalise(value: int) -> float:
    return value / 100


def classify(value: float) -> str:
    return "high" if value >= 0.5 else "low"


def process(value: int) -> str:
    validated = validate(value)
    normalised = normalise(validated)
    return classify(normalised)
```

`examples/basic_project/test_pipeline.py`:

```python
import pytest
from pipeline import process


def test_high():
    assert process(80) == "high"


def test_low():
    assert process(20) == "low"


def test_invalid():
    with pytest.raises(ValueError):
        process(-10)
```

### Target experience

```mermaid
flowchart LR
    A[Test] --> B[Validate]
    B --> C[Normalise]
    C --> D[Classify]
    D --> E[Return high]
    D -.-> F[Return low]
    B -.-> G[ValueError]
    classDef done fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef pending fill:#f1f5f9,stroke:#94a3b8,color:#475569
    class A,B,C,D,E done
    class F,G pending
    linkStyle 0,1,2,3 stroke:#16a34a,stroke-width:3px
```

| Test | Observed function workflow | Expected result |
|---|---|---|
| `test_high` | validate → normalise → classify | `80 → 0.8 → "high"` |
| `test_low` | validate → normalise → classify | `20 → 0.2 → "low"` |
| `test_invalid` | validate → exception | Expected `ValueError`; test passes |

At the first function-level prototype, the return values are available in the inspector; explicit alternative return nodes and branches are illustrative until branch instrumentation or static inference is implemented.

### First-slice implementation checklist

- [ ] Record the three real tests using the Python recorder.
- [ ] Reconstruct the `process()` invocation and its child calls.
- [ ] Load recordings into a minimal React Flow canvas.
- [ ] Select a run and replay call/return events with illuminated nodes and edges.
- [ ] Click a node to inspect its captured input and output.
- [ ] Navigate into `process()` and back out to the test.
- [ ] Show an exception without incorrectly marking `test_invalid` as failed.
- [ ] Confirm seeking backwards does not re-execute Python.

The first slice is successful when it runs against real captured Python data rather than hardcoded demonstration data. Everything else extends that foundation.

## 20. Key technical risks

| Risk | Mitigation |
|---|---|
| Visual complexity | Hierarchical views and progressive disclosure |
| Dynamic Python calls | Runtime-first recording |
| Large traces | Bounded snapshots, filtering and lazy loading |
| Misleading data flow | Distinguish observed execution from inferred dependencies |
| Instrumentation changes behaviour | Golden traces; compare instrumented and uninstrumented tests |
| Async and concurrency break hierarchy | Explicit limitations; separate task/thread contexts in later versions |
| AI changes invalidate recordings | Source revision tracking |
| Sensitive data in traces | Local storage, redaction, retention and explicit trust |
| Scope creep | Validate vertical slices before expansion |

## 21. Technical references

- [React Flow documentation](https://reactflow.dev/learn)
- [React Flow ELK layout example](https://reactflow.dev/examples/layout/elkjs)
- [pytest hook reference](https://docs.pytest.org/en/stable/reference/reference.html#hooks)
- [Python sys.settrace documentation](https://docs.python.org/3/library/sys.html#sys.settrace)
- [Python sys.monitoring documentation](https://docs.python.org/3/library/sys.monitoring.html)
- [Python AST documentation](https://docs.python.org/3/library/ast.html)
- [VS Code workspace trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust)

## Design assumptions and limitations

Python-first, a standalone browser interface, pytest-based execution and function-level tracing are proposed design choices, not hard requirements. The architecture, estimates and performance targets have not been validated through implementation. The diagrams in this document are static illustrations of the desired interface and behaviour, not working execution replays. Mermaid rendering depends on the Markdown viewer.

**North star:** make software as easy to explore as an n8n workflow without sacrificing the flexibility of real code. Judge the project primarily by whether it improves comprehension of unfamiliar code, not by how many language features it visualises.
