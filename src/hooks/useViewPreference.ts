import { useCallback, useEffect, useState, type SetStateAction } from "react";
import { useAuth } from "@/contexts/AuthContext";

type Choice = string | boolean | number;

// Persist only display choices. Never use for drafts, record selections or actions.
export function useViewPreference<T extends Choice>(
  name: string, fallback: T, allowed?: readonly T[] | ((value: T) => boolean), override?: T,
) {
  const { user, effectiveCompany, viewAsUserId } = useAuth();
  const key = user?.id && effectiveCompany?.id && !viewAsUserId
    ? `view-choice:v1:${user.id}:${effectiveCompany.id}:${name}` : null;
  const read = () => {
    if (key && override === undefined) {
      try {
        const value: T = JSON.parse(localStorage.getItem(key) ?? "null");
        if (typeof value === typeof fallback && (!allowed ||
            (typeof allowed === "function" ? allowed(value) : allowed.includes(value)))) {
          return { key, value, changed: false };
        }
      } catch { /* Storage may be disabled. */ }
    }
    return { key, value: override ?? fallback, changed: false };
  };
  const [state, setState] = useState(read);
  if (state.key !== key) setState(read());
  const update = useCallback((next: SetStateAction<T>) => {
    setState(prev => ({ key: prev.key, changed: true,
      value: typeof next === "function" ? next(prev.value) : next }));
  }, []);
  useEffect(() => {
    if (!key || key !== state.key || !state.changed) return;
    try { localStorage.setItem(key, JSON.stringify(state.value)); } catch { /* In-memory only. */ }
  }, [key, state]);
  return [state.value, update] as const;
}
