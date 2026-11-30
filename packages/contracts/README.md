# @rho-tracecanvas/contracts

Versioned trace contracts (schema version in `generated/trace.ts` as `SCHEMA_VERSION`).

**Source of truth:** the Pydantic models in `python/rho_tracecanvas_agent/contracts/`. From them:

- `schemas/trace.v1.schema.json` — JSON Schema for one line of a JSONL trace file
- `generated/trace.ts` — TypeScript types generated from that schema

After changing a model, regenerate both and commit the result:

```bash
npm run generate --workspace @rho-tracecanvas/contracts
```

`npm test` and `uv run pytest` fail if either file is stale.

## Trace file format

JSON Lines. Line 1 is a `TraceHeader` (`kind: "header"`, `schemaVersion`, `run`). Every later line is a record tagged by `kind`: `symbol`, `invocation`, `event` or `snapshot`. Keys are camelCase, nanosecond timestamps are strings, and optional fields are omitted rather than written as `null`.

## Versioning

Semantic versioning on `SCHEMA_VERSION`. Readers reject traces with a different major version. Contracts forbid unknown fields, so a trace from a newer minor version that uses a new optional field fails validation in an older reader; upgrade readers before writers. Adding an optional field is a minor bump; renaming, removing or retyping a field, or adding a required one, is a major bump and gets a new `trace.vN.schema.json`.
