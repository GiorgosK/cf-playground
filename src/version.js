// Which version of the Worker answered. Pages loaded in a browser compare their own version with this one
// (see versionCheckScript in pages.js), so a deploy or a rollback reaches open tabs too.
//
// Generic: works for any Worker with a version_metadata binding named CF_VERSION ("local" without one).
import { json } from "./http.js";

export const appVersion = (env) => env.CF_VERSION?.id || "local";

// GET /__version: public, never cached. Answers before sign-in, so the check works on every page.
export const versionResponse = (env) =>
  json({ version: appVersion(env), commit: env.CF_VERSION?.tag || null, environment: env.ENVIRONMENT }, 200, { "cache-control": "no-store" });

// Every response says which version made it; HTML is never cached, so a reload always gets the live version.
export function stampVersion(response, env) {
  const res = new Response(response.body, response);
  res.headers.set("x-app-version", appVersion(env));
  if ((res.headers.get("content-type") || "").startsWith("text/html") && !res.headers.has("cache-control")) {
    res.headers.set("cache-control", "no-store");
  }
  return res;
}
