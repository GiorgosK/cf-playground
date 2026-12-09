// Guests API: list and add guests (D1), upload and read their documents (R2), delete with the admin key.
import { json } from "./http.js";

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

// Compare the given key with the secret in constant time (no timing hints about the secret).
async function isAdmin(request, env) {
  const given = request.headers.get("x-admin-key") || "";
  if (!env.ADMIN_KEY || !given) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, env.ADMIN_KEY].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

// Returns a Response for /api/guests routes, or null if the path is not one of them.
export async function handleGuests(request, env, url) {
  const docMatch = url.pathname.match(/^\/api\/guests\/(\d+)\/document$/);
  const delMatch = url.pathname.match(/^\/api\/guests\/(\d+)$/);

  if (url.pathname === "/api/guests" && request.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, name, room, document_key IS NOT NULL AS has_document FROM guests ORDER BY id").all();
    return json(results);
  }

  if (url.pathname === "/api/guests" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 100);
    const room = String(body.room || "").trim().slice(0, 10);
    if (!name) return json({ error: "name is required" }, 400);
    await env.DB.prepare("INSERT INTO guests (name, room) VALUES (?, ?)").bind(name, room).run();
    return json({ ok: true }, 201);
  }

  // Delete a guest (and their document). Needs the ADMIN_KEY secret in the "x-admin-key" header.
  if (delMatch && request.method === "DELETE") {
    if (!(await isAdmin(request, env))) return json({ error: "forbidden" }, 403);
    const id = Number(delMatch[1]);
    const row = await env.DB.prepare("SELECT document_key FROM guests WHERE id = ?").bind(id).first();
    if (!row) return json({ error: "guest not found" }, 404);
    if (row.document_key) await env.FILES.delete(row.document_key);
    await env.DB.prepare("DELETE FROM guests WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }

  // Upload a guest's document to R2, and remember its key in D1
  if (docMatch && request.method === "PUT") {
    const id = Number(docMatch[1]);
    const guest = await env.DB.prepare("SELECT id FROM guests WHERE id = ?").bind(id).first();
    if (!guest) return json({ error: "guest not found" }, 404);
    const size = Number(request.headers.get("content-length") || 0);
    if (!size || size > MAX_DOCUMENT_BYTES) return json({ error: "file must be 1 byte to 5 MB" }, 400);
    const key = `guests/${id}/${crypto.randomUUID()}`;
    await env.FILES.put(key, request.body, {
      httpMetadata: { contentType: request.headers.get("content-type") || "application/octet-stream" },
    });
    await env.DB.prepare("UPDATE guests SET document_key = ? WHERE id = ?").bind(key, id).run();
    return json({ ok: true }, 201);
  }

  // Read a guest's document back from R2
  if (docMatch && request.method === "GET") {
    const row = await env.DB.prepare("SELECT document_key FROM guests WHERE id = ?").bind(Number(docMatch[1])).first();
    const obj = row && row.document_key ? await env.FILES.get(row.document_key) : null;
    if (!obj) return json({ error: "no document" }, 404);
    return new Response(obj.body, {
      headers: { "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
                 "content-disposition": "inline", "x-content-type-options": "nosniff",
                 // An uploaded HTML file must not run scripts on our origin
                 "content-security-policy": "sandbox" },
    });
  }

  return null;
}
