/**
 * Una bozza che sopravvive al tasto Indietro, al ricaricamento e a un blocco del browser (22/12/2026).
 * Resta in questa scheda del browser (`sessionStorage`): non è salvata nell'archivio finché non si preme Salva.
 */
import { useCallback, useEffect, useRef, useState } from "react";

interface Conservata<T> { quando: string; dati: T }
const leggi = <T,>(chiave: string): Conservata<T> | null => {
  try { const v = sessionStorage.getItem(chiave); return v ? JSON.parse(v) as Conservata<T> : null; } catch { return null; }
};

export function useBozzaRecuperabile<T>(chiave: string, bozza: T | null) {
  const [trovata, setTrovata] = useState(() => ({ chiave, valore: leggi<T>(chiave) }));
  if (trovata.chiave !== chiave) setTrovata({ chiave, valore: leggi<T>(chiave) });
  const ultima = useRef({ chiave, bozza });
  useEffect(() => { ultima.current = { chiave, bozza }; }, [chiave, bozza]);
  const scrivi = useCallback(() => {
    const u = ultima.current;
    if (u.bozza === null) return;
    try { sessionStorage.setItem(u.chiave, JSON.stringify({ quando: new Date().toISOString(), dati: u.bozza })); } catch { /* spazio finito: resta l'avviso all'uscita */ }
  }, []);
  useEffect(() => {
    if (bozza === null) return;
    const attesa = setTimeout(scrivi, 400);
    return () => clearTimeout(attesa);
  }, [chiave, bozza, scrivi]);
  // Uscendo prima dei 400 ms si scrive subito: l'ultima frase è quella che si perde più facilmente.
  useEffect(() => {
    window.addEventListener("pagehide", scrivi);
    return () => { window.removeEventListener("pagehide", scrivi); scrivi(); };
  }, [scrivi]);
  const dimentica = useCallback(() => {
    try { sessionStorage.removeItem(chiave); } catch { /* niente da togliere */ }
    setTrovata({ chiave, valore: null });
  }, [chiave]);
  return { trovata: trovata.chiave === chiave ? trovata.valore : null, dimentica };
}
