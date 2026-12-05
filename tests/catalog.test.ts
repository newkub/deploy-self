import { describe, expect, it } from "vitest";
import { catalog, catalogById, slugify } from "../shared/catalog";

describe("catalog", () => {
  it("has unique ids", () => {
    const ids = catalog.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every app has sane ports and an image", () => {
    for (const app of catalog) {
      expect(app.image).toContain(":");
      expect(app.port).toBeGreaterThan(0);
      expect(app.port).toBeLessThanOrEqual(65535);
      expect(app.containerPort).toBeGreaterThan(0);
      expect(app.containerPort).toBeLessThanOrEqual(65535);
      expect(app.name.length).toBeGreaterThan(0);
    }
  });

  it("catalogById finds apps and returns undefined for unknown", () => {
    expect(catalogById("uptime-kuma")?.name).toBe("Uptime Kuma");
    expect(catalogById("nope")).toBeUndefined();
  });
});

describe("slugify", () => {
  it("lowercases and dashes", () => {
    expect(slugify("My App!")).toBe("my-app");
    expect(slugify("  Vault  Warden  ")).toBe("vault-warden");
  });
  it("strips edge dashes and truncates", () => {
    expect(slugify("--foo--")).toBe("foo");
    expect(slugify("a".repeat(100))).toHaveLength(48);
  });
  it("returns empty for unusable input", () => {
    expect(slugify("!!!")).toBe("");
    expect(slugify("")).toBe("");
  });
});
