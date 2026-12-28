import crypto from "node:crypto";
import { config } from "../config.js";

// Have I Been Pwned range lookup: only the first 5 characters of the SHA-1 leave this
// machine. Returns true/false, or null when the service could not be reached.
export async function isPasswordLeaked(password) {
  const sha1 = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const res = await fetch(`${config.hibpUrl}/range/${sha1.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.text()).split(/\r?\n/).some((line) => {
      const [suffix, count] = line.split(":");
      return suffix === sha1.slice(5) && Number(count) > 0;
    });
  } catch {
    return null;
  }
}
