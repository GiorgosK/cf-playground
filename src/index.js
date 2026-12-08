// A tiny Worker: one HTML page, a small JSON API on D1, and a daily scheduled task.

const html = (env) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CF Playground</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
li{margin:4px 0}form{display:flex;gap:8px;margin:16px 0}input{flex:1;padding:6px}
.env{display:inline-block;padding:2px 8px;border-radius:4px;background:#eef;font-size:12px}</style></head>
<body><h1>CF Playground <span class="env">${env.ENVIRONMENT}</span></h1>
<form id="f"><input name="name" placeholder="Guest name" required><input name="room" placeholder="Room"><button>Add</button></form>
<ul id="list"></ul>
<script>
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function load() {
  const r = await fetch("/api/guests"); const rows = await r.json();
  document.getElementById("list").innerHTML = rows.map(g => "<li>" + esc(g.name) + " (room " + esc(g.room) + ")</li>").join("");
}
document.getElementById("f").onsubmit = async e => {
  e.preventDefault();
  await fetch("/api/guests", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
  e.target.reset(); load();
};
load();
</script></body></html>`;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/guests" && request.method === "GET") {
      const { results } = await env.DB.prepare("SELECT id, name, room FROM guests ORDER BY id").all();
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

    if (url.pathname === "/") {
      return new Response(html(env), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return new Response("Not found", { status: 404 });
  },

  // Runs on the cron schedule in wrangler.jsonc
  async scheduled(event, env) {
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests").all();
    console.log(`[cron ${event.cron}] guests in ${env.ENVIRONMENT}: ${results[0].n}`);
  },
};
