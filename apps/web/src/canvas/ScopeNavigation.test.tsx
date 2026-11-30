import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useState } from "react";
import { buildInvocationTree } from "./graph/invocationTree";
import { traceFromCalls } from "./graph/testTrace";
import { ScopeNavigation } from "./ScopeNavigation";

afterEach(cleanup);
const tree = buildInvocationTree(traceFromCalls([
  { id: "root", fn: "main" },
  { id: "first", fn: "step", parent: "root" },
  { id: "second", fn: "step", parent: "root" },
  { id: "nested", fn: "check", parent: "second" },
]));

it("navigates breadcrumbs to the selected ancestor invocation", () => {
  function Example() {
    const [id, setId] = useState("second");
    return <ScopeNavigation tree={tree} scopeId={id} onNavigate={setId} />;
  }
  render(<Example />);
  expect(screen.getByText("step", { selector: '[aria-current="page"]' })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "main" }));
  expect(screen.getByText("main", { selector: '[aria-current="page"]' })).toBeTruthy();
});

it("offers all repeated invocations and only opens the chosen nested call", () => {
  function Example() {
    const [id, setId] = useState("root");
    return <><output>{id}</output><ScopeNavigation tree={tree} scopeId="root" onNavigate={setId}
      pendingNode={{ id: "group", symbolId: "sym:step", label: "step", invocationIds: ["first", "second"], count: 2, status: "returned", hasChildren: true, eventIds: [] }} /></>;
  }
  render(<Example />);
  expect((screen.getByRole("button", { name: /first.*No nested calls/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /second/ }));
  expect(screen.getByRole("status").textContent).toBe("second");
});
