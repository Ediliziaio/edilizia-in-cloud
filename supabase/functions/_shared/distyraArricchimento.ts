/**
 * L'arricchimento dei movimenti (nome del commerciante, categoria), separato dallo scarico.
 *
 * Distyra conta ogni riga che arricchisce, anche se l'aveva già arricchita. Quindi lo scarico va
 * sempre con enrich=false e qui passano soltanto i movimenti che non hanno mai avuto un esito.
 * Chi scegliere, quante volte e quanto si è consumato lo decide il database
 * (`distyra_arricchimento_prepara`): qui si chiama Distyra e si riporta l'esito.
 */
import { DistyraError } from "./distyra.ts";

/** Transazioni gratuite al mese. Oltre ci si ferma: `/v1/enrich` passerebbe al saldo prepagato. */
export const QUOTA_MENSILE = 10_000;
/** A quale consumo si avvisa il titolare. */
export const SOGLIA_AVVISO = 0.7;
/** Come il primo scarico di Distyra: i movimenti più vecchi restano senza arricchimento. */
const GIORNI_ARRICCHIBILI = 90;
/** Un lotto oltre i 30 secondi viene rifiutato ma conta lo stesso: meglio lotti piccoli. */
const VOCI_PER_LOTTO = 50;
const LOTTI_PER_GIRO = 4;

// deno-lint-ignore no-explicit-any
type Admin = any;
type Lotto = { id: string | null; richiesta?: unknown; quanti?: number; usati: number };

/** `null`: esito ignoto, il lotto resta aperto e si rimanda con la stessa chiave. */
export function statoDopoErrore(e: unknown): "fallito" | "rifiutato" | null {
  if (!(e instanceof DistyraError)) return null;
  if (["idempotency_key_in_flight", "idempotency_unavailable", "upstream_timeout"].includes(e.code) || e.status === 504) return null;
  if (e.status >= 500 || e.code === "idempotent_replay_unavailable") return "fallito";
  return "rifiutato";
}

export async function arricchisciMaiArricchiti(p: {
  admin: Admin;
  chiama: (path: string, init: RequestInit) => Promise<Record<string, unknown>>;
  companyId: string; connectionId: string; logId: string | null;
  /** Dopo questo istante non parte un altro lotto: chi guarda lo schermo non aspetta oltre. */
  entro: number;
}): Promise<{ arricchiti: number; usati: number }> {
  const dal = new Date(Date.now() - GIORNI_ARRICCHIBILI * 86400000).toISOString().slice(0, 10);
  let arricchiti = 0, usati = 0;
  for (let i = 0; i < LOTTI_PER_GIRO && Date.now() < p.entro; i++) {
    const { data, error } = await p.admin.rpc("distyra_arricchimento_prepara", {
      p_company: p.companyId, p_connection: p.connectionId, p_log: p.logId, p_dal: dal,
      p_quota: QUOTA_MENSILE, p_massimo: VOCI_PER_LOTTO,
    });
    if (error || !data) throw new Error("Lotto di arricchimento non preparato.");
    const lotto = data as Lotto;
    usati = lotto.usati;
    if (!lotto.id) break;
    const chiudi = async (stato: string, risultati: unknown, errore: string | null) => {
      const esito = await p.admin.rpc("distyra_arricchimento_chiudi", {
        p_company: p.companyId, p_id: lotto.id, p_stato: stato, p_risultati: risultati, p_errore: errore,
      });
      if (esito.error) throw new Error("Esito dell'arricchimento non salvato.");
      return Number(esito.data ?? 0);
    };
    let risposta: Record<string, unknown>;
    try {
      risposta = await p.chiama("/v1/enrich/batch", {
        method: "POST", headers: { "Idempotency-Key": lotto.id }, body: JSON.stringify(lotto.richiesta),
        signal: AbortSignal.timeout(40_000),
      });
    } catch (e) {
      const stato = statoDopoErrore(e);
      if (stato) await chiudi(stato, null, e instanceof DistyraError ? e.code : null);
      if (stato === "rifiutato") usati -= lotto.quanti ?? 0;
      console.error("[bank-distyra] arricchimento non riuscito", { codice: e instanceof DistyraError ? e.code : "senza_risposta", stato: stato ?? "da_riprendere" });
      break;
    }
    if (!Array.isArray(risposta.results) || risposta.results.length !== lotto.quanti) {
      await chiudi("fallito", null, "esiti_non_corrispondenti");
      break;
    }
    arricchiti += await chiudi("riuscito", risposta.results, null);
  }
  return { arricchiti, usati };
}

/** Un avviso al 70% e uno a quota finita, una volta al mese ciascuno (`dedupeKey`). */
export async function avvisaQuotaDistyra(
  usati: number,
  notifica: (o: { oggetto: string; sommario: string; dettagli: [string, string][]; dedupeKey: string }) => Promise<unknown>,
): Promise<void> {
  const finita = usati >= QUOTA_MENSILE;
  if (!finita && usati < QUOTA_MENSILE * SOGLIA_AVVISO) return;
  const mese = new Date().toISOString().slice(0, 7);
  const n = (v: number) => String(v).replace(/\B(?=(\d{3})+$)/g, ".");
  const percento = Math.floor(usati / QUOTA_MENSILE * 100);
  await notifica({
    oggetto: finita ? "Distyra: arricchimenti gratuiti del mese finiti" : `Distyra: usato il ${percento}% degli arricchimenti gratuiti del mese`,
    sommario: finita
      ? "I movimenti bancari continuano ad arrivare. L'arricchimento è fermo fino al mese prossimo, così non si tocca il saldo."
      : "Al 100% l'arricchimento si ferma da solo fino al mese prossimo. I movimenti bancari continuano ad arrivare.",
    dettagli: [["Mese", mese], ["Arricchimenti usati", `${n(usati)} su ${n(QUOTA_MENSILE)}`]],
    dedupeKey: `distyra-quota-${mese}-${finita ? "100" : "70"}`,
  });
}
