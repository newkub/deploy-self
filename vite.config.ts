import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    // app/ holds the NSH frontend (has its own nsh/test harness, not vitest)
    exclude: ["app/**", "node_modules/**"],
  },
});
