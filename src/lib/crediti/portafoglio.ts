/** Il portafoglio crediti in parole: quanto dura, che cos'è ogni movimento, i giorni senza spesa. */

export interface RigaRegistro {
  id: string;
  service: string;
  direction: string;
  amount_eur: number | string;
  balance_after: number | string;
  description: string | null;
  created_at: string;
}
export type TipoMovimento = "deduction" | "topup" | "bonus" | "refund" | "iniziale";

export const FINESTRA_AUTONOMIA = 14;
const GIORNO = 86_400_000;

/**
 * Per quanti giorni basta il saldo ricaricato al ritmo delle ultime due settimane. `null` se non si è speso niente.
 * Chi ha cominciato da poco non ha 14 giorni di storia: si divide per quelli che ha, ma almeno per 3, altrimenti
 * una giornata piena sembrerebbe il ritmo di sempre.
 */
export function autonomiaCredito(saldo: number, uscite: { amount_eur: number | string; created_at: string }[], adesso: number): { giorni: number; alGiorno: number } | null {
  const recenti = uscite.filter((u) => new Date(u.created_at).getTime() >= adesso - FINESTRA_AUTONOMIA * GIORNO);
  const speso = recenti.reduce((s, u) => s + Math.abs(Number(u.amount_eur) || 0), 0);
  if (speso <= 0) return null;
  const prima = Math.min(...recenti.map((u) => new Date(u.created_at).getTime()));
  const giorni = Math.min(FINESTRA_AUTONOMIA, Math.max(3, Math.ceil((adesso - prima) / GIORNO)));
  const alGiorno = speso / giorni;
  return { alGiorno, giorni: Math.max(0, saldo) / alGiorno };
}

export function tipoMovimento(r: Pick<RigaRegistro, "direction" | "service" | "description">): TipoMovimento {
  if (r.direction === "out") return "deduction";
  if (/^rimborso/i.test(r.description ?? "")) return "refund";
  if (r.service.startsWith("omaggio") || /omaggio|bonus/i.test(r.description ?? "")) return "bonus";
  if (r.service === "migrazione") return "iniziale";
  return "topup";
}

/** Il registro lo scrivono le funzioni del server, con le loro sigle: qui diventa una frase. `t` traduce. */
export function descrizioneMovimento(descrizione: string | null, t: (s: string, v?: Record<string, string>) => string, nomeCompito: (chiave: string) => string): string {
  const d = (descrizione ?? "").trim();
  if (!d) return "—";
  const rimborsoAi = d.match(/^Rimborso AI — (\S+)$/);
  if (rimborsoAi) return t("Rimborso: {cosa}", { cosa: nomeCompito(rimborsoAi[1]) });
  const ai = d.match(/^AI — (\S+)$/);
  if (ai) return nomeCompito(ai[1]);
  if (/^Rimborso invio email fallito/.test(d)) return t("Rimborso di un'email non partita");
  if (/^transactional:/.test(d)) return t("Email di servizio oltre la quota del piano");
  const wa = d.match(/^Messaggio WhatsApp \([^)]*\) verso (.+)$/);
  if (wa) return t("Messaggio WhatsApp a {numero}", { numero: wa[1] });
  return d;
}

/** Il server manda solo i giorni con una spesa: senza gli altri il grafico unirebbe due giorni lontani. */
export function giorniCompleti(giorni: { giorno: string; spent_eur: number }[], da: Date, a: Date): { giorno: string; spent_eur: number }[] {
  const spesa = new Map(giorni.map((g) => [g.giorno.slice(0, 10), g.spent_eur]));
  const fine = a.toISOString().slice(0, 10);
  const tutti: { giorno: string; spent_eur: number }[] = [];
  for (let g = new Date(`${da.toISOString().slice(0, 10)}T00:00:00Z`); g.toISOString().slice(0, 10) <= fine; g = new Date(g.getTime() + GIORNO)) {
    const giorno = g.toISOString().slice(0, 10);
    tutti.push({ giorno, spent_eur: spesa.get(giorno) ?? 0 });
  }
  return tutti;
}
