import { integer, text, sqliteTable } from "drizzle-orm/sqlite-core";

export const Apps = sqliteTable("apps", {
  id: text("id").primaryKey(),
  catalogId: text("catalog_id").notNull(),
  name: text("name").notNull(),
  dir: text("dir").notNull(),
  port: integer("port").notNull(),
  domain: text("domain"),
  /** JSON map of env key -> value written to .env */
  env: text("env"),
  /** catalog | local | git | image — how this app was deployed */
  kind: text("kind").notNull().default("catalog"),
  /** local path / git url / image ref depending on kind */
  source: text("source"),
  /** JSON run plan for host-run apps: {mode, install?, build?, start?, containerPort?} */
  run: text("run"),
  /** pid of the host-run process managed by runner.ts (null when not ours) */
  pid: integer("pid"),
  status: text("status").notNull().default("stopped"), // deploying | running | stopped | failed
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const Deployments = sqliteTable("deployments", {
  id: text("id").primaryKey(),
  appId: text("app_id").notNull(),
  task: text("task").notNull(),
  status: text("status").notNull().default("running"), // running | success | failed
  exitCode: integer("exit_code"),
  startedAt: integer("started_at").notNull(),
  finishedAt: integer("finished_at"),
});

export const Logs = sqliteTable("logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  appId: text("app_id").notNull(),
  deploymentId: text("deployment_id"),
  ts: integer("ts").notNull(),
  line: text("line").notNull(),
});

export const HubJobs = sqliteTable("hub_jobs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  command: text("command").notNull(),
  /** interval in minutes (minimum 1) */
  everyMin: integer("every_min").notNull(),
  enabled: integer("enabled").notNull().default(1),
  lastRunAt: integer("last_run_at"),
  lastStatus: text("last_status"),
  createdAt: integer("created_at").notNull(),
});

export const Notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull().default("info"), // info | warn | error
  title: text("title").notNull(),
  body: text("body"),
  read: integer("read").notNull().default(0),
  ts: integer("ts").notNull(),
});
