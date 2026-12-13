/**
 * Risultati degli strumenti di Silvio resi compatti per WhatsApp (07/12/2026).
 *
 * «Chi lavora domani?» → lista_lavori_pose_periodo rendeva 12.700 caratteri
 * (id, operai ripetuti): al modello ne arrivava solo una parte, e rispondeva
 * «i nomi degli operai non sono visibili, apri l'app». Qui si tengono i campi
 * che servono, con gli operai una volta sola. Funzione pura.
 */
type Riga = Record<string, unknown>;
const nomi = (v: unknown): string[] =>
  [...new Set((Array.isArray(v) ? v : []).map((x) => (x && typeof x === "object" ? String((x as Riga).nome ?? (x as Riga).name ?? "") : String(x ?? ""))).filter(Boolean))];

export function datiCompatti(strumento: string, dati: unknown): unknown {
  if (strumento !== "lista_lavori_pose_periodo" || !dati || typeof dati !== "object") return dati;
  const d = dati as Riga;
  if (!Array.isArray(d.eventi)) return dati;
  return {
    ...Object.fromEntries(Object.entries(d).filter(([k]) => k !== "eventi")),
    eventi: (d.eventi as Riga[]).map((e) => {
      const det = (e.details && typeof e.details === "object" ? e.details : {}) as Riga;
      return Object.fromEntries(Object.entries({
        giorno: e.event_date, tipo: e.event_type, codice: e.order_code, cliente: e.cliente, indirizzo: e.address,
        lavoro: e.description ?? e.title, stato: det.stato, avanzamento_pct: det.avanzamento_pct,
        operai: nomi(det.operai), subappaltatori: nomi(det.subappaltatori), fine_lavori: e.end_date, order_id: e.order_id,
      }).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)));
    }),
  };
}
