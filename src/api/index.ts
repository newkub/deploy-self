import { action } from "@solidjs/router";
import { loginOrRegister as lOR, logout as l } from "./server";

export { getSessionUser as sessionUser } from "./server";
export {
  appLogs,
  deployApp,
  getApp,
  getSystemStatus,
  listApps,
  listCatalog,
  recentActivity,
  restartApp,
  stopApp,
} from "./apps";

// Form actions keep the router `action()` wrapper so useSubmission() tracks them.
export const loginOrRegister = action(lOR, "loginOrRegister");
export const logout = action(l, "logout");
