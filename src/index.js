// Entry point: routes each request, and runs the daily scheduled task.
import { html } from "./http.js";
import { guestsPage } from "./pages.js";
import { handleGuests } from "./guests.js";
import { handleAuth } from "./auth.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const auth = await handleAuth(request, env, url);
    if (auth) return auth;

    if (url.pathname.startsWith("/api/guests")) {
      const res = await handleGuests(request, env, url);
      if (res) return res;
    }

    if (url.pathname === "/") {
      // KV read: a setting that can change without deploying code
      const banner = await env.SETTINGS.get("banner");
      return html(guestsPage(env, banner));
    }
    return new Response("Not found", { status: 404 });
  },

  // Runs on the cron schedule in wrangler.jsonc (production only)
  async scheduled(event, env) {
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests").all();
    console.log(`[cron ${event.cron}] guests in ${env.ENVIRONMENT}: ${results[0].n}`);
  },
};
