// Optional Resend mailer for Super Admin alerts.
// JWT verification is off; callers must present ADMIN_NOTIFY_SECRET from Edge secrets.
// There is intentionally no hardcoded secret fallback.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ADMIN_EMAIL = Deno.env.get("ADMIN_NOTIFY_EMAIL") || "aaminkhuslen@gmail.com";
const SHARED_SECRET = Deno.env.get("ADMIN_NOTIFY_SECRET") || "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";

type NotifyBody = {
  type?: string;
  email?: string;
  name?: string;
  request_id?: string;
  user_id?: string;
  created_at?: string;
};

function scrub(value: unknown, max = 160): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function subjectFor(body: NotifyBody): string {
  const email = scrub(body.email, 120) || scrub(body.name, 80) || "unknown";
  if (scrub(body.type, 40) === "login_request") return `[MEMENTO] Login request — ${email}`;
  return `[MEMENTO] Signup request — ${email}`;
}

function textFor(body: NotifyBody): string {
  return [
    "MEMENTO OS admin alert",
    "",
    `Type: ${scrub(body.type, 40) || "unknown"}`,
    `Email: ${scrub(body.email, 120) || "—"}`,
    `Name: ${scrub(body.name, 120) || "—"}`,
    `Request ID: ${scrub(body.request_id, 80) || "—"}`,
    `User ID: ${scrub(body.user_id, 80) || "—"}`,
    `At: ${scrub(body.created_at, 40) || new Date().toISOString()}`,
    "",
    "Open Control: https://memento-os-omega.vercel.app/control",
  ].join("\n");
}

async function sendViaResend(subject: string, text: string): Promise<boolean> {
  if (!RESEND_API_KEY) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "MEMENTO OS <onboarding@resend.dev>",
      to: [ADMIN_EMAIL],
      subject,
      text,
    }),
  });
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405 });
  }

  // Fail closed: never accept a committed/default secret.
  if (!SHARED_SECRET) {
    return new Response(JSON.stringify({ error: "misconfigured" }), { status: 503 });
  }

  const provided = req.headers.get("X-Memento-Notify-Secret") || "";
  if (!timingSafeEqual(provided, SHARED_SECRET)) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  let body: NotifyBody = {};
  try {
    body = (await req.json()) as NotifyBody;
  } catch {
    return new Response(JSON.stringify({ error: "invalid_json" }), { status: 400 });
  }

  const subject = subjectFor(body);
  const text = textFor(body);
  if (!(await sendViaResend(subject, text))) {
    // FormSubmit is handled directly from Postgres (no shared secret). This Edge
    // path is Resend-only and stays dark until ADMIN_NOTIFY_SECRET + RESEND_API_KEY exist.
    return new Response(JSON.stringify({ error: "send_failed" }), { status: 502 });
  }

  return new Response(JSON.stringify({ ok: true, channel: "resend", to: ADMIN_EMAIL }), {
    headers: { "Content-Type": "application/json" },
  });
});
