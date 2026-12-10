// Guardia di invio a SDI — logica condivisa tra la Edge Function `invia-sdi`
// e i test (vitest). NESSUN import remoto (esm.sh/Deno std) o global Deno qui:
// il modulo deve essere importabile sia da Deno sia da vite/esbuild.
//
// Risolve due bug fiscali P1:
//   #1 Doppio invio: `claimDocumentoPerInvio` fa un claim ATOMICO server-side
//      (stato → 'in_invio') prima della POST al provider. Due chiamate
//      concorrenti: solo una ottiene il claim, l'altra abortisce.
//   #2 Fattura scartata non reinviabile: `valutaPreInvio` accetta anche
//      'rifiutata'/'scartata' per il reinvio, ma blocca le fatture già prese
//      in carico/consegnate/accettate dallo SDI (anti-doppione).

/** Stato transitorio durante la trasmissione (impostato dal claim atomico). */
export const STATO_IN_INVIO = "in_invio";

/** Stati da cui è lecito (ri)avviare una trasmissione a SDI. */
export const STATI_INVIABILI = ["emessa", "rifiutata", "scartata"] as const;

/**
 * Stati di PAGAMENTO che finiscono nella stessa colonna `stato` del ciclo SDI.
 * Incassare una fattura la porta a 'pagata'/'parzialmente_pagata' e fino al
 * 20/09/2026 questo bastava a impedirne per sempre l'invio allo SDI: chi
 * emetteva e incassava in giornata (contanti, POS) non poteva più trasmetterla.
 * Incassare non è trasmettere: si accettano anche questi stati, ma solo finché
 * allo SDI la fattura non è mai partita (sdi_stato e id trasmissione vuoti).
 */
export const STATI_PAGAMENTO = ["pagata", "parzialmente_pagata"];

/**
 * sdi_stato che indicano una fattura già accettata/consegnata/in carico allo
 * SDI: non va MAI ritrasmessa (genererebbe un doppione fiscale). Per correggere
 * una di queste si emette una nota di credito, non si reinvia.
 *   AT = attesa esito · RC = ricevuta consegna · MC = mancata consegna (la
 *   fattura è emessa, lo SDI la mette nel cassetto fiscale del cliente) ·
 *   DT = decorrenza termini · EC01/EC02 = esito dell'ente, accettata o
 *   rifiutata: in entrambi i casi la fattura è stata consegnata.
 * Fino al 24/09/2026 qui c'erano solo «EC» e niente MC: il confronto è esatto,
 * quindi EC01, EC02 e MC passavano e una fattura rifiutata dall'ente risultava
 * reinviabile.
 */
const SDI_STATO_GIA_TRASMESSA = ["AT", "RC", "MC", "DT", "EC", "EC01", "EC02"];

export interface DocPreInvio {
  stato: string | null;
  sdi_stato?: string | null;
  sdi_id_trasmissione?: string | null;
}

export type PreInvioEsito =
  | { ok: true }
  | { ok: false; status: number; error: string; code: string };

/**
 * Decisione PURA: questo documento può essere inviato/reinviato a SDI?
 * Non tocca il DB — serve per dare messaggi chiari prima del claim atomico.
 */
export function valutaPreInvio(doc: DocPreInvio): PreInvioEsito {
  const stato = doc.stato ?? "";

  if (stato === STATO_IN_INVIO) {
    return {
      ok: false,
      status: 409,
      code: "invio_in_corso",
      error: "Invio a SDI già in corso per questo documento. Attendere il completamento.",
    };
  }

  const sdiStato = (doc.sdi_stato ?? "").toUpperCase();
  if (SDI_STATO_GIA_TRASMESSA.includes(sdiStato)) {
    return {
      ok: false,
      status: 422,
      code: "gia_trasmessa",
      error:
        `Documento già trasmesso allo SDI (stato SDI: ${sdiStato}). ` +
        "Reinvio non consentito per evitare un doppio invio fiscale: per correggere emettere una nota di credito.",
    };
  }

  const maiTrasmessa = !sdiStato && !doc.sdi_id_trasmissione;
  // Scartata (NS): per l'Agenzia non è mai stata emessa, si corregge e si
  // rimanda anche se nel frattempo è stata incassata.
  const scartata = sdiStato === "NS";
  const inviabile =
    STATI_INVIABILI.includes(stato as (typeof STATI_INVIABILI)[number]) ||
    ((maiTrasmessa || scartata) && STATI_PAGAMENTO.includes(stato));

  if (!inviabile) {
    const error =
      stato === "bozza"
        ? "Il documento è in stato 'bozza'. Azione: aprire il documento e cliccare 'Emetti' prima di inviare all'SDI."
        : `Il documento deve essere in stato 'emessa' (o 'rifiutata' per un reinvio dopo scarto) ` +
          `per essere inviato a SDI (stato attuale: '${stato || "?"}').`;
    return { ok: false, status: 422, code: "stato_non_valido", error };
  }

  return { ok: true };
}

