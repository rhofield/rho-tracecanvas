import Ajv2020 from "ajv/dist/2020";
import type { TraceLine } from "@codeflow/contracts";
import schema from "@codeflow/contracts/schemas/trace.v1.schema.json";
import { buildInvocationTree } from "./graph/invocationTree";

const validate = new Ajv2020({ strict: false }).compile<TraceLine>(schema);

/** Validate every JSONL record before exposing it to graph reconstruction. */
export function parseRecording(text: string) {
  const lines: TraceLine[] = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    let value: unknown;
    try { value = JSON.parse(raw); }
    catch { throw new Error(`Line ${index + 1}: invalid JSON.`); }
    if (!validate(value)) throw new Error(`Line ${index + 1}: invalid trace record (${validate.errors?.[0]?.message}).`);
    lines.push(value);
  }
  const header = lines[0];
  if (!header) throw new Error("Recording is empty.");
  if (header.kind !== "header") throw new Error("Recording must start with a trace header.");
  if (header.schemaVersion.split(".")[0] !== "1") throw new Error(`Unsupported trace version: ${header.schemaVersion}`);
  if (lines.slice(1).some(line => line.kind === "header")) throw new Error("Recording contains multiple headers.");
  for (const line of lines) {
    const runId = line.kind === "invocation" ? line.invocation.runId : line.kind === "event" ? line.event.runId : undefined;
    if (runId !== undefined && runId !== header.run.id) throw new Error("Recording contains records from a different run.");
  }
  return { run: header.run, tree: buildInvocationTree(lines) };
}

export type Recording = ReturnType<typeof parseRecording>;
