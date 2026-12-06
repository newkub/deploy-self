// Per-tab section visibility — users pick which blocks each tab shows.
// Persisted via Storage; sections default to visible.
import { signal, Storage } from "nsh";

export type SectionDef = { tab: string; id: string; label: string };

export const TAB_SECTIONS: SectionDef[] = [
  { tab: "dashboard", id: "stats", label: "App stat cards" },
  { tab: "dashboard", id: "bulk", label: "Bulk start/stop" },
  { tab: "dashboard", id: "widgets", label: "Machine widgets" },
  { tab: "dashboard", id: "activity", label: "Recent activity" },
  { tab: "monitor", id: "gauges", label: "Live gauges" },
  { tab: "monitor", id: "history", label: "History graphs" },
  { tab: "monitor", id: "health", label: "App health pings" },
  { tab: "monitor", id: "wsl", label: "WSL distros" },
];

const KEY = "mc.sections";
const prefs = signal<Record<string, boolean>>({});
let loaded = false;

export async function loadSectionPrefs() {
  try {
    const raw = await Storage.getItem(KEY);
    prefs.set(raw ? (JSON.parse(raw) as Record<string, boolean>) : {});
  } catch {
    prefs.set({});
  }
  loaded = true;
  return prefs();
}

export function sectionVisible(tab: string, id: string): boolean {
  return prefs()[`${tab}.${id}`] !== false;
}

export function setSectionVisible(tab: string, id: string, visible: boolean) {
  prefs.set({ ...prefs(), [`${tab}.${id}`]: visible });
  void Storage.setItem(KEY, JSON.stringify(prefs())).catch(() => {});
}

export function sectionPrefs() {
  return prefs;
}

export function sectionsLoaded() {
  return loaded;
}
