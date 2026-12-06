// Pinned apps — starred apps float to the top of the dashboard.
import { signal, Storage } from "nsh";

const KEY = "dashboard-pins";
export const pins = signal<string[]>([]);
let loaded = false;

export async function loadPins() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await Storage.getItem(KEY);
    pins.set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    pins.set([]);
  }
}

export async function togglePin(id: string) {
  const cur = pins();
  const next = cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id];
  pins.set(next);
  try {
    await Storage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}
