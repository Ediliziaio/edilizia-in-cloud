import { useState } from "react";
import { useChiaveStudio } from "../BozzaStudio";

function leggi(key: string): string[] {
  if (!key) return [];
  try {
    const a = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function useRaccoltaStudio(company: string | null) {
  const scope = useChiaveStudio(company);
  const [data, setData] = useState<{
    scope: string;
    preferiti: string[];
    recenti: string[];
  } | null>(null);
  const [error, setError] = useState(false);
  const current =
    data?.scope === scope
      ? data
      : {
          scope,
          preferiti: leggi(scope && scope + ":preferiti"),
          recenti: leggi(scope && scope + ":recenti"),
        };
  function aggiorna(tipo: "preferiti" | "recenti", id: string) {
    const remaining = current[tipo].filter((x) => x !== id);
    const items =
      tipo === "recenti"
        ? [id, ...remaining].slice(0, 12)
        : current.preferiti.includes(id)
          ? remaining
          : [id, ...remaining];
    setData({ ...current, [tipo]: items });
    if (scope)
      try {
        localStorage.setItem(scope + ":" + tipo, JSON.stringify(items));
        setError(false);
      } catch {
        setError(true);
      }
  }
  return { ...current, aggiorna, error };
}
