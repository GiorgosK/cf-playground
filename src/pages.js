// HTML pages. Everything shown from data goes through escapeHtml.
import { escapeHtml } from "./http.js";
import { appVersion } from "./version.js";

// Keeps open tabs on the live version. The page knows its own version; on focus, on return to the tab and every
// minute it asks /__version. If another version is live (a deploy or a rollback happened), it reloads itself,
// unless the user has typed something: then it shows a notice and lets them reload when ready.
// A reload happens at most once a minute, so two versions live at once (gradual deploy) cannot cause a loop.
const versionCheckScript = `<script>
(() => {
  const mine = document.querySelector('meta[name="app-version"]').content;
  const changed = el => el.type === "file" ? el.files.length > 0
    : el.type === "checkbox" || el.type === "radio" ? el.checked !== el.defaultChecked
    : !["hidden", "submit", "button"].includes(el.type) && el.value !== el.defaultValue;
  const typing = () => [...document.querySelectorAll("input, textarea, select")].some(changed);
  let busy = false;
  async function check() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const res = await fetch("/__version", { cache: "no-store" });
      const live = res.ok && (await res.json()).version;
      if (!live || live === mine) return;
      const last = Number(sessionStorage.getItem("version-reload-at")) || 0;
      if (!typing() && Date.now() - last > 60000) {
        sessionStorage.setItem("version-reload-at", String(Date.now()));
        location.reload();
      } else {
        document.getElementById("new-version").hidden = false;
      }
    } catch { /* offline: try again later */ } finally { busy = false; }
  }
  setInterval(check, 60000);
  addEventListener("focus", check);
  addEventListener("pageshow", e => e.persisted && check());
  document.addEventListener("visibilitychange", check);
})();
</script>`;

const layout = (env, { title, banner, body }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="app-version" content="${escapeHtml(appVersion(env))}">
<title>${escapeHtml(title)} · CF Playground (${escapeHtml(env.ENVIRONMENT)})</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px}
li{margin:6px 0}form{display:flex;gap:8px;margin:16px 0}input{flex:1;padding:6px}
.env{display:inline-block;padding:2px 8px;border-radius:4px;font-size:12px;background:${env.ENVIRONMENT === "production" ? "#fde2e2" : "#e2f0fd"}}
.doc{font-size:13px;margin-left:8px}.banner{padding:8px 12px;background:#fff6d6;border-radius:4px}footer{margin-top:40px;font-size:12px;color:#777}.login{flex-direction:column;max-width:320px}.login label{display:flex;flex-direction:column}.error{color:#a00}</style></head>
<body><p id="new-version" class="banner" role="status" hidden>A new version of this app is live.
Save what you are typing, then <button type="button" onclick="location.reload()">Reload</button></p>
<h1>CF Playground <span class="env">${escapeHtml(env.ENVIRONMENT)}</span></h1>
${banner ? `<p class="banner">${escapeHtml(banner)}</p>` : ""}
${body}
<footer>${escapeHtml(env.ENVIRONMENT)} · version ${escapeHtml((env.CF_VERSION?.id || "local").slice(0, 8))}${
  env.CF_VERSION?.tag ? " · commit " + escapeHtml(env.CF_VERSION.tag) : ""}${
  env.CF_VERSION?.timestamp ? " · uploaded " + escapeHtml(env.CF_VERSION.timestamp.slice(0, 16).replace("T", " ")) + " UTC" : ""}</footer>
${versionCheckScript}
</body></html>`;

const guestsUi = `<form id="f"><input name="name" placeholder="Guest name" required><input name="room" placeholder="Room"><button>Add</button></form>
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
</script>`;

export const loginPage = (env, error) => layout(env, { title: "Log in", body: `
<h2>Log in</h2>
${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/login" class="login">
  <label>Username <input name="username" autocomplete="username" required></label>
  <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
  <button>Log in</button>
</form>` });

export const homePage = (env, banner) => layout(env, { title: "Welcome", banner, body: `
<h2>Welcome to {{hotel_name}}</h2>
<p>This is the public part of the CF Playground. The guest list is for signed-in staff only.</p>
<p><a href="/login">Log in</a></p>` });

export const guestsPage = (env, banner, user) => layout(env, { title: "Guests", banner, body: `
<p class="who">Signed in as <strong>${escapeHtml(user.username)}</strong>
<form method="post" action="/logout" style="display:inline;margin:0"><button>Log out</button></form></p>
${guestsUi}` });
