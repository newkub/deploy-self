import { describe, expect, it } from "vitest";
import {
  clearLoginFailures,
  hashPassword,
  loginAllowed,
  recordLoginFailure,
  validatePassword,
  validateUsername,
  verifyPassword,
} from "../server/src/auth";

describe("validateUsername", () => {
  it("rejects short/non-string", () => {
    expect(validateUsername("ab")).toMatch(/3 characters/);
    expect(validateUsername("")).toMatch(/3 characters/);
    expect(validateUsername(42)).toMatch(/3 characters/);
    expect(validateUsername(null)).toMatch(/3 characters/);
  });
  it("accepts valid", () => {
    expect(validateUsername("admin")).toBeNull();
    expect(validateUsername("a_b-c")).toBeNull();
  });
});

describe("validatePassword", () => {
  it("rejects short/non-string", () => {
    expect(validatePassword("12345")).toMatch(/6 characters/);
    expect(validatePassword("")).toMatch(/6 characters/);
    expect(validatePassword(undefined)).toMatch(/6 characters/);
  });
  it("accepts valid", () => {
    expect(validatePassword("secret1")).toBeNull();
  });
});

describe("password hashing", () => {
  it("round-trips", async () => {
    const hash = await hashPassword("hunter2!");
    expect(hash).toContain(":");
    expect(await verifyPassword("hunter2!", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
  it("salts differ per hash", async () => {
    const a = await hashPassword("same");
    const b = await hashPassword("same");
    expect(a).not.toBe(b);
    expect(await verifyPassword("same", a)).toBe(true);
    expect(await verifyPassword("same", b)).toBe(true);
  });
  it("rejects malformed stored hash", async () => {
    expect(await verifyPassword("x", "notahash")).toBe(false);
    expect(await verifyPassword("x", ":")).toBe(false);
  });
});

describe("login rate limiting", () => {
  it("locks after 8 failures and clears on success", () => {
    const u = `test-${Date.now()}`;
    expect(loginAllowed(u)).toBe(true);
    for (let i = 0; i < 8; i++) recordLoginFailure(u);
    expect(loginAllowed(u)).toBe(false);
    clearLoginFailures(u);
    expect(loginAllowed(u)).toBe(true);
  });
});
