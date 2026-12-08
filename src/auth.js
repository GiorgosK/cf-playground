// Sign-in with username and password, and sessions kept in D1.
//
// Passwords: PBKDF2-SHA256, 100,000 iterations, random 16-byte salt, stored as
//   pbkdf2_sha256$<iterations>$<salt base64>$<hash base64>
// (scripts/create-user.mjs writes the same format).
// Sessions: a random 32-byte token in an HttpOnly cookie; D1 stores only its SHA-256.
import { html } from "./http.js";
import { loginPage } from "./pages.js";

const ITERATIONS = 100_000; // the most Workers allow for PBKDF2
const SESSION_SECONDS = 24 * 60 * 60;
const COOKIE = "session";

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2_sha256$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, iter, salt, hash] = String(stored).split("$");
  if (scheme !== "pbkdf2_sha256" || !salt || !hash) return false;
  const actual = await pbkdf2(password, unb64(salt), Number(iter));
  const expected = unb64(hash);
  return actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected);
}

// Used when the username does not exist, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = "pbkdf2_sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

const tokenId = async (token) => hex(await crypto.subtle.digest("SHA-256", enc.encode(token)));

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

const sessionCookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// The signed-in user for this request, or null.
export async function currentUser(request, env) {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.id = ? AND sessions.expires_at > datetime('now')`).bind(await tokenId(token)).first();
}

// Handles /login and /logout. Returns a Response, or null for other paths.
export async function handleAuth(request, env, url) {
  if (url.pathname === "/login" && request.method === "GET") {
    return html(loginPage(env));
  }

  if (url.pathname === "/login" && request.method === "POST") {
    const form = await request.formData().catch(() => new FormData());
    const username = String(form.get("username") || "").trim().toLowerCase().slice(0, 64);
    const password = String(form.get("password") || "").slice(0, 256);
    const user = await env.DB.prepare("SELECT id, password_hash FROM users WHERE username = ?").bind(username).first();
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) return html(loginPage(env, "Wrong username or password."), 401);

    const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]);
    await env.DB.prepare(
      `INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_SECONDS} seconds'))`)
      .bind(await tokenId(token), user.id).run();
    return new Response(null, { status: 303, headers: { location: "/app", "set-cookie": sessionCookie(token, SESSION_SECONDS) } });
  }

  if (url.pathname === "/logout" && request.method === "POST") {
    const token = readCookie(request, COOKIE);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await tokenId(token)).run();
    return new Response(null, { status: 303, headers: { location: "/", "set-cookie": sessionCookie("", 0) } });
  }

  return null;
}
