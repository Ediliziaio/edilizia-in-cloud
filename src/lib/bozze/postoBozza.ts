/**
 * Il posto della bozza sul dispositivo quando lo stesso modulo nuovo è aperto in più schede del browser (29/12/2026).
 *
 * «Nuova commessa» e il nuovo fotovoltaico salvavano in un posto solo: la seconda scheda si apriva coi dati della prima,
 * e l'ultima che salvava cancellava l'altra. Ora la prima scheda tiene il posto di sempre e le altre ne prendono uno
 * loro. Una bozza rimasta senza scheda si ritrova al modulo nuovo successivo.
 */
import { useEffect, useMemo } from "react";

const PAGINA = crypto.randomUUID();
const BATTITO_MS = 30_000;
/** I timer delle schede nascoste rallentano a uno al minuto; una scheda chiusa di colpo libera il posto dopo tre. */
const VIVA_MS = 180_000;
const chiPresidia = (chiave: string) => `bozza-aperta:${chiave}`;

function diUnAltraScheda(chiave: string, ora = Date.now()): boolean {
  try {
    const letto = JSON.parse(localStorage.getItem(chiPresidia(chiave)) ?? "null") as { pagina?: string; t?: number } | null;
    return !!letto && letto.pagina !== PAGINA && ora - (letto.t ?? 0) < VIVA_MS;
  } catch { return false; }
}

const presidia = (chiave: string) => {
  try { localStorage.setItem(chiPresidia(chiave), JSON.stringify({ pagina: PAGINA, t: Date.now() })); } catch { /* memoria piena o spenta */ }
};
const libera = (chiave: string) => {
  try { if (!diUnAltraScheda(chiave)) localStorage.removeItem(chiPresidia(chiave)); } catch { /* memoria spenta */ }
};

/** La chiave da usare: una bozza con dentro qualcosa che nessun'altra scheda ha aperta, altrimenti un posto libero. */
export function prendiPosto(base: string, haContenuto: (testo: string) => boolean): string {
  let scelta = base;
  try {
    const altre = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "").filter((k) => k.startsWith(`${base}-scheda-`)).sort();
    const libere = [base, ...altre].filter((k) => !diUnAltraScheda(k));
    const piena = libere.find((k) => {
      const testo = localStorage.getItem(k);
      try { return !!testo && haContenuto(testo); } catch { return false; }
    });
    scelta = piena ?? libere[0] ?? `${base}-scheda-${crypto.randomUUID()}`;
  } catch { /* memoria spenta: vale il posto di sempre */ }
  presidia(scelta);
  return scelta;
}

export function usePostoBozza(base: string | null, haContenuto: (testo: string) => boolean): string | null {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- il posto si sceglie una volta per azienda e modulo
  const chiave = useMemo(() => (base ? prendiPosto(base, haContenuto) : null), [base]);
  useEffect(() => {
    if (!chiave) return;
    const tieni = () => presidia(chiave), lascia = () => libera(chiave);
    tieni();
    const battito = window.setInterval(tieni, BATTITO_MS);
    window.addEventListener("pagehide", lascia);
    window.addEventListener("pageshow", tieni);
    return () => {
      window.clearInterval(battito);
      window.removeEventListener("pagehide", lascia);
      window.removeEventListener("pageshow", tieni);
      lascia();
    };
  }, [chiave]);
  return chiave;
}