// ─── Lo stato dopo l'invio e dopo un esito ───────────────────────────────────
//
// La colonna `stato` porta insieme il giro dello SDI e l'incasso. Fino al
// 24/09/2026 un invio riuscito la metteva sempre a 'inviata_sdi' e ogni esito
// la riscriveva: una fattura incassata in giornata e poi trasmessa tornava
// «da incassare», e bastava registrare di nuovo l'incasso per contarlo due
// volte. L'esito dello SDI resta in sdi_stato; lo stato dell'incasso non si
// tocca.

/** Stati che un esito SDI non deve toccare: incasso, storno, annullamento. */
const STATI_NON_DA_ESITO = [...STATI_PAGAMENTO, "stornata", "annullata", STATO_IN_INVIO];

/**
 * Lo stato del documento dopo un esito dello SDI. null = non cambiarlo: la
 * notifica si registra comunque in sdi_stato.
 */
export function statoDopoEsito(
  statoAttuale: string | null | undefined,
  statoDaEsito: string | null | undefined,
): string | null {
  if (!statoDaEsito) return null;
  const s = statoAttuale ?? "";
  if (STATI_NON_DA_ESITO.includes(s)) return null;
  return statoDaEsito === s ? null : statoDaEsito;
}

/** Lo stato dopo un invio riuscito: se era già incassata resta incassata. */
export function statoDopoInvio(statoPrima: string | null | undefined): string {
  return statoPrima && STATI_PAGAMENTO.includes(statoPrima) ? statoPrima : "inviata_sdi";
}

// ─── Claim atomico (idempotenza, bug #1) ─────────────────────────────────────

export interface ClaimResult {
  claimed: boolean;
  previousStato: string | null;
  currentStato: string | null;
}

/** Il claim cambia solo metadati tecnici: il contenuto validato deve restare identico. */
export function contenutoInvariatoDopoClaim(prima: Record<string, unknown>, dopo: Record<string, unknown>): boolean {
  if (dopo.stato !== STATO_IN_INVIO) return false;
  const tecnici = new Set(["stato", "updated_at", "version"]);
  const canonico = (v: unknown): unknown => Array.isArray(v) ? v.map(canonico)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonico((v as Record<string, unknown>)[k])])) : v;
  const contenuto = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([k]) => !tecnici.has(k)));
  return JSON.stringify(canonico(contenuto(prima))) === JSON.stringify(canonico(contenuto(dopo)));
}

/** Sottoinsieme minimo del client Supabase necessario al claim (per testabilità). */
export interface ClaimDb {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Esegue il claim atomico via RPC `claim_documento_per_invio`.
 * L'atomicità reale è garantita lato DB da `SELECT ... FOR UPDATE`: due
 * richieste concorrenti vengono serializzate e solo la prima trova uno stato
 * inviabile → `claimed:true`. La seconda vede 'in_invio' → `claimed:false`.
 *
 * Su errore DB LANCIA: l'invio NON deve proseguire (meglio non inviare che
 * rischiare un doppio invio fiscale).
 */
export async function claimDocumentoPerInvio(
  db: ClaimDb,
  documentoId: string,
): Promise<ClaimResult> {
  const { data, error } = await db.rpc("claim_documento_per_invio", {
    p_documento_id: documentoId,
  });
  if (error) {
    throw new Error(
      `claim_documento_per_invio fallito: ${
        (error as { message?: string })?.message ?? String(error)
      }`,
    );
  }
  // RETURNS TABLE(...) → PostgREST restituisce un array di una riga.
  const row = (Array.isArray(data) ? data[0] : data) as
    | { claimed?: boolean; previous_stato?: string | null; current_stato?: string | null }
    | null
    | undefined;
  return {
    claimed: !!row?.claimed,
    previousStato: row?.previous_stato ?? null,
    currentStato: row?.current_stato ?? null,
  };
}

