import { action, query } from "@solidjs/router";
import { getUser as gU, logout as l, loginOrRegister as lOR } from "./server";
import {
  appLogs as aL,
  deployApp as dA,
  getApp as gA,
  getSystemStatus as gSS,
  listApps as lA,
  listCatalog as lC,
  recentActivity as rA,
  restartApp as rA2,
  stopApp as sA,
} from "./apps";

export const getUser = query(gU, "user");
export const loginOrRegister = action(lOR, "loginOrRegister");
export const logout = action(l, "logout");

export const listApps = action(lA, "listApps");
export const listCatalog = action(lC, "listCatalog");
export const getApp = action(gA, "getApp");
export const appLogs = action(aL, "appLogs");
export const recentActivity = action(rA, "recentActivity");
export const deployApp = action(dA, "deployApp");
export const stopApp = action(sA, "stopApp");
export const restartApp = action(rA2, "restartApp");
export const getSystemStatus = action(gSS, "getSystemStatus");
