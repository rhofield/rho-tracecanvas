import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./App";

afterEach(cleanup);

describe("App", () => {
  it("renders the three-pane layout", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Codeflow" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Explorer" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Canvas" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Inspector" })).toBeTruthy();
  });

  it("toggles the inspector", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
    expect(screen.queryByRole("region", { name: "Inspector" })).toBeNull();
  });
});
