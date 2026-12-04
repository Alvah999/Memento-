// Resend mailer for Super Admin + applicant alerts.
// JWT verification is off; callers must present ADMIN_NOTIFY_SECRET.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ADMIN_EMAIL =
  Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ||
  Deno.env.get("ADMIN_NOTIFY_EMAIL") ||
  "";
const SHARED_SECRET = Deno.env.get("ADMIN_NOTIFY_SECRET") || "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") || "MEMENTO OS <onboarding@resend.dev>";
const APP_URL = (Deno.env.get("APP_URL") || "https://mementosadmin.vercel.app").replace(/\/$/, "");

type NotifyBody = {
  type?: string;
  email?: string;
  name?: string;
  request_id?: string;
  user_id?: string;
  created_at?: string;
  status?: string;
  role?: string;
  reason?: string;
};

function scrub(value: unknown, max = 160): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

/** Escape untrusted signup metadata before interpolating into Resend HTML. */
function escapeHtml(value: unknown, max = 160): string {
  return scrub(value, max)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function subjectFor(body: NotifyBody): string {
  const email = scrub(body.email, 120) || scrub(body.name, 80) || "unknown";
  const type = scrub(body.type, 40);
  if (type === "login_request") return `[MEMENTO] Login request — ${email}`;
  if (type === "applicant_decision") return `[MEMENTO] Registration ${scrub(body.status, 20) || "update"}`;
  if (type === "password_reset_request") return `[MEMENTO] Password reset — ${email}`;
  return `[MEMENTO] Signup request — ${email}`;
}

function reviewUrl(requestId: string): string {
  const id = scrub(requestId, 80);
  return id ? `${APP_URL}/admin/requests/${encodeURIComponent(id)}` : `${APP_URL}/admin/requests`;
}

function logoHtml(): string {
  // Inline MEMENTOS mark — no external asset dependency in mail clients.
  return `<div style="margin:0 0 16px 0">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;border-radius:10px;background:#7955BD;color:#fff;font:700 18px Georgia,serif;text-align:center;vertical-align:middle">M</td>
      <td style="padding-left:10px;font:700 16px Georgia,serif;color:#1b1630;letter-spacing:0.04em">MEMENTOS</td>
    </tr></table>
  </div>`;
}

function htmlFor(body: NotifyBody): string {
  const type = escapeHtml(body.type, 40) || "signup_request";
  const email = escapeHtml(body.email, 120) || "—";
  const name = escapeHtml(body.name, 120) || "—";
  const created = escapeHtml(body.created_at, 40) || escapeHtml(new Date().toISOString(), 40);
  const requestId = scrub(body.request_id, 80);

  if (type === "applicant_decision") {
    const status = escapeHtml(body.status, 20) || "update";
    const role = escapeHtml(body.role, 40) || "—";
    return `${logoHtml()}
      <p>Your registration was <strong>${status}</strong>.</p>
      <p>Name: ${name}<br/>Email: ${email}<br/>Role: ${role}</p>`;
  }

  if (type === "password_reset_request") {
    return `${logoHtml()}<p>A Super Admin queued a password reset for ${email}.</p>`;
  }

  const url = escapeHtml(reviewUrl(requestId), 240);
  return `${logoHtml()}
    <p>New registration request</p>
    <p>Name: <strong>${name}</strong><br/>Email: <strong>${email}</strong><br/>Date: ${created}</p>
    <p><a href="${url}" style="display:inline-block;padding:10px 14px;border-radius:8px;background:#7955BD;color:#fff;text-decoration:none">Review Request</a></p>
  `;
}

function textFor(body: NotifyBody): string {
  const type = scrub(body.type, 40) || "signup_request";
  if (type === "applicant_decision") {
    return `Registration ${scrub(body.status, 20)}\nEmail: ${scrub(body.email)}\n`;
  }
  return [
    "MEMENTOS admin alert",
    `Type: ${type}`,
    `Email: ${scrub(body.email) || "—"}`,
    `Name: ${scrub(body.name) || "—"}`,
    `Request ID: ${scrub(body.request_id) || "—"}`,
    `Review Request: ${reviewUrl(scrub(body.request_id))}`,
  ].join("\n");
}

async function sendViaResend(to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!RESEND_API_KEY || !to) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [to],
      subject,
      text,
      html,
    }),
  });
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405 });
  }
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

  const type = scrub(body.type, 40);
  const to =
    type === "applicant_decision"
      ? scrub(body.email, 120)
      : ADMIN_EMAIL;
  if (!to) {
    return new Response(JSON.stringify({ error: "missing_recipient" }), { status: 400 });
  }

  const subject = subjectFor(body);
  const text = textFor(body);
  const html = htmlFor(body);
  if (!(await sendViaResend(to, subject, text, html))) {
    return new Response(JSON.stringify({ error: "send_failed" }), { status: 502 });
  }
  return new Response(JSON.stringify({ ok: true, channel: "resend", to }), {
    headers: { "Content-Type": "application/json" },
  });
});
