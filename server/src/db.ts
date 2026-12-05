import { drizzle } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as schema from "../../drizzle/schema";

const here = dirname(fileURLToPath(import.meta.url));
// server/src/db.ts -> repo root
const root = join(here, "..", "..");

const client = createClient({ url: `file:${join(root, "drizzle", "db.sqlite")}` });

export const db = drizzle(client, { schema });
export { schema };
