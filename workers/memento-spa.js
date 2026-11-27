/**
 * Thin Worker in front of static SPA assets.
 * Blocks /api/* from falling through to index.html (Vite supabase mode
 * never needs a Cloudflare /api proxy).
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return Response.json(
        {
          detail:
            "API is not hosted on Cloudflare Workers. Production uses Supabase (VITE_DATA_BACKEND=supabase).",
        },
        { status: 404 },
      );
    }
    return env.ASSETS.fetch(request);
  },
};
