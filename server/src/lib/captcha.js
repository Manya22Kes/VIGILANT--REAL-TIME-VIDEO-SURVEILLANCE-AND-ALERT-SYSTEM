import { config } from "../config.js";

// Cloudflare Turnstile, verified server-side. Off until both TURNSTILE keys are set; once
// on, a missing or invalid token and an unreachable verifier are all refused.
export async function captchaPassed(token) {
  if (!config.turnstile.secretKey) return true;
  if (typeof token !== "string" || !token) return false;
  try {
    const res = await fetch(config.turnstile.verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: config.turnstile.secretKey, response: token }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok && (await res.json()).success === true;
  } catch {
    return false;
  }
}
