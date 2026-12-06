import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const LEGACY = join(homedir(), ".deploy-self");
const NEXT = join(homedir(), ".my-computer");

let cached: string | null = null;

/**
 * Data dir for the hub: ~/.my-computer (MY_COMPUTER_ROOT or legacy
 * DEPLOY_SELF_ROOT env override). One-time migration renames the old
 * ~/.deploy-self directory when the new one does not exist yet.
 */
export function dataDir(): string {
  if (cached) return cached;
  const override = process.env.MY_COMPUTER_ROOT ?? process.env.DEPLOY_SELF_ROOT;
  if (override) {
    cached = override;
    return cached;
  }
  try {
    if (!existsSync(NEXT) && existsSync(LEGACY)) renameSync(LEGACY, NEXT);
  } catch {
    /* files locked — fall through to whichever exists */
  }
  cached = existsSync(NEXT) ? NEXT : LEGACY;
  return cached;
}
