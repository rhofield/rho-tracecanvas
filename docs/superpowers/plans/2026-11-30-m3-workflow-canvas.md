# M3 workflow canvas implementation plan

Specification: codeflow-implementation-plan.md, sections 8 and 12.

Implement and validate each ticket on its own branch and stacked PR; never merge as part of implementation.

1. #19: read-only React Flow adapter accepting WorkflowGraph; import schema-validated real JSONL recordings because the server currently exposes workspace endpoints only. Preserve empty/loading/error states. Test parser, projection adapter, and import integration.
2. #20: custom n8n-style nodes showing function label, invocation count, status, and nesting affordance. Test node rendering and interaction.
3. #21: curved execution-order edges with compatible source/target handles and directional arrows; never imply data flow. Test endpoint mapping and next semantics.
4. #22: asynchronous ELK layout module with deterministic placement and error handling. Test layout results and stale-request protection.
5. #23: minimap and pan/zoom/fit controls. Test control availability and interaction.
6. #24: scope navigation, breadcrumbs, and grouped invocation selector. Test parent/root navigation and repeated invocations.
7. #25: cache full projection positions across replay steps. Test stable positions as visible events change and scope invalidation.

Run web lint, typecheck, tests, and production build for each integrated change. Review all stacked PRs before delivery.
