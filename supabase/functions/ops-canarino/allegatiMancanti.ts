/**
 * L'allarme «un documento è partito senza allegato» (ops-canarino, modo «allegati»).
 *
 * PERCHÉ ESISTE. L'email con cui le fatture vanno ai clienti è partita senza il PDF per
 * mesi, e l'abbiamo saputo dai clienti di un'impresa, non dal sistema. Dal 30/11/2026 il
 * codice è protetto da un test, ma un test guarda il repository: se domani una funzione
 * smette di allegare — una riscrittura frettolosa, un provider che rifiuta i file — il
 * test resta verde e il cliente riceve un'email vuota.
 *
 * Qui si guarda quello che è davvero uscito. `sendEmailUnified` scrive
 * `metadata.allegati` su ogni riga di `email_delivery_log`: il campo c'è solo quando un
 * allegato c'è, quindi la sua assenza su un invio che doveva portarne uno è il guasto.
 * Quali email devono allegare sta in `ops_email_allegato_atteso`, con le eccezioni e il
 * loro motivo scritto accanto.
 *
 * Stato, idempotenza e cadenza stanno nel database (`ops_allegati_allarme_controlla`):
 * due controlli in parallelo non mandano due email, e un controllo ogni ora non manda
 * un'email all'ora.
 *
 * Modi di prova, come per il credito AI e i backup:
 *  · `anteprima: true` — dice cosa partirebbe, senza scrivere né spedire;
 *  · `prova: true` — spedisce UNA email «[Prova]» con dati di esempio, senza toccare
 *    l'allarme.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { avvisaSuperAdmin } from "../_shared/avvisaSuperAdmin.ts";
import { notificaInterna } from "../_shared/notificaInterna.ts";
import {
  componiAvvisoAllegati,
  componiRipristinoAllegati,
  motivoErrore,
  type AvvisoAllegati,
  type EsitoControlloAllegati,
  type RigaAllegatiMancanti,
} from "../_shared/allegatiAllarmeTesti.ts";

export type { RigaAllegatiMancanti };

/** La finestra guardata: un giorno. Più corta perderebbe gli invii della sera. */
const ORE = 24;
/** Un promemoria ogni dodici ore finché non è risolto: più spesso è rumore. */
const ORE_PROMEMORIA = 12;

export interface EsitoAllegatiMancanti {
  azione: EsitoControlloAllegati["azione"];
  invii: number;
  avviso_inviato: boolean;
  oggetto: string | null;
  anteprima?: AvvisoAllegati;
  errori: string[];
}

async function spedisci(
  supabase: SupabaseClient,
  avviso: AvvisoAllegati,
  allarme: string | null,
  prefissoOggetto = "",
): Promise<boolean> {
  const base = Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com";
  const url = `${base}/admin/stato-piattaforma`;
  const emailOk = await notificaInterna(supabase, {
    oggetto: `${prefissoOggetto}${avviso.oggetto}`,
    sommario: avviso.sommario,
    dettagli: avviso.dettagli,
    url,
    urlLabel: "Apri lo stato della piattaforma",
  });
  // Campanella e push sono la seconda via: se l'email non parte restano l'unico
  // segnale, quindi si mandano comunque. Non per la prova.
  if (!prefissoOggetto) {
    try {
      await avvisaSuperAdmin(supabase, {
        tipo: "allegati_allarme",
        titolo: avviso.oggetto,
        testo: avviso.sommario,
        url,
        tag: "allegati-allarme",
        entityType: "allegati_allarme",
        entityId: allarme ?? undefined,
      });
    } catch (e) {
      console.warn("[allegati] campanella:", motivoErrore(e));
    }
  }
  return emailOk;
}

/** L'email di prova: dati di esempio, oggetto «[Prova]», nessun effetto sull'allarme. */
export async function provaAvvisoAllegati(
  supabase: SupabaseClient,
): Promise<{ inviata: boolean; oggetto: string }> {
  const righe: RigaAllegatiMancanti[] = [
    {
      template: "documento_send",
      descrizione: "Documento fiscale creato in Edilizia in Cloud",
      invii: 2,
      ultimo: new Date().toISOString(),
      esempio: "Fattura N° 1/242",
    },
  ];
  const avviso = componiAvvisoAllegati(righe, { avvisoNumero: 1 });
  const inviata = await spedisci(supabase, avviso, null, "[Prova] ");
  return { inviata, oggetto: `[Prova] ${avviso.oggetto}` };
}

export async function controllaAllegatiMancanti(
  supabase: SupabaseClient,
  opzioni: { anteprima?: boolean; ore?: number; orePromemoria?: number } = {},
): Promise<EsitoAllegatiMancanti> {
  const errori: string[] = [];
  const { data, error } = await supabase.rpc("ops_allegati_allarme_controlla", {
    p_ore: opzioni.ore ?? ORE,
    p_ore_promemoria: opzioni.orePromemoria ?? ORE_PROMEMORIA,
    p_anteprima: opzioni.anteprima === true,
  });
  if (error) throw new Error(`controllo allegati: ${error.message}`);
  const esito = (data ?? { azione: "niente" }) as EsitoControlloAllegati;

  const base: EsitoAllegatiMancanti = {
    azione: esito.azione,
    invii: Number(esito.invii ?? 0),
    avviso_inviato: false,
    oggetto: null,
    errori,
  };

  if (esito.azione === "niente" || esito.azione === "aspetta") return base;

  const avviso = esito.azione === "risolto"
    ? componiRipristinoAllegati(esito)
    : componiAvvisoAllegati(esito.dettagli ?? [], { avvisoNumero: esito.avviso_numero });
  base.oggetto = avviso.oggetto;

  if (opzioni.anteprima === true) {
    base.anteprima = avviso;
    return base;
  }

  try {
    base.avviso_inviato = await spedisci(supabase, avviso, esito.allarme ?? null);
    if (!base.avviso_inviato) errori.push("email non inviata");
  } catch (e) {
    errori.push(motivoErrore(e));
  }
  // L'allarme è preso in carico PRIMA di spedire, perché due controlli insieme non
  // mandino due email. Se la spedizione non riesce va rilasciato, altrimenti il guasto
  // resterebbe muto dodici ore proprio perché l'email non è partita.
  if (!base.avviso_inviato && esito.azione === "avvisa" && esito.allarme) {
    const { error: erroreRilascio } = await supabase
      .from("ops_allegati_allarme")
      .update({ ultima_notifica: null, notifiche_inviate: Math.max(0, (esito.avviso_numero ?? 1) - 1) })
      .eq("id", esito.allarme)
      .is("chiuso_il", null);
    if (erroreRilascio) errori.push(`allarme non rilasciato: ${erroreRilascio.message}`);
  }
  return base;
}
