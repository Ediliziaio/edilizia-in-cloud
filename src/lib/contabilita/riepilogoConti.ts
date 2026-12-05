import type { ContoContabile, Scrittura } from "./libroGiornale";
import { saldiPerConto } from "./bilancioCee";

const centesimi = (n: number) => Math.round(Number(n) * 100);

/** Il ruolo della liquidità resta valido anche con codici aziendali personalizzati. */
export function contoLiquido(c: ContoContabile): boolean {
  return c.natura === "attivo" && (
    c.voce_cee === "C.IV.1" || c.voce_cee === "C.IV.3" ||
    ["06.01", "06.02"].includes(c.codice_standard || c.codice)
  );
}

/** Competenza e cassa sono due misure distinte, ricavate dalle medesime scritture complete. */
export function riepilogoConti(scritture: readonly Scrittura[], conti: readonly ContoContabile[]) {
  const noti = new Set(conti.map(c => c.id));
  const incompleto = scritture.some(s => (s.contabilita_righe ?? []).length < 2 ||
    (s.contabilita_righe ?? []).some(r => !noti.has(r.conto_id) || r.dare == null || r.avere == null || !Number.isFinite(Number(r.dare)) || !Number.isFinite(Number(r.avere))) ||
    (s.contabilita_righe ?? []).reduce((n, r) => n + centesimi(r.dare) - centesimi(r.avere), 0) !== 0);
  const saldi = saldiPerConto(scritture, conti);
  const costi = saldi.filter(s => s.conto.natura === "costo");
  const ricavi = saldi.filter(s => s.conto.natura === "ricavo");
  const liquidita = saldi.filter(s => contoLiquido(s.conto));
  const liquidi = new Set(conti.filter(contoLiquido).map(c => c.id));
  const chiusure = new Set(scritture.filter(s => ["apertura", "chiusura"].includes(s.origine)).map(s => s.id));
  let entrate = 0;
  let uscite = 0;
  for (const s of scritture) {
    if (chiusure.has(s.id) || (s.storno_di && chiusure.has(s.storno_di))) continue;
    const movimento = (s.contabilita_righe ?? []).reduce((n, r) => n + (liquidi.has(r.conto_id) ? centesimi(r.dare) - centesimi(r.avere) : 0), 0);
    // Giroconti interni fra cassa e banche non generano nuovi incassi/pagamenti.
    // Lo storno riduce la categoria dell'operazione originale, non la gonfia nell'altra direzione.
    const direzione = s.storno_di ? -movimento : movimento;
    if (direzione > 0) entrate += movimento;
    if (direzione < 0) uscite -= movimento;
  }
  return {
    costi, ricavi, liquidita, incompleto,
    totaleCosti: costi.reduce((n, s) => n + centesimi(s.saldo), 0) / 100,
    totaleRicavi: ricavi.reduce((n, s) => n - centesimi(s.saldo), 0) / 100,
    entrate: entrate / 100, uscite: uscite / 100,
  };
}
