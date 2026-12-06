/**
 * DISABLED for SPA use. Verified MFA factor deletion must not be reachable with
 * an AAL1 JWT + service role — that bypasses GoTrue's AAL2 unenroll gate.
 *
 * Owner-authorized AAL1 lockout recovery is performed out-of-band (Dashboard /
 * Auth Admin with service role by an operator), never from the browser client.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

Deno.serve((_req: Request) =>
  new Response(
    JSON.stringify({
      error: "disabled",
      detail:
        "AAL1 Auth Admin MFA deletion is disabled. Use out-of-band owner recovery; SPA must keep GoTrue AAL2 unenroll.",
    }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  )
);
