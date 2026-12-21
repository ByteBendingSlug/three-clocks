// Cloudflare Worker for Three Clocks: the /api/... addresses are handled here, everything else is the page.
import { onRequest as availability } from "./functions/api/availability.js";
import { onRequest as cards } from "./functions/api/cards.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/availability") return availability({ request, env });
    if (url.pathname === "/api/cards") return cards({ request, env });
    return env.ASSETS.fetch(request);
  },
};
