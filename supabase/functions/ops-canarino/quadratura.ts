/**
 * L'allarme «lo scadenzario non torna con la banca» (ops-canarino, modo
 * «quadratura»).
 *
 * PERCHÉ ESISTE. Il 31/08/2026 la banca ha ritirato 49.287,74 € di Ri.Ba. e
 * nello scadenzario di Impresa Vulcano ne risultavano 24.616. Il titolare l'ha
 * scoperto da solo a fine novembre, guardando l'estratto conto: tre mesi, e
 * nessuno l'ha avvisato. Il confronto con la banca ora esiste, ma è una
 * pagina: bisogna andarla a guardare.
 *
 * Qui prende il trattamento del credito AI finito e del backup che manca:
 * email dedicata col MOTIVO e la CIFRA nell'oggetto, campanella, push, e una
 * riga per azienda nel rapporto del mattino (`stato.ts`).
 *
 * QUANTO POCO BASTA. Il credito finito ferma tutta l'AI e si rincorre ogni
 * mezz'ora; uno scarto contabile non peggiora da solo. Quindi:
 *  · un promemoria al giorno (`platform_settings.quadratura_promemoria_ore`);
 *  · un avviso SUBITO quando una distinta NUOVA non quadra (l'impronta cambia);
 *  · niente sotto soglia: oltre l'1% E oltre 500 € sullo stesso addebito, e le
 *    due soglie sono tarabili per azienda (`quadratura_soglie`). Una spia che
 *    suona sempre non la guarda nessuno — su questo progetto è già successo.
 *
 * Dal lotto dei RID (`20290707810000`) il confronto copre due strumenti: le
 * distinte Ri.Ba. e gli addebiti SDD. Sono problemi diversi e l'avviso lo dice
 * riga per riga; nell'email vanno le quattro righe più grosse per azienda,
 * perché su Vulcano dodici righe RID da duemila euro nasconderebbero lo scarto
 * Ri.Ba. da diciannovemila.
 *
 * Lo stato, l'idempotenza e la cadenza stanno nel database
 * (`ops_quadratura_allarme_controlla`): due controlli in parallelo non mandano
 * due email.
 *
 * Modi di prova, come per il credito AI e il backup:
 *  · `anteprima: true` — dice cosa partirebbe senza scrivere né spedire;
 *  · `prova: true` — spedisce UNA email «[Prova]» con dati di esempio, senza
 *    toccare l'allarme.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { avvisaSuperAdmin } from "../_shared/avvisaSuperAdmin.ts";
import { notificaInterna } from "../_shared/notificaInterna.ts";
import {
  type Avviso,
  type AziendaCheNonQuadra,
  componiAvvisoQuadratura,
  componiRipristinoQuadratura,
  type EsitoControlloQuadratura,
  type EsitoQuadratura,
  motivoErrore,
} from "../_shared/quadraturaAllarmeTesti.ts";
export type { AziendaCheNonQuadra, EsitoQuadratura };

async function spedisci(
  supabase: SupabaseClient,
  avviso: Avviso,
  allarme: string | null,
  prefissoOggetto = "",
): Promise<boolean> {
  const base = Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com";
  // Lo scadenzario è il posto dove si vede e si chiude: il riquadro della
  // quadratura sta in cima all'elenco, con il confronto con la banca dentro.
  const url = `${base}/azienda/scadenzario`;
  const emailOk = await notificaInterna(supabase, {
    oggetto: `${prefissoOggetto}${avviso.oggetto}`,
    sommario: avviso.sommario,
    dettagli: avviso.dettagli,
    url,
    urlLabel: "Apri lo scadenzario",
  });
  // La campanella e il push sono la seconda via: se l'email non parte restano
  // l'unico segnale, quindi si mandano comunque. Non per la prova.
  if (!prefissoOggetto) {
    try {
      await avvisaSuperAdmin(supabase, {
        tipo: "quadratura_allarme",
        titolo: avviso.oggetto,
        testo: avviso.sommario,
        url,
        tag: "quadratura-allarme",
        entityType: "quadratura_allarme",
        entityId: allarme ?? undefined,
      });
    } catch (e) {
      console.warn("[quadratura] campanella:", motivoErrore(e));
    }
  }
  return emailOk;
}

/** L'email di prova: dati di esempio, oggetto «[Prova]», nessun effetto sull'allarme. */
export async function provaAvvisoQuadratura(
  supabase: SupabaseClient,
): Promise<{ inviata: boolean; oggetto: string }> {
  const elenco: AziendaCheNonQuadra[] = [{
    company_id: "00000000-0000-0000-0000-000000000000",
    azienda: "Impresa di prova S.r.l.",
    distinte: 3,
    distinte_riba: 2,
    distinte_rid: 1,
    scarto_massimo: 19087.4,
    banca: 144709.23,
    nostre: 126949.97,
    dalla: "2026-08-31",
    elenco: [
      { data: "2026-08-31", strumento: "riba", banca: 49287.74, nostre: 30200.34, riba: 15, scarto: -19087.4, scarto_pct: -38.7 },
      { data: "2026-11-02", strumento: "riba", banca: 94198.27, nostre: 86655.71, riba: 55, scarto: -7542.56, scarto_pct: -8 },
      { data: "2026-11-02", strumento: "rid", banca: 1223.22, nostre: 10093.92, riba: 9, scarto: 8870.7, scarto_pct: 725.2 },
    ],
    soglia_pct: 1,
    soglia_euro: 500,
    impronta: "prova",
    altro: {
      fatture_non_registrate: { quante: 40, importo: 123340.62 },
      rate_senza_data: { quante: 98, importo: 147424.82 },
    },
  }];
  const avviso = componiAvvisoQuadratura(elenco, { motivo: "primo" });
  const inviata = await spedisci(supabase, avviso, null, "[Prova] ");
  return { inviata, oggetto: `[Prova] ${avviso.oggetto}` };
}

