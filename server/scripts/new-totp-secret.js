// Prints a new two-factor secret for ADMIN_TOTP_SECRET. Run: npm run totp:new
import crypto from "node:crypto";
import { base32Encode } from "../src/lib/totp.js";

const secret = base32Encode(crypto.randomBytes(20));
console.log(`ADMIN_TOTP_SECRET=${secret}`);
console.log(`\nAdd the line above to server/.env, then add it to your authenticator app as a time-based key:\n  ${secret}`);
console.log(`or open this link on the phone:\n  otpauth://totp/VIGILANT:admin?secret=${secret}&issuer=VIGILANT`);
