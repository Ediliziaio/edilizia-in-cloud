/**
 * La scrittura di una timbratura, una sola per la scheda «Timbra» e per il rapportino che chiude la giornata.
 * Si salva sul telefono prima di spedirla: senza campo resta nella coda con la sua ora e parte al ritorno della rete.
 * L'id nasce qui: se la risposta si perde dopo un inserimento riuscito, il secondo invio non fa un doppione.
 * Il database accetta timbrature dell'app fino a 48 ore prima (policy ct_insert).
 */
import { supabase } from "@/integrations/supabase/client";
import { finisceInvioDiretto, segnaInvioDiretto } from "./invioDiretto";
import { syncQueue } from "./sync-queue";

export type TipoTimbratura = "entrata" | "uscita" | "pausa_inizio" | "pausa_fine";

export interface DatiTimbratura {
  companyId: string;
  userId: string;
  tipo: TipoTimbratura;
  orderId: string | null;
  sedeId?: string | null;
  quando: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  note?: string | null;
}

export function rigaTimbratura(d: DatiTimbratura) {
  return {
    id: crypto.randomUUID(),
    company_id: d.companyId,
    user_id: d.userId,
    order_id: d.orderId,
    sede_id: d.sedeId ?? null,
    in_sede: !!d.sedeId,
    tipo: d.tipo,
    timestamp_evento: d.quando,
    gps_lat: d.lat ?? null,
    gps_lng: d.lng ?? null,
    gps_accuracy: d.accuracy ?? null,
    note: d.note ?? null,
    fonte: "app",
  };
}

/**
 * La rete che manca, compresa quella che c'è ma non risponde: dopo 25 secondi il client chiude la richiesta
 * («Supabase request timeout after 25000ms»). Un errore col codice viene dal server: è un rifiuto, non la rete.
 */
export function erroreDiRete(e: unknown): boolean {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  return !code && /failed to fetch|load failed|network|connessione|timeout|timed out|tempo scaduto/i.test(message ?? "");
}

export const senzaRete = () => typeof navigator !== "undefined" && navigator.onLine === false;

export interface EsitoScrittura { inCoda: boolean }

type Riga = ReturnType<typeof rigaTimbratura>;

/** Più del tempo massimo di una richiesta (25 secondi): finché è in volo la coda non la rispedisce. */
const RISERVA_MS = 30_000;
/** Quanto aspetta la persona: poi la timbratura resta sul telefono e parte da sola. */
export const ATTESA_MASSIMA_MS = 8_000;
const ATTESA_TELEFONO_MS = 2_000;

const dopo = <T,>(ms: number, valore: T) => new Promise<T>(ok => { setTimeout(() => ok(valore), ms); });
const voci = (righe: Riga[], nonPrima?: number) =>
  righe.map(payload => ({ type: "timbratura" as const, payload, ...(nonPrima ? { nonPrima } : {}) }));

/** Le timbrature di questa persona ancora da spedire: la prossima si mette dietro, mai davanti. */
async function inAttesa(userId: string): Promise<{ nonPrima?: number } | null> {
  const voci = (await syncQueue.getAll("timbratura"))
    .filter(v => v.status !== "done" && v.status !== "failed" && (v.payload as Riga).user_id === userId);
  return voci.length ? { nonPrima: Math.max(0, ...voci.map(v => v.nonPrima ?? 0)) || undefined } : null;
}

/**
 * Prima sul telefono, poi al server: se l'app si chiude mentre la richiesta è in volo, la timbratura non si perde.
 * L'id è lo stesso nelle due strade, quindi un doppio arrivo non fa un doppione.
 */
