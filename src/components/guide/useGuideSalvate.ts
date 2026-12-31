import { useState, useSyncExternalStore } from "react";
import { useAuth } from "@/contexts/AuthContext";

const evento = "eic-guide-salvate";
function ascolta(aggiorna: () => void) {
  window.addEventListener(evento, aggiorna);
  window.addEventListener("storage", aggiorna);
  return () => {
    window.removeEventListener(evento, aggiorna);
    window.removeEventListener("storage", aggiorna);
  };
}

// Memorizza solo ID. La pagina ricava i titoli esclusivamente dal catalogo autorizzato.
export function useGuideSalvate() {
  const { user, effectiveCompany } = useAuth();
  const chiave = user?.id ? `eic-preferiti:${user.id}:${effectiveCompany?.id ?? ""}` : "";
  const [errore, segnala] = useState(false);
  function leggi() {
    try { return chiave ? localStorage.getItem(chiave) : null; } catch { return null; }
  }
  const valore = useSyncExternalStore(ascolta, leggi, (): string | null => null);
  function decodifica(raw: string | null): string[] {
    try {
      const ids: unknown = JSON.parse(raw ?? "[]");
      if (Array.isArray(ids)) return ids.filter(id => typeof id === "string");
    } catch { /* Il valore non è recuperabile. */ }
    return [];
  }
  function cambia(id: string) {
    if (!chiave) return;
    const ids = decodifica(leggi());
    const nuove = ids.includes(id) ? ids.filter(v => v !== id) : [id, ...ids];
    try {
      localStorage.setItem(chiave, JSON.stringify(nuove));
      window.dispatchEvent(new Event(evento));
      segnala(false);
    } catch { segnala(true); }
  }
  return { salvate: decodifica(valore), cambia, errore, disponibile: !!chiave };
}
