# Keys and secrets

Every secret this project uses. **Never write a value in this file.** Update "last rotated"
whenever one changes. "Unknown" means the date was not recorded: rotate it and fill it in.

| Key | Service | Stored in | Scope | Owner | Last rotated |
|---|---|---|---|---|---|
| `ADMIN_PASSWORD` | VIGILANT admin login | `server/.env` | Full admin access | Project owner | Unknown |
| `ADMIN_TOTP_SECRET` | VIGILANT two-factor | `server/.env` and the owner's authenticator app | Second login factor | Project owner | Not created yet |
| `TEXTBEE_API_KEY` | textbee.dev | `server/.env` | Sends SMS from the registered phone | Project owner | Unknown |
| `INFERENCE_API_KEY` | VIGILANT inference service | `server/.env` and the inference service's environment | Runs detection | Project owner | Not in use |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile | `server/.env` | Verifies login captchas | Project owner | Not in use |

Not secret: `TURNSTILE_SITE_KEY`, `VITE_API_BASE`, `VITE_DEMO_MODE`. Anything starting with
`VITE_` is published in the browser bundle, so never put a secret in one.

`SMS_RECIPIENTS` is not a key but holds personal phone numbers. Treat it the same way.

`ADMIN_JWT_SECRET` is no longer used and can be deleted from `server/.env`.

## Rotating

- **`ADMIN_PASSWORD`**: change it in `server/.env` and restart. Every session is signed out.
- **`ADMIN_TOTP_SECRET`**: run `npm run totp:new` in `server/`, replace the value, restart, add it to the authenticator app.
- **`TEXTBEE_API_KEY`**: create a new key in the textbee.dev dashboard, replace the value, restart, use "send test SMS", then revoke the old key.
