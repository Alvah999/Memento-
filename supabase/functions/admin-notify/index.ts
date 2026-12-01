// Email Super Admin (aaminkhuslen@gmail.com) on signup / gated login requests.
// Auth: shared X-Memento-Notify-Secret header from DB webhook / pg_net.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ADMIN_EMAIL = Deno.env.get("ADMIN_NOTIFY_EMAIL") || "aaminkhuslen@gmail.com";
// Prefer runtime secret; keep project default so DB webhook works before `supabase secrets set`.
const SHARED_SECRET =
  Deno.env.get("ADMIN_NOTIFY_SECRET") || "vCwb00PkAPMwhZgL7obkATgIZs6LmgGGQzIWnAqNUNw";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const FORMSUBMIT_ENDPOINT = `https://formsubmit.co/ajax/${ADMIN_EMAIL}`;

type NotifyBody = {
  type?: string;
  email?: string;
  name?: string;
  request_id?: string;
  user_id?: string;
  created_at?: string;
};

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function subjectFor(body: NotifyBody): string {
  if (body.type === "login_request") return `[MEMENTO] Login request — ${body.email || "unknown"}`;
  return `[MEMENTO] Signup request — ${body.email || body.name || "unknown"}`;
}

function textFor(body: NotifyBody): string {
  const lines = [
    "MEMENTO OS admin alert",
    "",
    `Type: ${body.type || "unknown"}`,
    `Email: ${body.email || "—"}`,
    `Name: ${body.name || "—"}`,
    `Request ID: ${body.request_id || "—"}`,
    `User ID: ${body.user_id || "—"}`,
    `At: ${body.created_at || new Date().toISOString()}`,
    "",
    "Open Control: https://memento-os-omega.vercel.app/control",
  ];
  return lines.join("\n");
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

async function sendViaFormSubmit(subject: string, text: string): Promise<boolean> {
  const res = await fetch(FORMSUBMIT_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      _subject: subject,
      message: text,
      _template: "table",
      _captcha: "false",
    }),
  });
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405 });
  }

  if (!SHARED_SECRET) {
    return new Response(JSON.stringify({ error: "misconfigured" }), { status: 500 });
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

  let channel = "none";
  if (await sendViaResend(subject, text)) {
    channel = "resend";
  } else if (await sendViaFormSubmit(subject, text)) {
    channel = "formsubmit";
  } else {
    return new Response(JSON.stringify({ error: "send_failed" }), { status: 502 });
  }

  return new Response(JSON.stringify({ ok: true, channel, to: ADMIN_EMAIL }), {
    headers: { "Content-Type": "application/json" },
  });
});
