// Navigation store + real URL routing (web: history API via UrlScheme),
// plus customizable sidebar tabs persisted via Storage.
import { computed, signal, Storage } from "nsh";
import { UrlScheme } from "nsh";

export type Screen =
  | { name: "dashboard" }
  | { name: "marketplace" }
  | { name: "projects" }
  | { name: "ports" }
  | { name: "programs" }
  | { name: "datastores" }
  | { name: "playground" }
  | { name: "cleanup" }
  | { name: "chat" }
  | { name: "settings" }
  | { name: "embed"; url: string; label: string }
  | { name: "app"; slug: string };

export const screen = signal<Screen>({ name: "dashboard" });

export function pathFor(s: Screen): string {
  switch (s.name) {
    case "dashboard":
      return "/";
    case "marketplace":
      return "/marketplace";
    case "projects":
      return "/projects";
    case "ports":
      return "/ports";
    case "programs":
      return "/programs";
    case "datastores":
      return "/data";
    case "playground":
      return "/playground";
    case "cleanup":
      return "/cleanup";
    case "chat":
      return "/chat";
    case "settings":
      return "/settings";
    case "embed":
      return "";
    case "app":
      return `/app/${encodeURIComponent(s.slug)}`;
  }
}

export function parsePath(pathname: string): Screen {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "app" && parts[1]) return { name: "app", slug: decodeURIComponent(parts[1]) };
  if (parts[0] === "marketplace" || parts[0] === "catalog" || parts[0] === "deploy" || parts[0] === "new")
    return { name: "marketplace" };
  if (parts[0] === "projects") return { name: "projects" };
  if (parts[0] === "ports") return { name: "ports" };
  if (parts[0] === "programs") return { name: "programs" };
  if (parts[0] === "data") return { name: "datastores" };
  if (parts[0] === "playground") return { name: "playground" };
  if (parts[0] === "cleanup") return { name: "cleanup" };
  if (parts[0] === "chat") return { name: "chat" };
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
  const p = pathFor(s);
  if (!p) return;
  try {
    UrlScheme.setUrl(p, { history: "push" });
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

// ---- sidebar nav definition ----

export type NavItem = { label: string; icon: string; screen: Screen; match?: Screen["name"][] };

export type NavGroup = { title?: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", icon: "activity", screen: { name: "dashboard" } },
      { label: "Marketplace", icon: "package", screen: { name: "marketplace" } },
      { label: "Projects", icon: "folder-git-2", screen: { name: "projects" } },
      { label: "Chat", icon: "bot", screen: { name: "chat" } },
    ],
  },
  {
    title: "System",
    items: [
      { label: "Ports", icon: "network", screen: { name: "ports" } },
      { label: "Programs", icon: "layout-grid", screen: { name: "programs" } },
      { label: "Data stores", icon: "database", screen: { name: "datastores" } },
      { label: "API playground", icon: "globe", screen: { name: "playground" } },
      { label: "Disk cleanup", icon: "hard-drive", screen: { name: "cleanup" } },
    ],
  },
  {
    items: [{ label: "Settings", icon: "settings", screen: { name: "settings" } }],
  },
];

export function navKey(s: Screen): string {
  return s.name === "app" ? `app:${s.slug}` : s.name;
}

export function isActiveItem(current: Screen, item: NavItem): boolean {
  if (item.screen.name === "app") return current.name === "app";
  if (current.name === "app") return false;
  return current.name === item.screen.name;
}

// ---- customizable tabs (persisted via Storage) ----

export type CustomTab = { label: string; url: string; icon?: string };

const HIDDEN_KEY = "mc.hiddenTabs";
const CUSTOM_KEY = "mc.customTabs";

let _hidden = new Set<string>();
let _custom: CustomTab[] = [];

/** Load persisted tab prefs into the sync cache. Call once at startup and after edits. */
export async function loadNavPrefs() {
  try {
    const raw = await Storage.getItem(HIDDEN_KEY);
    _hidden = new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    _hidden = new Set();
  }
  try {
    const raw = await Storage.getItem(CUSTOM_KEY);
    _custom = raw ? (JSON.parse(raw) as CustomTab[]) : [];
  } catch {
    _custom = [];
  }
  return { hidden: _hidden, custom: _custom };
}

export function hiddenTabs(): Set<string> {
  return _hidden;
}

export function setHiddenTabs(hidden: Set<string>) {
  _hidden = hidden;
  void Storage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])).catch(() => {});
}

export function customTabs(): CustomTab[] {
  return _custom;
}

export function setCustomTabs(tabs: CustomTab[]) {
  _custom = tabs;
  void Storage.setItem(CUSTOM_KEY, JSON.stringify(tabs)).catch(() => {});
}

/** All nav items flattened (built-in only) for the settings toggle list. */
export function allNavItems(): NavItem[] {
  return NAV_GROUPS.flatMap((g) => g.items);
}
