// Navigation store + real URL routing (web: history API via UrlScheme).
import { computed, signal } from "nsh";
import { UrlScheme } from "nsh";

export type Screen =
  | { name: "dashboard" }
  | { name: "catalog" }
  | { name: "deploy" }
  | { name: "settings" }
  | { name: "app"; slug: string };

export const screen = signal<Screen>({ name: "dashboard" });

export function pathFor(s: Screen): string {
  switch (s.name) {
    case "dashboard":
      return "/";
    case "catalog":
      return "/catalog";
    case "deploy":
      return "/deploy";
    case "settings":
      return "/settings";
    case "app":
      return `/app/${encodeURIComponent(s.slug)}`;
  }
}

export function parsePath(pathname: string): Screen {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "app" && parts[1]) return { name: "app", slug: decodeURIComponent(parts[1]) };
  if (parts[0] === "catalog") return { name: "catalog" };
  if (parts[0] === "deploy" || parts[0] === "new") return { name: "deploy" };
  if (parts[0] === "settings") return { name: "settings" };
  return { name: "dashboard" };
}

function currentPath(): string {
  try {
    const u = UrlScheme.url();
    return u ? new URL(u).pathname : "/";
  } catch {
    return "/";
  }
}

export function go(s: Screen) {
  screen.set(s);
  try {
    UrlScheme.setUrl(pathFor(s), { history: "push" });
  } catch {
    /* non-web target */
  }
}

export const appSlug = computed(() => {
  const s = screen();
  return s.name === "app" ? s.slug : "";
});

/** Wire URL <-> screen both ways. Call once at startup. */
export function initRouter() {
  screen.set(parsePath(currentPath()));
  UrlScheme.on("change", () => {
    screen.set(parsePath(currentPath()));
  });
}
