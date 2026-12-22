import { useCallback, useMemo, useState, type SetStateAction } from "react";

export function readSelection(key: string | null): string | null {
  try {
    return key ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function saveSelection(key: string | null, value: string) {
  try {
    if (key) localStorage.setItem(key, value);
  } catch {
    // In navigazione privata resta disponibile lo stato in memoria.
  }
}

function initial(key: string | null) {
  try {
    const ids: unknown = JSON.parse(readSelection(key) ?? "null");
    if (Array.isArray(ids) && ids.every(id => typeof id === "string")) {
      return { key, ids: ids as string[] };
    }
  } catch {
    // Preferenza non leggibile, usa la selezione iniziale.
  }
  return { key, ids: null };
}

// null segue anche i nuovi calendari, [] conserva una deselezione esplicita.
export function useMarketingSelection(key: string | null, items: readonly { id: string }[]) {
  const [state, setState] = useState(() => initial(key));
  const current = state.key === key ? state : initial(key);
  if (current !== state) setState(current);
  const ids = useMemo(() => items.map(item => item.id), [items]);
  const selected = useMemo(() => current.ids === null ? ids :
    ids.filter(id => current.ids?.includes(id)), [current.ids, ids]);
  const update = useCallback((action: SetStateAction<string[]>) => {
    const next = typeof action === "function" ? action(selected) : action;
    const value = ids.length && ids.every(id => next.includes(id)) ? null : next;
    setState({ key, ids: value });
    saveSelection(key, JSON.stringify(value));
  }, [key, ids, selected]);
  return [selected, update] as const;
}
