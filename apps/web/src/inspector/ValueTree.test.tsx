import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { summary, ValueTree, type ValueNode } from "./ValueTree";

afterEach(cleanup);

const int = (value: number): ValueNode => ({ type: "int", value });
const str = (value: string): ValueNode => ({ type: "str", value });

describe("ValueTree", () => {
  it("renders arguments as top-level rows and expands nested values on demand", () => {
    render(<ValueTree value={{
      type: "arguments", kind: "arguments", fields: {
        order: { type: "Order", kind: "dataclass", fields: { lines: { type: "list", kind: "sequence", items: [int(1), int(2)], length: 2 } } },
        code: str("SAVE10"),
      },
    }} />);
    expect(screen.getByText('"SAVE10"')).toBeTruthy();
    const order = screen.getByRole("button", { name: /order: Order/ });
    expect(order.getAttribute("aria-expanded")).toBe("true");
    const lines = screen.getByRole("button", { name: /lines: list \(2 items\)/ });
    expect(lines.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("2")).toBeNull();
    fireEvent.click(lines);
    expect(screen.getByText("2")).toBeTruthy();
    fireEvent.click(order);
    expect(screen.queryByText(/lines/)).toBeNull();
  });

  it("labels mapping entries by key and marks truncation, redaction and limits", () => {
    render(<ValueTree openDepth={3} value={{
      type: "dict", kind: "mapping", length: 150, truncated: true, entries: [
        { key: str("token"), value: { type: "str", kind: "redacted" } },
        { key: str("nested"), value: { type: "dict", kind: "depth_limit" } },
        { key: str("self"), value: { type: "dict", kind: "cycle" } },
      ],
    }} />);
    expect(screen.getByText(/dict \(150 entries, truncated\)/)).toBeTruthy();
    expect(screen.getByText("<redacted>")).toBeTruthy();
    expect(screen.getByText("<dict not captured: depth limit>")).toBeTruthy();
    expect(screen.getByText("<cycle: dict>")).toBeTruthy();
    expect(screen.getByText("… more not captured")).toBeTruthy();
  });

  it("summarises array-like values by shape and dtype", () => {
    expect(summary({ type: "ndarray", kind: "array", shape: [5, 10], dtype: "int64", sample: [] })).toBe("ndarray 5×10 int64");
    expect(summary({ type: "Tensor", kind: "tensor", shape: [2], dtype: "float32", device: "cuda:0" })).toBe("Tensor 2 float32 on cuda:0 (no sample)");
  });

  it("handles values without structure", () => {
    render(<ValueTree value={undefined} />);
    expect(screen.getByText(/No structured value/)).toBeTruthy();
  });
});
