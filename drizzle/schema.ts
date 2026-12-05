import { integer, text, sqliteTable } from "drizzle-orm/sqlite-core";

export const Users = sqliteTable("users", {
  id: integer("id").primaryKey().unique().notNull(),
  username: text("username").notNull().default(""),
  password: text("password").notNull().default(""),
});

export const Sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const Apps = sqliteTable("apps", {
  id: text("id").primaryKey(),
  catalogId: text("catalog_id").notNull(),
  name: text("name").notNull(),
  dir: text("dir").notNull(),
  port: integer("port").notNull(),
  domain: text("domain"),
  /** JSON map of env key -> value written to .env */
  env: text("env"),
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