async function salvaEInvia(
  righe: Riga[],
  invia: () => PromiseLike<{ error: unknown }>,
): Promise<EsitoScrittura> {
  if (senzaRete()) {
    await syncQueue.enqueueBatch(voci(righe));
    return { inCoda: true };
  }
  // Un'entrata ancora sul telefono e un cambio di posto già al server: risponderebbe «non risulti in servizio».
  const prima = await Promise.race([inAttesa(righe[0].user_id).catch((): null => null), dopo<null>(ATTESA_TELEFONO_MS, null)]);
  if (prima) {
    await syncQueue.enqueueBatch(voci(righe, prima.nonPrima));
    return { inCoda: true };
  }
  const idRighe = righe.map(r => r.id);
  segnaInvioDiretto(idRighe);
  // Memoria del telefono assente o bloccata: si spedisce lo stesso, come sempre.
  const ids = await Promise.race([
    syncQueue.enqueueBatch(voci(righe, Date.now() + RISERVA_MS)).catch((): null => null),
    dopo<null>(ATTESA_TELEFONO_MS, null),
  ]);
  let nonAspettaPiu = false;

  const invio = (async (): Promise<EsitoScrittura> => {
    try {
      let error: unknown;
      try { ({ error } = await invia()); } catch (e) { error = e; }
      if (!error) {
        // Se non si riesce a toglierla, la coda la rispedisce e trova la riga già scritta.
        if (ids) await syncQueue.remove(ids).catch(() => {});
        return { inCoda: false };
      }
      if (erroreDiRete(error)) {
        finisceInvioDiretto(idRighe); // prima di avvisare le schermate: da qui conta come «in coda»
        if (ids) await syncQueue.libera(ids).catch(() => {});
        else await syncQueue.enqueueBatch(voci(righe));
        return { inCoda: true };
      }
      // Un rifiuto arrivato dopo che la persona ha letto «la mando appena torna» deve restare visibile negli invii.
      if (ids) await (nonAspettaPiu ? syncQueue.libera(ids) : syncQueue.remove(ids)).catch(() => {});
      throw error;
    } finally {
      finisceInvioDiretto(idRighe);
    }
  })();
  if (!ids) return invio;

  const esito = await Promise.race([invio, dopo<null>(ATTESA_MASSIMA_MS, null)]);
  if (esito) return esito;
  nonAspettaPiu = true;
  void invio.catch(() => {});
  finisceInvioDiretto(idRighe);
  syncQueue.avvisa();
  return { inCoda: true };
}

export async function scriviTimbratura(d: DatiTimbratura): Promise<EsitoScrittura> {
  const riga = rigaTimbratura(d);
  return salvaEInvia([riga], () => supabase.from("campo_timbrature").insert(riga));
}

/**
 * Cambio di posto. Con la rete lo fa campo_timbra_cambio_luogo in un colpo solo;
 * senza, si mettono in coda le stesse due righe che scriverebbe lei: uscita dal posto di prima, entrata nel nuovo.
 */
export async function cambiaLuogoTimbratura(d: {
  companyId: string;
  userId: string;
  da: { orderId: string | null; sedeId: string | null };
  a: { orderId: string | null; sedeId: string | null };
  quando: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  note?: string | null;
}): Promise<EsitoScrittura> {
  const uscita = rigaTimbratura({
    companyId: d.companyId, userId: d.userId, tipo: "uscita", orderId: d.da.orderId, sedeId: d.da.sedeId,
    quando: new Date(Date.parse(d.quando) - 1000).toISOString(), note: "Cambio luogo",
  });
  const entrata = rigaTimbratura({
    companyId: d.companyId, userId: d.userId, tipo: "entrata", orderId: d.a.orderId, sedeId: d.a.sedeId,
    quando: d.quando, lat: d.lat, lng: d.lng, accuracy: d.accuracy, note: d.note,
  });
  return salvaEInvia([uscita, entrata], () => supabase.rpc("campo_timbra_cambio_luogo", {
    p_order_id: d.a.orderId,
    p_sede_id: d.a.sedeId,
    p_quando: d.quando,
    p_lat: d.lat ?? null,
    p_lng: d.lng ?? null,
    p_accuracy: d.accuracy ?? null,
    p_note: d.note ?? null,
    p_id_uscita: uscita.id,
    p_id_entrata: entrata.id,
  }));
}
