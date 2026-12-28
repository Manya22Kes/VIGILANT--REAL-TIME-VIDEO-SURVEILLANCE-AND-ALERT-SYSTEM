import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/authContext";

interface Turnstile {
  render: (el: HTMLElement, options: { sitekey: string; theme: string; callback: (token: string) => void }) => string;
  reset: () => void;
}
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

export default function Login() {
  const { login } = useAuth();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeRequired, setCodeRequired] = useState(false);
  const [captchaSiteKey, setCaptchaSiteKey] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const captchaRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api
      .session()
      .then((s) => {
        setCodeRequired(s.codeRequired);
        setCaptchaSiteKey(s.captchaSiteKey);
      })
      .catch(() => {});
  }, []);

  // The captcha script is only loaded when the server has a site key configured.
  useEffect(() => {
    if (!captchaSiteKey) return;
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => {
      if (captchaRef.current) turnstile()?.render(captchaRef.current, { sitekey: captchaSiteKey, theme: "dark", callback: setCaptcha });
    };
    document.head.appendChild(script);
    return () => script.remove();
  }, [captchaSiteKey]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.login({ password, ...(codeRequired && { code }), ...(captchaSiteKey && { captcha }) });
      login();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError(codeRequired ? "incorrect password or code" : "incorrect password");
      else if (err instanceof ApiError && err.status === 403) setError("captcha check failed - try again");
      else if (err instanceof ApiError && err.status === 429) setError("too many attempts - wait a few minutes and try again");
      else setError("could not reach the backend - is it running?");
      // A captcha token works once, so get a fresh one for the next try.
      setCaptcha("");
      turnstile()?.reset();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center h-dvh p-4 bg-[#050608] font-mono text-[#93a2a8]">
      <form onSubmit={submit} className="w-full max-w-xs border border-[#132227] p-6 rounded">
        <div className="text-[#f5f8f9] font-bold tracking-widest mb-6">VIGILANT.</div>
        <label className="block text-[11px] tracking-wide mb-2">admin password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
          className="w-full px-3 py-2 mb-3 bg-[#070b0d] border border-[#1f4952] text-[#f5f8f9] text-base sm:text-xs rounded outline-none focus:border-[#4de8f5]"
        />
        {codeRequired && (
          <>
            <label className="block text-[11px] tracking-wide mb-2">6-digit code from your authenticator app</label>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="w-full px-3 py-2 mb-3 bg-[#070b0d] border border-[#1f4952] text-[#f5f8f9] text-base sm:text-xs rounded outline-none focus:border-[#4de8f5]"
            />
          </>
        )}
        {captchaSiteKey && <div ref={captchaRef} className="mb-3" />}
        {error && <div className="text-xs text-[#ff6b5e] mb-3">{error}</div>}
        <button
          type="submit"
          disabled={loading || !password || (codeRequired && code.length !== 6) || (captchaSiteKey !== null && !captcha)}
          className="w-full px-4 py-2 text-xs tracking-wide border border-[#1f4952] text-[#4de8f5] hover:bg-[#0f2226] rounded disabled:opacity-40"
        >
          {loading ? "logging in…" : "log in"}
        </button>
      </form>
    </div>
  );
}
