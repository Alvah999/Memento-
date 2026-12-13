import crypto from "node:crypto";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

function base32Decode(input) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = input.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0, value = 0; const bytes = [];
  for (const c of normalized) {
    const i = alphabet.indexOf(c);
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 0xff); }
  }
  return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buffer = Buffer.alloc(8); buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, "0");
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext()).newPage();
const http = [];
page.on("response", (r) => {
  if (r.url().includes("54321")) http.push(`${r.status()} ${r.request().method()} ${r.url().replace(/.*\/rest\/v1\//, "")}`);
});
page.on("pageerror", (e) => console.log("PAGEERR", e.message));
await page.addInitScript(() => {
  localStorage.setItem("mementos.locale", "en");
  sessionStorage.setItem("mementos.auth.openingSeen", "1");
});
await page.goto("http://127.0.0.1:5173/login");
await page.fill("#gk-email", "e2e-manager@example.test");
await page.fill("#gk-password", "MementoE2E_local_2026!");
await page.click("#gk-submit");
await page.waitForSelector(".sa-mfa-modal", { timeout: 25000 });
const secret = (await page.textContent(".sa-mfa-secret")).trim();
await page.fill('input[autocomplete="one-time-code"]', totp(secret));
await page.getByRole("button", { name: "Confirm" }).click();
await page.waitForURL("**/");
await page.waitForSelector("aside.side");
console.log("--- after login ---");
await page.waitForTimeout(8000);
const loading = await page.getByText("Loading...").count();
const body = await page.locator(".page").innerText();
console.log("loading_count", loading);
console.log("page_snippet", body.slice(0, 500));
console.log("http:\n" + http.join("\n"));
await page.screenshot({ path: "docs/batch67-shots/diag-dashboard.png", fullPage: true });
await browser.close();