/** Sottoinsieme minimo del client Supabase per il rilascio (per testabilità). */
export interface ReleaseDb {
  from(table: string): {
    update(patch: Record<string, unknown>): {
      eq(col: string, val: unknown): {
        eq(col: string, val: unknown): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  };
}

/**
 * Rilascia il claim ripristinando lo stato precedente, MA solo se il documento
 * è ANCORA 'in_invio' (compare-and-set): non sovrascrive uno stato impostato nel
 * frattempo dal webhook SDI. Best-effort — un errore qui non deve mascherare la
 * causa originale del fallimento dell'invio.
 */
export async function rilasciaClaimInvio(
  db: ReleaseDb,
  documentoId: string,
  previousStato: string,
): Promise<void> {
  await db
    .from("documenti_fiscali")
    .update({ stato: previousStato })
    .eq("id", documentoId)
    .eq("stato", STATO_IN_INVIO);
}

export const STATI_NON_AGGIORNABILI_SDI = ["bozza", STATO_IN_INVIO, "annullata"] as const;
export const COLONNE_NOTIFICA_SDI = "id, company_id, sdi_id_trasmissione, sdi_stato, sdi_identificativo, stato, tipo_cliente:cliente_snapshot->>tipo_cliente";

export interface DocumentoNotificaSdi {
  id: string;
  company_id: string;
  sdi_id_trasmissione: string | null;
  sdi_stato: string | null;
  sdi_identificativo: string | null;
  stato: string;
  tipo_cliente: string | null;
}

interface LetturaNotificaSdi {
  eq(colonna: string, valore: string): this;
  is(colonna: string, valore: null): this;
  maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
interface ScritturaNotificaSdi {
  eq(colonna: string, valore: string): this;
  is(colonna: string, valore: null): this;
  select(colonne: string): LetturaNotificaSdi;
}
export interface NotificaDb {
  from(tabella: string): {
    select(colonne: string): LetturaNotificaSdi;
    update(dati: Record<string, unknown>): ScritturaNotificaSdi;
  };
}

export interface PatchNotificaSdi {
  dati: Record<string, unknown>;
  esitoCambiato: boolean;
}

/** Un altro writer può cambiare stato, incasso o trasmissione tra lettura e scrittura. */
export async function aggiornaStatoDaNotifica(
  db: NotificaDb,
  iniziale: DocumentoNotificaSdi,
  preparaPatch: (attuale: DocumentoNotificaSdi) => PatchNotificaSdi | null,
): Promise<{ patch: PatchNotificaSdi | null; error: { message: string } | null }> {
  const trasmissione = iniziale.sdi_id_trasmissione;
  if (!trasmissione || trasmissione.startsWith("MAN-")) return { patch: null, error: null };
  let attuale = iniziale;

  for (let tentativo = 0; tentativo < 2; tentativo++) {
    if (STATI_NON_AGGIORNABILI_SDI.some(stato => stato === attuale.stato)) break;
    const patch = preparaPatch(attuale);
    if (!patch) break;

    // L'update verifica nello stesso statement i dati usati per calcolare il
    // patch e l'identità della trasmissione. Zero righe richiede una rilettura.
    let query = db.from("documenti_fiscali").update(patch.dati)
      .eq("id", iniziale.id).eq("company_id", iniziale.company_id)
      .eq("sdi_id_trasmissione", trasmissione).eq("trasmissione", "sdi")
      .eq("stato", attuale.stato).is("deleted_at", null);
    query = attuale.sdi_stato == null ? query.is("sdi_stato", null) : query.eq("sdi_stato", attuale.sdi_stato);
    query = attuale.sdi_identificativo == null
      ? query.is("sdi_identificativo", null)
      : query.eq("sdi_identificativo", attuale.sdi_identificativo);
    query = attuale.tipo_cliente == null
      ? query.is("cliente_snapshot->>tipo_cliente", null)
      : query.eq("cliente_snapshot->>tipo_cliente", attuale.tipo_cliente);
    const { data: scritto, error } = await query.select("id").maybeSingle();
    if (error || scritto) return { patch: scritto ? patch : null, error };
    const { data, error: erroreLettura } = await db.from("documenti_fiscali").select(COLONNE_NOTIFICA_SDI)
      .eq("id", iniziale.id).eq("company_id", iniziale.company_id)
      .eq("sdi_id_trasmissione", trasmissione).eq("trasmissione", "sdi")
      .is("deleted_at", null).maybeSingle();
    if (erroreLettura) return { patch: null, error: erroreLettura };
    const corrente = data as DocumentoNotificaSdi | null;
    // Anche l'esito potrebbe essere avanzato. Il chiamante ricalcola il
    // patch da questa riga prima di ritentare.
    if (!corrente) break;
    if (STATI_NON_AGGIORNABILI_SDI.some(stato => stato === corrente.stato)) break;
    if (corrente.tipo_cliente !== iniziale.tipo_cliente) {
      return { patch: null, error: { message: "Documento modificato durante la notifica SDI. Riprovare la notifica." } };
    }
    if (tentativo > 0) {
      // Due CAS falliti non equivalgono a un evento assorbito: una risposta
      // positiva farebbe perdere definitivamente una notifica ancora attuale.
      if (!preparaPatch(corrente)) break;
      return { patch: null, error: { message: "Documento aggiornato durante la notifica SDI. Riprovare la notifica." } };
    }
    attuale = corrente;
  }
  return { patch: null, error: null };
}

// ─── Canale di invio e firma delle fatture PA ─────────────────────────────────

/** Solo questi canali trasmettono davvero allo SDI; ogni altro valore = XML da caricare a mano. */
export function invioManuale(provider: string | null | undefined): boolean {
  return provider !== "aruba" && provider !== "openapi";
}

/**
 * La fattura verso la PA va firmata da noi prima dell'invio? Solo con Aruba.
 * openapi.it la firma da solo prima di trasmetterla (FAQ Invoice di openapi:
 * «le fatture elettroniche destinate alla PA vengono firmate automaticamente dal
 * sistema prima dell'invio»); in modalità manuale non trasmettiamo niente.
 * Prima si pretendeva la firma su ogni canale e nessuna fattura PA partiva.
 */
export function firmaPaACaricoNostro(isPa: boolean, provider: string | null | undefined): boolean {
  return isPa && provider === "aruba";
}
