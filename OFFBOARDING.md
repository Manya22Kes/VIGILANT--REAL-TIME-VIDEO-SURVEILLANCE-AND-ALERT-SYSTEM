# Offboarding checklist

Do all of this the same day someone leaves. VIGILANT has one shared admin login, so its
password and two-factor secret must change every time.

- [ ] **VIGILANT admin**: change `ADMIN_PASSWORD` and `ADMIN_TOTP_SECRET` in `server/.env`, then restart. This signs out every session.
- [ ] **GitHub**: repository Settings → Collaborators → Remove. Also check Settings → Deploy keys and Settings → Webhooks.
- [ ] **Vercel**: Team Settings → Members → Remove. Delete tokens they created and check the project's environment variables.
- [ ] **textbee.dev**: rotate `TEXTBEE_API_KEY`. Remove their phone if it was the SMS gateway, and take their number out of `SMS_RECIPIENTS`.
- [ ] **Cloudflare** (if the captcha is on): remove the member and rotate `TURNSTILE_SECRET_KEY`.
- [ ] **Server or host**: remove their SSH key, user account and hosting login.
- [ ] **Database and snapshots**: ask them to delete local copies and backups. They contain footage of people.
- [ ] **Domain registrar, email, analytics** (if used): remove their access.
- [ ] Update "last rotated" in [KEYS.md](KEYS.md).

Checked by: ____________  Date: ____________
