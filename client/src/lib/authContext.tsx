import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, setUnauthorizedHandler } from "./api";

// The session lives in an HttpOnly cookie that scripts cannot read, so the UI only knows
// what the server tells it: "checking" until the first answer, then in or out.
type AuthState = "checking" | "in" | "out";

const AuthContext = createContext<{
  state: AuthState;
  isAdmin: boolean;
  login: () => void;
  logout: () => void;
} | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>("checking");

  useEffect(() => {
    setUnauthorizedHandler(() => setState("out"));
    api
      .session()
      .then((s) => setState(s.authenticated ? "in" : "out"))
      .catch(() => setState("out"));
  }, []);

  const login = useCallback(() => setState("in"), []);
  const logout = useCallback(() => {
    api.logout().catch(() => {});
    setState("out");
  }, []);

  return <AuthContext.Provider value={{ state, isAdmin: state === "in", login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
