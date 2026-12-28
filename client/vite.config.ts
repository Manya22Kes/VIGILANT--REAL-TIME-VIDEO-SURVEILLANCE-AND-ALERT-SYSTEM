import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import vercel from './vercel.json' with { type: 'json' }

// Written into index.html at build time, so it applies on any host. The headers a <meta>
// tag cannot set (frame-ancestors, HSTS and so on) are in vercel.json.
function contentSecurityPolicy(apiOrigin: string): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self' https://challenges.cloudflare.com", // Turnstile captcha, if switched on
    'frame-src https://challenges.cloudflare.com',
    "style-src 'self'",
    `img-src 'self' blob: data: ${apiOrigin}`,
    "media-src 'self' blob:",
    `connect-src 'self' ${apiOrigin}`,
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const apiOrigin = new URL(env.VITE_API_BASE || 'http://localhost:4000').origin
  return {
    plugins: [react(), tailwindcss(), contentSecurityPolicy(apiOrigin)],
    build: { sourcemap: false },
    // Only reachable from this machine. A dev server must never face a network.
    server: { port: 5173 },
    // `npm run preview` sends the same headers as production, so they can be checked locally.
    preview: { headers: Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value])) },
  }
})
