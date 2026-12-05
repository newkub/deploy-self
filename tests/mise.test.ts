import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { emitLog, isRunning, onLog, portOpen } from "../server/src/mise";

describe("log listeners", () => {
  it("delivers emitted rows to subscribers and unsubscribes", () => {
    const got: string[] = [];
    const unsub = onLog("test-app", (row) => got.push(row.line));
    emitLog({ appId: "test-app", id: 1, ts: Date.now(), line: "hello" });
    emitLog({ appId: "other-app", id: 2, ts: Date.now(), line: "nope" });
    expect(got).toEqual(["hello"]);
    unsub();
    emitLog({ appId: "test-app", id: 3, ts: Date.now(), line: "after" });
    expect(got).toEqual(["hello"]);
  });

  it("listener errors do not break emit", () => {
    const unsub = onLog("boom", () => {
      throw new Error("listener blew up");
    });
    expect(() =>
      emitLog({ appId: "boom", id: 1, ts: Date.now(), line: "x" }),
    ).not.toThrow();
    unsub();
  });
});

describe("isRunning", () => {
  it("false for unknown keys", () => {
    expect(isRunning("app:definitely-not-running")).toBe(false);
  });
});

describe("portOpen", () => {
  it("true when a server listens, false otherwise", async () => {
    const server = createServer((s) => s.end());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    expect(await portOpen(port, 2000)).toBe(true);
    await new Promise<void>((r) => server.close(() => r()));
    expect(await portOpen(port, 500)).toBe(false);
  });
});