export async function controllaQuadratura(
  supabase: SupabaseClient,
  opzioni: { anteprima?: boolean; orePromemoria?: number } = {},
): Promise<EsitoQuadratura> {
  const errori: string[] = [];
  const { data, error } = await supabase.rpc("ops_quadratura_allarme_controlla", {
    // Null: la cadenza la decide l'impostazione di piattaforma, non il codice.
    p_ore_promemoria: opzioni.orePromemoria ?? null,
    p_anteprima: opzioni.anteprima === true,
  });
  if (error) throw new Error(`controllo quadratura: ${error.message}`);
  const esito = (data ?? { azione: "niente" }) as EsitoControlloQuadratura;

  const base: EsitoQuadratura = {
    azione: esito.azione,
    motivo: esito.motivo ?? null,
    aziende: Number(esito.aziende ?? esito.aziende_prima?.length ?? 0),
    distinte: Number(esito.distinte ?? 0),
    scarto_massimo: esito.scarto_massimo ?? null,
    avviso_inviato: false,
    oggetto: null,
    errori,
  };

  if (esito.azione === "niente" || esito.azione === "aspetta") return base;

  const avviso = esito.azione === "risolto"
    ? componiRipristinoQuadratura(esito)
    : componiAvvisoQuadratura(esito.elenco ?? [], {
      motivo: esito.motivo,
      avvisoNumero: esito.avviso_numero,
    });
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
  // L'avviso viene preso in carico PRIMA di spedirlo, perché due controlli
  // insieme non devono mandare due email. Se però la spedizione non riesce,
  // l'allarme va rilasciato: altrimenti lo scarto resterebbe muto per un giorno
  // proprio perché l'email non è partita. Con `ultima_notifica` a null e
  // l'impronta svuotata, il giro dopo riprova subito. (Non per il «risolto»:
  // l'allarme è già chiuso.)
  if (!base.avviso_inviato && esito.azione === "avvisa" && esito.allarme) {
    const { error: erroreRilascio } = await supabase
      .from("ops_quadratura_allarme")
      .update({ ultima_notifica: null, impronta: "", notifiche_inviate: Math.max(0, (esito.avviso_numero ?? 1) - 1) })
      .eq("id", esito.allarme)
      .is("chiuso_il", null);
    if (erroreRilascio) errori.push(`allarme non rilasciato: ${erroreRilascio.message}`);
  }
  return base;
}
