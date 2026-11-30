import { useState } from "react";

/** One node of a recorded value, as written by the Python snapshot serializer. */
export interface ValueNode {
  type: string;
  kind?: string;
  [field: string]: unknown;
}

interface Child { label: string; node: ValueNode; }

const isNode = (value: unknown): value is ValueNode =>
  typeof value === "object" && value !== null && typeof (value as ValueNode).type === "string";

const nodes = (value: unknown): ValueNode[] => Array.isArray(value) ? value.filter(isNode) : [];

function fields(value: unknown): Child[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).filter(([, node]) => isNode(node)).map(([label, node]) => ({ label, node: node as ValueNode }));
}

const shape = (node: ValueNode) => Array.isArray(node.shape) ? node.shape.join("×") : "";

/** Child rows of a composite node, or undefined for a leaf. */
export function childrenOf(node: ValueNode): Child[] | undefined {
  switch (node.kind) {
    case "sequence": return nodes(node.items).map((child, i) => ({ label: String(i), node: child }));
    case "mapping": {
      const entries = Array.isArray(node.entries) ? node.entries as { key: unknown; value: unknown }[] : [];
      return entries.filter(e => isNode(e.key) && isNode(e.value))
        .map(e => ({ label: inline(e.key as ValueNode), node: e.value as ValueNode }));
    }
    case "arguments": case "dataclass": case "model": return fields(node.fields);
    case "object": return node.fields ? fields(node.fields) : undefined;
    case "array": case "tensor": case "series":
      return nodes(node.sample).map((child, i) => ({ label: String(i), node: child }));
    case "dataframe":
      return nodes(node.sample).map((child, i) => ({ label: `row ${i}`, node: child }));
    default: return undefined;
  }
}

/** A one-line rendering of a leaf value. */
export function inline(node: ValueNode): string {
  if (node.kind === undefined) {
    if (node.type === "str") return JSON.stringify(node.value) + (node.truncated ? "…" : "");
    if (node.type === "bytes" || node.type === "bytearray") return `<${node.type} len=${String(node.length)}>`;
    if (node.type === "NoneType") return "None";
    return String(node.value);
  }
  switch (node.kind) {
    case "enum": return `${node.type}.${String(node.value)}`;
    case "redacted": return "<redacted>";
    case "cycle": return `<cycle: ${node.type}>`;
    case "depth_limit": return `<${node.type} not captured: depth limit>`;
    case "size_limit": return `<${node.type} not captured: ${String(node.sizeBytes)} bytes over the snapshot limit>`;
    case "exception": return `${node.type}(${typeof node.message === "string" ? JSON.stringify(node.message) : ""})`;
    default: return `<${node.type} object>`;
  }
}

/** A short description of a composite node, shown beside its toggle. */
export function summary(node: ValueNode): string {
  const count = typeof node.length === "number" ? node.length : childrenOf(node)?.length ?? 0;
  const more = node.truncated ? ", truncated" : "";
  switch (node.kind) {
    case "sequence": return `${node.type} (${count} item${count === 1 ? "" : "s"}${more})`;
    case "mapping": return `${node.type} (${count} entr${count === 1 ? "y" : "ies"}${more})`;
    case "array": case "tensor": case "series": {
      const device = node.kind === "tensor" ? ` on ${String(node.device)}` : "";
      return `${node.type} ${shape(node)} ${String(node.dtype)}${device}${node.sample ? "" : " (no sample)"}`;
    }
    case "dataframe": return `${node.type} ${shape(node)}: ${nodes(node.sample).length} sample rows`;
    case "arguments": return `${count} argument${count === 1 ? "" : "s"}`;
    default: return `${node.type}${more ? " (truncated)" : ""}`;
  }
}

const tone = (node: ValueNode) => {
  if (node.kind === "redacted" || node.kind?.endsWith("_limit")) return "text-amber-300";
  if (node.kind === "cycle") return "text-zinc-500";
  if (node.type === "str") return "text-emerald-300";
  if (["int", "float", "bool", "NoneType"].includes(node.type)) return "text-sky-300";
  return "text-zinc-200";
};

interface RowProps { label?: string; node: ValueNode; depth: number; openDepth: number; }

function Row({ label, node, depth, openDepth }: RowProps) {
  const children = childrenOf(node);
  const [open, setOpen] = useState(depth < openDepth);
  const name = label !== undefined && <span className="text-zinc-400">{label}: </span>;
  if (!children) {
    return <li className="pl-4">{name}<span className={tone(node)} title={node.type}>{inline(node)}</span></li>;
  }
  return <li>
    <button type="button" aria-expanded={open} className="text-left hover:text-white" onClick={() => setOpen(!open)}>
      <span aria-hidden className="inline-block w-4 text-zinc-500">{open ? "▾" : "▸"}</span>{name}
      <span className="text-zinc-300">{summary(node)}</span>
    </button>
    {open && (children.length > 0
      ? <ul className="ml-3 border-l border-zinc-800 pl-1">
        {children.map((child, i) => <Row key={`${i}:${child.label}`} {...child} depth={depth + 1} openDepth={openDepth} />)}
        {node.truncated === true && <li className="pl-4 text-amber-300">… more not captured</li>}
      </ul>
      : <p className="pl-8 text-zinc-500">empty</p>)}
  </li>;
}

/** Expandable view of a recorded value tree. Top-level argument lists render as rows. */
export function ValueTree({ value, openDepth = 1 }: { value: unknown; openDepth?: number }) {
  if (!isNode(value)) return <p className="text-zinc-500">No structured value was recorded.</p>;
  const rows = value.kind === "arguments" ? fields(value.fields) : [{ label: undefined, node: value }];
  if (rows.length === 0) return <p className="text-zinc-500">No arguments.</p>;
  return <ul className="font-mono text-xs leading-5">
    {rows.map((row, i) => <Row key={`${i}:${row.label ?? ""}`} label={row.label} node={row.node} depth={0} openDepth={openDepth} />)}
  </ul>;
}
