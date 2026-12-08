// A tiny Worker: one HTML page, a small JSON API on D1, documents in R2, and a daily scheduled task.

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const page = (env, banner) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CF Playground (${env.ENVIRONMENT})</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px}
li{margin:6px 0}form{display:flex;gap:8px;margin:16px 0}input{flex:1;padding:6px}
.env{display:inline-block;padding:2px 8px;border-radius:4px;font-size:12px;background:${env.ENVIRONMENT === "production" ? "#fde2e2" : "#e2f0fd"}}
.doc{font-size:13px;margin-left:8px}.banner{padding:8px 12px;background:#fff6d6;border-radius:4px}footer{margin-top:40px;font-size:12px;color:#777}</style></head>
<body><h1>CF Playground <span class="env">${env.ENVIRONMENT}</span></h1>
${banner ? `<p class="banner">${escapeHtml(banner)}</p>` : ""}
<form id="f"><input name="name" placeholder="Guest name" required><input name="room" placeholder="Room"><button>Add</button></form>
<ul id="list"></ul>
<script>
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function load() {
  const rows = await (await fetch("/api/guests")).json();
  document.getElementById("list").innerHTML = rows.map(g =>
    "<li>" + esc(g.name) + " (room " + esc(g.room) + ")" +
    (g.has_document ? ' <a class="doc" href="/api/guests/' + g.id + '/document" target="_blank">document</a>'
                    : ' <label class="doc">upload document <input type="file" data-id="' + g.id + '" hidden></label>') +
    "</li>").join("");
}
document.getElementById("f").onsubmit = async e => {
  e.preventDefault();
  await fetch("/api/guests", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
  e.target.reset(); load();
};
document.getElementById("list").onchange = async e => {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const r = await fetch("/api/guests/" + e.target.dataset.id + "/document",
    { method: "PUT", headers: { "content-type": file.type || "application/octet-stream" }, body: file });
  if (!r.ok) alert((await r.json()).error || "Upload failed");
  load();
};
load();
</script>
<footer>${env.ENVIRONMENT} · version ${escapeHtml((env.CF_VERSION?.id || "local").slice(0, 8))}${
  env.CF_VERSION?.timestamp ? " · uploaded " + escapeHtml(env.CF_VERSION.timestamp.slice(0, 16).replace("T", " ")) + " UTC" : ""}</footer>
</body></html>`;

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

// Compare the given key with the secret in constant time (no timing hints about the secret).
async function isAdmin(request, env) {
  const given = request.headers.get("x-admin-key") || "";
  if (!env.ADMIN_KEY || !given) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, env.ADMIN_KEY].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const docMatch = url.pathname.match(/^\/api\/guests\/(\d+)\/document$/);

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
    const delMatch = url.pathname.match(/^\/api\/guests\/(\d+)$/);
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

    if (url.pathname === "/") {
      // KV read: a setting that can change without deploying code
      const banner = await env.SETTINGS.get("banner");
      return new Response(page(env, banner), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return new Response("Not found", { status: 404 });
  },

  // Runs on the cron schedule in wrangler.jsonc (production only)
  async scheduled(event, env) {
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests").all();
    console.log(`[cron ${event.cron}] guests in ${env.ENVIRONMENT}: ${results[0].n}`);
  },
};
