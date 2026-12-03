import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * The writing desk has one user and one password, `DESK_PASSWORD`. A session is
 * a cookie holding an expiry and its signature; the signing key is derived from
 * the password, so changing the password signs everyone out. Server only.
 */

const COOKIE = "masa";
const DAYS = 30;

const digest = (s: string) => createHash("sha256").update(s).digest();

function key(): Buffer | null {
  const password = process.env.DESK_PASSWORD;
  return password ? digest(`masa-session:${password}`) : null;
}

const sign = (k: Buffer, expiry: number) =>
  createHmac("sha256", k).update(String(expiry)).digest("base64url");

export function passwordMatches(input: string): boolean {
  const password = process.env.DESK_PASSWORD;
  if (!password) return false;
  // Hash both sides so the comparison is constant-time whatever the lengths.
  return timingSafeEqual(digest(input), digest(password));
}

export async function startSession() {
  const k = key();
  if (!k) throw new Error("DESK_PASSWORD is not set.");
  const expiry = Date.now() + DAYS * 86_400_000;
  (await cookies()).set(COOKIE, `${expiry}.${sign(k, expiry)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/masa",
    maxAge: DAYS * 86_400,
  });
}

export async function endSession() {
  (await cookies()).set(COOKIE, "", { path: "/masa", maxAge: 0 });
}

export async function hasSession(): Promise<boolean> {
  const k = key();
  if (!k) return false;
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return false;
  const [raw, sig] = value.split(".");
  const expiry = Number(raw);
  if (!sig || !Number.isFinite(expiry) || expiry < Date.now()) return false;
  const expected = Buffer.from(sign(k, expiry));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const deskConfig = () => ({
  password: Boolean(process.env.DESK_PASSWORD),
  github: Boolean(process.env.GITHUB_TOKEN),
});
