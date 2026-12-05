import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const COOKIE_NAME = "ds_session";

export { COOKIE_NAME };

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 2 ** 15, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = await deriveKey(password, Buffer.from(salt, "hex"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function validateUsername(username: unknown): string | null {
  if (typeof username !== "string" || username.length < 3) {
    return "Usernames must be at least 3 characters long";
  }
  return null;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 6) {
    return "Passwords must be at least 6 characters long";
  }
  return null;
}

// --- login rate limiting (in-memory, per username) ---
const attempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_ATTEMPTS = 8;
const LOCK_MS = 60_000;

export function loginAllowed(username: string) {
  const a = attempts.get(username);
  return !a || a.lockedUntil <= Date.now();
}

export function recordLoginFailure(username: string) {
  const a = attempts.get(username) ?? { count: 0, lockedUntil: 0 };
  a.count += 1;
  if (a.count >= MAX_ATTEMPTS) {
    a.lockedUntil = Date.now() + LOCK_MS;
    a.count = 0;
  }
  attempts.set(username, a);
}

export function clearLoginFailures(username: string) {
  attempts.delete(username);
}

// --- sessions (DB-backed, cookie holds opaque token) ---
export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  await db.insert(schema.Sessions).values({
    token,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  return token;
}

export async function resolveSession(token: string | undefined) {
  if (!token) return null;
  const row = await db
    .select()
    .from(schema.Sessions)
    .where(eq(schema.Sessions.token, token))
    .get();
  if (!row || row.expiresAt < Date.now()) return null;
  return row.userId;
}

export async function destroySession(token: string | undefined) {
  if (!token) return;
  await db.delete(schema.Sessions).where(eq(schema.Sessions.token, token));
}

export async function getUserById(id: number) {
  return db.select().from(schema.Users).where(eq(schema.Users.id, id)).get();
}
