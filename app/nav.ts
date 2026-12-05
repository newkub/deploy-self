// Tiny navigation store shared by screens.
import { computed, signal } from "nsh";

export type Screen =
  | { name: "dashboard" }
  | { name: "catalog" }
  | { name: "settings" }
  | { name: "app"; slug: string };

export const screen = signal<Screen>({ name: "dashboard" });
export const go = (s: Screen) => screen.set(s);
export const appSlug = computed(() => {
  const s = screen();
  return s.name === "app" ? s.slug : "";
});
