// Cloudflare Worker for Three Clocks: /api/availability is handled here, everything else is the page.
import { onRequest } from "./functions/api/availability.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/availability") return onRequest({ request, env });
    return env.ASSETS.fetch(request);
  },
};
