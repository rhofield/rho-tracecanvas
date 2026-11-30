import Ajv2020 from "ajv/dist/2020";
import type { TraceLine } from "@rho-tracecanvas/contracts";
import schema from "@rho-tracecanvas/contracts/schemas/trace.v1.schema.json";

/** Validates one parsed JSONL trace record against the v1 contract. */
export const validateTraceLine = new Ajv2020({ strict: false }).compile<TraceLine>(schema);
