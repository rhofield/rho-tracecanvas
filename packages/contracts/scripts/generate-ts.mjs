// Generate TypeScript types from the canonical JSON Schema.
//   node scripts/generate-ts.mjs          write generated/trace.ts
//   node scripts/generate-ts.mjs --check  fail if generated/trace.ts is stale
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = join(root, "schemas", "trace.v1.schema.json");
const outPath = join(root, "generated", "trace.ts");

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const banner = `/* Generated from schemas/trace.v1.schema.json by scripts/generate-ts.mjs. Do not edit. */`;
let ts = await compile(schema, "TraceLine", {
  bannerComment: banner,
  unreachableDefinitions: true,
  additionalProperties: false,
  strictIndexSignatures: true,
  format: true,
});
ts += `\nexport const SCHEMA_VERSION = ${JSON.stringify(schema["x-schema-version"])};\n`;

if (process.argv.includes("--check")) {
  const current = readFileSync(outPath, "utf8");
  if (current !== ts) {
    console.error("generated/trace.ts is out of date. Run: npm run generate --workspace @rho-tracecanvas/contracts");
    process.exit(1);
  }
} else {
  writeFileSync(outPath, ts);
}
