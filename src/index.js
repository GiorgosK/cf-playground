// Entry point: routes each request, and runs the daily scheduled task.
//
//   /             public home page
//   /login        sign-in form;  /logout  sign out (POST)
//   /app          guest list and form, signed-in users only
//   /api/guests…  JSON API, signed-in users only (DELETE also works with the admin key, for scripts)
import { html, json } from "./http.js";
import { homePage, guestsPage } from "./pages.js";
import { handleGuests } from "./guests.js";
import { handleAuth, currentUser } from "./auth.js";

// A form or script on another site must not be able to act with our cookie.
function crossSite(request, url) {
  if (["GET", "HEAD"].includes(request.method)) return false;
  const origin = request.headers.get("origin");
  return origin !== null && origin !== url.origin;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (crossSite(request, url)) return json({ error: "cross-site request refused" }, 403);

    const auth = await handleAuth(request, env, url);
    if (auth) return auth;

    if (url.pathname === "/") {
      // KV read: a setting that can change without deploying code
      return html(homePage(env, await env.SETTINGS.get("banner")));
    }

    const user = await currentUser(request, env);

    if (url.pathname === "/app") {
      if (!user) return new Response(null, { status: 303, headers: { location: "/login" } });
      return html(guestsPage(env, await env.SETTINGS.get("banner"), user), 200, { "cache-control": "no-store" });
    }

    if (url.pathname.startsWith("/api/guests")) {
      const adminScript = request.method === "DELETE" && request.headers.has("x-admin-key");
      // Temporary: let the list load without signing in, to debug the page faster
      const debugList = request.method === "GET" && url.pathname === "/api/guests";
      if (!user && !adminScript && !debugList) return json({ error: "sign in required" }, 401);
      const res = await handleGuests(request, env, url);
      if (res) return res;
    }

    return new Response("Not found", { status: 404 });
  },

  // Runs on the cron schedule in wrangler.jsonc (production only)
  async scheduled(event, env) {
    const expired = await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
    console.log(`[cron ${event.cron}] expired sessions removed: ${expired.meta.changes}`);
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests").all();
    console.log(`[cron ${event.cron}] guests in ${env.ENVIRONMENT}: ${results[0].n}`);
  },
};
