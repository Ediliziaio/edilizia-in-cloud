import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { pretendiRigheToccate } from "@/lib/impostazioni/erroriPerUtente";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import { createTimeoutSignal, withAbortableClientTimeout, withClientTimeout } from "@/lib/query-timeout";
import { toast } from "sonner";
import type { DocumentoFiscale, TipoDocumento, StatoDocumento } from "@/types/fatturazione";
import { giornoItaliano, ricercaDocumenti } from "@/lib/fatturazione/filtriDocumenti";
import { stornatoDellaFattura } from "@/lib/fatturazione/noteCredito";
import { conStornoSdi, storniSdi } from "@/lib/fatturazione/storniSdi";
import { TIPI_STORNABILI } from "@/lib/fatturazione/fattureIncassabili";
import { emessaMaiUscita, TIPI_NUMERO_FISCALE } from "@/lib/fatturazione/correggibile";
import type { RichiestaCopiaDocumento } from "@/lib/fatturazione/duplicaDocumento";
import { ConflittoDocumento, documentoInvariatoPerSalvataggio } from "@/lib/fatturazione/salvataggioVersionato";
import { assicuraAnagraficaAzienda } from "@/lib/fatturazione/assicuraAnagrafica";
import { useBillingAuthorization } from "@/hooks/useBillingAuthorization";

const DOCUMENTI_QUERY_TIMEOUT_MS = 12_000;
// Nel listato bastano conteggi e prossima rata: gli eventuali allegati
// incorporati e i piani completi si leggono solo aprendo il documento.
const COLONNE_ELENCO = [
  "id", "company_id", "origine", "external_provider", "tipo", "numero", "numero_progressivo", "anno", "serie",
  "data_emissione", "data_scadenza", "anagrafica_id", "cliente_snapshot", "stato", "sdi_id_trasmissione", "sdi_stato",
  "sdi_file_xml_url", "trasmissione", "imponibile_totale", "iva_totale", "totale_documento", "totale_da_pagare",
  "importo_pagato", "pagato_at", "documento_correlato_id", "ddt_fattura_id", "ddt_fatturato", "note_documento",
  "deleted_at", "created_at", "updated_at", "note_interne", "metodo_pagamento_nome", "ordine_id", "pdf_url",
  "stornato", "elenco_allegati", "elenco_incasso", "elenco_prossima_scadenza", "commesse", "incasso_esterno_da_verificare",
].join(",");

// ─── Filters ──────────────────────────────────────────────────

export interface DocumentiFiscaliFilters {
  tipo?: TipoDocumento | TipoDocumento[];
  stato?: StatoDocumento | StatoDocumento[];
  /** Tutte le emesse, indipendentemente da incasso e avanzamento SDI. */
  emessi?: boolean;
  /** Residuo positivo e scadenza superata (calendario Europe/Rome). */
  scaduta?: boolean;
  anagrafica_id?: string;
  data_da?: string;
  data_a?: string;
  search?: string;
  page?: number;
  perPage?: number;
  /** Ordinamento sul server, prima della paginazione; non confronta numeri come testo. */
  ordinamento?: "progressivo" | "data" | "aggiornamento";
  /** When true, show soft-deleted docs (cestino) instead of active docs */
  showDeleted?: boolean;
  /** Fase verso lo SDI: le fatture da inviare, quelle che aspettano l'esito, le scartate. */
  sdi?: string;
  incasso?: string;
  cliente?: string;
  commessa?: string;
  conNote?: boolean;
  conAllegati?: boolean;
  /** Anche le fatture importate dal gestionale esterno (`invoices`): l'hub di chi non fattura in nativo. */
  conImportate?: boolean;
}

// ─── Row mapper ───────────────────────────────────────────────

export function mapRow(row: Record<string, unknown>): DocumentoFiscale {
  return {
    id: row.id as string,
    version: typeof row.version === "number" ? row.version : undefined,
    company_id: row.company_id as string,
    origine: (row.origine as DocumentoFiscale["origine"]) ?? "nativa",
    external_provider: row.external_provider as string | undefined,
    incasso_esterno_da_verificare: row.incasso_esterno_da_verificare === true,
    commesse: (row.commesse ?? []) as DocumentoFiscale["commesse"],
    elenco_allegati: row.elenco_allegati == null ? undefined : Number(row.elenco_allegati),
    elenco_incasso: row.elenco_incasso as string | undefined,
    elenco_prossima_scadenza: row.elenco_prossima_scadenza as string | null | undefined,
    stornato: Number(row.stornato ?? 0),
    tipo: row.tipo as TipoDocumento,
    numero: row.numero as string,
    numero_progressivo: row.numero_progressivo as number,
    anno: row.anno as number,
    serie: row.serie as string | undefined,
    data_emissione: row.data_emissione as string,
    data_scadenza: row.data_scadenza as string | undefined,
    data_consegna: row.data_consegna as string | undefined,
    anagrafica_id: row.anagrafica_id as string | undefined,
    cliente_snapshot: (row.cliente_snapshot ?? {}) as DocumentoFiscale["cliente_snapshot"],
    stato: row.stato as StatoDocumento,
    sdi_id_trasmissione: row.sdi_id_trasmissione as string | undefined,
    sdi_identificativo: row.sdi_identificativo as string | undefined,
    sdi_stato: row.sdi_stato as string | undefined,
    sdi_errori: (row.sdi_errori ?? []) as unknown[],
    sdi_data_consegna: row.sdi_data_consegna as string | undefined,
    sdi_notifica_tipo: row.sdi_notifica_tipo as string | undefined,
    sdi_file_xml_url: row.sdi_file_xml_url as string | undefined,
    sdi_ricevuta_url: row.sdi_ricevuta_url as string | undefined,
    trasmissione: row.trasmissione as DocumentoFiscale["trasmissione"],
    esigibilita_iva: row.esigibilita_iva as DocumentoFiscale["esigibilita_iva"],
    allega_pdf_sdi: row.allega_pdf_sdi as boolean | undefined,
    emesso_in_seguito_a: row.emesso_in_seguito_a as string | undefined,
    righe: (row.righe ?? []) as DocumentoFiscale["righe"],
    riepilogo_iva: (row.riepilogo_iva ?? []) as DocumentoFiscale["riepilogo_iva"],
    subtotale: Number(row.subtotale ?? 0),
    sconto_globale_percentuale: row.sconto_globale_percentuale as number | undefined,
    sconto_globale_valore: row.sconto_globale_valore as number | undefined,
    imponibile_totale: Number(row.imponibile_totale ?? 0),
    iva_totale: Number(row.iva_totale ?? 0),
    totale_documento: Number(row.totale_documento ?? 0),
    bollo_virtuale: row.bollo_virtuale as boolean | undefined,
    bollo_importo: row.bollo_importo as number | undefined,
    arrotondamento: row.arrotondamento as number | undefined,
    ritenuta_acconto: row.ritenuta_acconto as boolean | undefined,
    ritenuta_tipo: row.ritenuta_tipo as DocumentoFiscale["ritenuta_tipo"],
    ritenuta_aliquota: row.ritenuta_aliquota as number | undefined,
    ritenuta_causale: row.ritenuta_causale as string | undefined,
    ritenuta_importo: row.ritenuta_importo as number | undefined,
    cassa_previdenziale: row.cassa_previdenziale as boolean | undefined,
    cassa_tipo: row.cassa_tipo as string | undefined,
    cassa_aliquota: row.cassa_aliquota as number | undefined,
    cassa_importo: row.cassa_importo as number | undefined,
    cassa_imponibile: row.cassa_imponibile as number | undefined,
    cassa_aliquota_iva: row.cassa_aliquota_iva as string | undefined,
    cassa_ritenuta: row.cassa_ritenuta as boolean | undefined,
    // Rivalsa INPS
    rivalsa_inps: row.rivalsa_inps as boolean | undefined,
    rivalsa_aliquota: row.rivalsa_aliquota as number | undefined,
    rivalsa_importo: row.rivalsa_importo as number | undefined,
    rivalsa_tipo: row.rivalsa_tipo as string | undefined,
    // Altra ritenuta
    altra_ritenuta: row.altra_ritenuta as boolean | undefined,
    altra_ritenuta_tipo: row.altra_ritenuta_tipo as string | undefined,
    altra_ritenuta_aliquota: row.altra_ritenuta_aliquota as number | undefined,
    altra_ritenuta_importo: row.altra_ritenuta_importo as number | undefined,
    altra_ritenuta_causale: row.altra_ritenuta_causale as string | undefined,
    totale_da_pagare: Number(row.totale_da_pagare ?? 0),
    scadenze_pagamento: (row.scadenze_pagamento ?? []) as DocumentoFiscale["scadenze_pagamento"],
    metodo_pagamento_codice: row.metodo_pagamento_codice as DocumentoFiscale["metodo_pagamento_codice"],
    metodo_pagamento_nome: row.metodo_pagamento_nome as string | undefined,
    iban_pagamento: row.iban_pagamento as string | undefined,
    bic_pagamento: row.bic_pagamento as string | undefined,
    nome_banca: row.nome_banca as string | undefined,
    intestatario_conto: row.intestatario_conto as string | undefined,
    documento_correlato_id: row.documento_correlato_id as string | undefined,
    motivo_storno: (row.motivo_storno ?? null) as string | null,
    fattura_riferimento: row.fattura_riferimento as DocumentoFiscale["fattura_riferimento"],
    ordine_id: row.ordine_id as string | undefined,
    riferimenti_ordine: (row.riferimenti_ordine ?? []) as unknown[],
    riferimenti_ddt: (row.riferimenti_ddt ?? []) as unknown[],
    codice_commessa_convenzione: row.codice_commessa_convenzione as string | undefined,
    cig: row.cig as string | undefined,
    cup: row.cup as string | undefined,
    // Riferimenti PA e ufficio (lotto 4): senza qui l'editor li leggeva vuoti e il primo
    // salvataggio della bozza li avrebbe cancellati.
    riferimenti_pa: (row.riferimenti_pa ?? []) as DocumentoFiscale["riferimenti_pa"],
    ufficio_pa_id: (row.ufficio_pa_id ?? null) as string | null,
    causale: (row.causale ?? []) as unknown[],
    note_documento: row.note_documento as string | undefined,
    importo_pagato: Number(row.importo_pagato ?? 0),
    pagato_at: row.pagato_at as string | undefined,
    pdf_url: row.pdf_url as string | undefined,
    allegati: (row.allegati ?? []) as unknown[],
    // Preventivo
    data_validita: row.data_validita as string | undefined,
    probabilita_chiusura: row.probabilita_chiusura as number | undefined,
    testo_intro: row.testo_intro as string | undefined,
    testo_conclusivo: row.testo_conclusivo as string | undefined,
    // DDT
    ddt_fattura_id: row.ddt_fattura_id as string | undefined,
    fattura_ricevuta_id: row.fattura_ricevuta_id as string | undefined,
    ddt_fatturato: row.ddt_fatturato as boolean | undefined,
    ddt_causale_trasporto: row.ddt_causale_trasporto as string | undefined,
    ddt_aspetto_beni: row.ddt_aspetto_beni as string | undefined,
    ddt_numero_colli: row.ddt_numero_colli as number | undefined,
    ddt_peso: row.ddt_peso as string | undefined,
    ddt_mezzo_trasporto: row.ddt_mezzo_trasporto as string | undefined,
    ddt_data_ora_consegna: row.ddt_data_ora_consegna as string | undefined,
    ddt_indirizzo_consegna: row.ddt_indirizzo_consegna as string | undefined,
    ddt_porto: row.ddt_porto as string | undefined,
    ddt_vettore: row.ddt_vettore as string | undefined,
    // Note & meta
    note_interne: row.note_interne as string | undefined,
    salesperson_id: row.salesperson_id as string | undefined,
    deleted_at: row.deleted_at as string | undefined,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  } as DocumentoFiscale;
}

/**
 * Una fattura emessa porta con sé quanto hanno già stornato le note di credito: il
 * residuo da incassare si conta su questo. Se la lettura non riesce il documento
 * resta com'è: il database rifiuta comunque un incasso oltre il residuo.
 */
async function conStornato(doc: DocumentoFiscale): Promise<DocumentoFiscale> {
  const [completo] = await conStornoSdi(doc.company_id, [await conImportoStornato(doc)]);
  return completo;
}

async function conImportoStornato(doc: DocumentoFiscale): Promise<DocumentoFiscale> {
  if (!TIPI_STORNABILI.includes(doc.tipo) || ["bozza", "annullata"].includes(doc.stato)) return doc;
  try {
    return { ...doc, stornato: await stornatoDellaFattura(doc.id) };
  } catch {
    return doc;
  }
}

// ─── List hook ────────────────────────────────────────────────

export function useDocumentiFiscali(filters: DocumentiFiscaliFilters = {}, paginaPrimaDeiDettagli = false) {
  const companyId = useEffectiveCompanyId();
  const page = filters.page ?? 0;
  const perPage = filters.perPage ?? 50;

  return useQuery({
    queryKey: queryKeys.documentiFiscali.list(companyId ?? undefined, filters as unknown as Record<string, unknown>),
    enabled: !!companyId,
    queryFn: async ({ signal }) => {
      const timeout = createTimeoutSignal(DOCUMENTI_QUERY_TIMEOUT_MS, signal);
      try {
        // «Da inviare SDI» è un elenco di cose da fare: chi è stornato per intero e mai partito non ci sta.
        const fuoriDallaCoda = filters.sdi === "da_inviare" && !filters.showDeleted
          ? [...await storniSdi(companyId!)].filter(([, esito]) => esito === "non_inviata").map(([id]) => id) : [];
        const leggi = async (soloId: boolean, ids?: string[]) => {
          let query = supabase
            .from((soloId ? "documenti_fiscali_elenco_con_importate" : filters.conImportate ? "documenti_fiscali_elenco_operativo" : "documenti_fiscali_elenco") as never)
            .select(soloId ? "id,origine,updated_at" : filters.conImportate ? COLONNE_ELENCO : "*", ids ? {} : { count: "exact" })
            .eq("company_id", companyId!);

          if (filters.showDeleted || filters.ordinamento === "aggiornamento") {
            query = query.order("updated_at", { ascending: false });
          } else if (filters.ordinamento === "progressivo") {
            query = query.order("anno", { ascending: false, nullsFirst: false })
              .order("numero_progressivo", { ascending: false, nullsFirst: false })
              .order("data_emissione", { ascending: false });
          } else {
            query = query.order("data_emissione", { ascending: false });
          }
          // Pareggi deterministici: due pagine non devono ripetere o saltare righe.
          query = query.order("id", { ascending: false });
          query = ids ? query.in("id", ids) : query.range(page * perPage, (page + 1) * perPage - 1);

          // Cestino: show only soft-deleted docs; otherwise exclude them
          if (filters.showDeleted) {
            query = query.not("deleted_at", "is", null);
          } else {
            query = query.is("deleted_at", null);
          }

          if (filters.tipo) {
            const tipi = Array.isArray(filters.tipo) ? filters.tipo : [filters.tipo];
            query = query.in("tipo", tipi);
          }
          if (filters.stato && !filters.showDeleted) {
            const stati = Array.isArray(filters.stato) ? filters.stato : [filters.stato];
            query = query.in("stato", stati);
          }
          if (filters.emessi && !filters.showDeleted) {
            query = query.not("stato", "in", "(bozza,annullata)");
          }
          if (filters.scaduta && !filters.showDeleted) {
            query = query.eq("elenco_scaduta", true);
          }
          if (filters.anagrafica_id) {
            query = query.eq("anagrafica_id", filters.anagrafica_id);
          }
          if (filters.sdi && !filters.showDeleted) {
            query = (filters.sdi === "esterna" ? query.eq("origine", "importata") : query.eq("elenco_fase_sdi", filters.sdi))
              .not("stato", "in", "(annullata,stornata)");
            if (fuoriDallaCoda.length) query = query.not("id", "in", `(${fuoriDallaCoda.join(",")})`);
          }
          if (filters.conImportate) {
            // Filtri AND distinti dalla OR della barra libera (anche insieme).
            const contiene = (v: string) => `%${v.trim().replace(/[\\%_]/g, "\\$&")}%`;
            if (filters.cliente?.trim()) query = query.ilike("elenco_cliente", contiene(filters.cliente));
            if (filters.commessa?.trim()) query = query.ilike("elenco_commesse", contiene(filters.commessa));
            if (filters.conNote) query = query.eq("elenco_con_note", true);
            if (filters.conAllegati) query = query.gt("elenco_allegati", 0);
            if (filters.incasso === "scaduta") query = query.gt("elenco_residuo", 0)
              .lt("elenco_prossima_scadenza", giornoItaliano()).not("elenco_incasso", "eq", "non_previsto");
            else if (filters.incasso) query = query.eq("elenco_incasso", filters.incasso);
          }
          if (filters.data_da) {
            query = query.gte("data_emissione", filters.data_da);
          }
          if (filters.data_a) {
            query = query.lte("data_emissione", filters.data_a);
          }
          const ricerca = ricercaDocumenti(filters.search ?? "", filters.conImportate);
          // Note autorizzate nella stessa query: nessuna ricerca parziale né errore
          // ignorato di una seconda RPC. Count e range vedono lo stesso predicato.
          if (ricerca) query = query.or(ricerca);

          const { data, error, count } = await withClientTimeout(
            query.abortSignal(timeout.signal),
            "Documenti fiscali",
            DOCUMENTI_QUERY_TIMEOUT_MS,
          );
          if (error) throw error;

          return { data: (data ?? []) as unknown as Record<string, unknown>[], count };
        };

        // La vista operativa calcola allegati, scadenze e commesse prima del sort.
        // Se questi campi non decidono la pagina, calcolali solo per gli ID visibili.
        const separa = paginaPrimaDeiDettagli && filters.conImportate && perPage <= 50 && !filters.showDeleted &&
          !filters.search?.trim() && !filters.commessa?.trim() && !filters.conNote &&
          !filters.conAllegati && !filters.incasso && filters.ordinamento !== "aggiornamento";
        let { data, count } = await leggi(!!separa);
        if (separa && data.length) {
          const ids = data.map(r => String(r.id));
          const dettagli = await leggi(false, ids);
          // Se una modifica concorrente ha cambiato righe, ordine o versione,
          // rileggi la pagina in un unico snapshot, senza mescolare i risultati.
          const coerenti = dettagli.data.length === data.length && dettagli.data.every((r, i) =>
            r.id === data[i].id && r.origine === data[i].origine && r.updated_at === data[i].updated_at);
          if (coerenti) data = dettagli.data;
          else ({ data, count } = await leggi(false));
        }

        return {
          documenti: await conStornoSdi(companyId!, data.map(r => mapRow(r))),
          total: count ?? 0,
          page,
          perPage,
        };
      } finally {
        timeout.dispose();
      }
    },
    retry: 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── Detail hook ──────────────────────────────────────────────

/**
 * Il documento com'è adesso nel database. Serve dopo un invio allo SDI o un
 * aggiornamento dell'esito: l'editor si inizializza una volta sola, e senza
 * rileggere restava «da inviare» anche a invio fatto (24/09/2026).
 */
export async function rileggiDocumentoFiscale(id: string): Promise<DocumentoFiscale> {
  const { data, error } = await supabase
    .from("documenti_fiscali" as never)
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw error;
  return conStornato(mapRow(data as Record<string, unknown>));
}

export function useDocumentoFiscale(id: string | undefined) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: queryKeys.documentiFiscali.detail(id),
    enabled: !!id && !!companyId,
    // Una lettura interrotta deve arrivare al tasto Riprova senza tenere aperto l'editor in caricamento.
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await withAbortableClientTimeout((abortSignal) => supabase
        .from("documenti_fiscali" as never)
        .select("*")
        .eq("id", id!)
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .abortSignal(abortSignal)
        .single(), "Lettura del documento", DOCUMENTI_QUERY_TIMEOUT_MS, signal);

      if (error) throw error;
      return conStornato(mapRow(data as Record<string, unknown>));
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── Create mutation ──────────────────────────────────────────

interface CreateDocumentoInput {
  daDdtId?: string;
  daDdtIds?: string[];
  opzioniDdt?: { tipo: "fattura" | "fattura_riepilogativa"; cliente_ddt_id: string; pagamento: "origine" | "da_definire" };
  daTicketId?: string;
  daCanone?: { contrattoId: string; dal: string; al: string };
  tipo: TipoDocumento;
  anagrafica_id?: string;
  cliente_snapshot?: DocumentoFiscale["cliente_snapshot"];
  righe?: DocumentoFiscale["righe"];
  data_emissione?: string;
  data_scadenza?: string;
  note_documento?: string;
  metodo_pagamento_codice?: string;
  [key: string]: unknown;
}

function useOperazioneCreazioneDocumento() {
  const companyId = useEffectiveCompanyId();
  const billing = useBillingAuthorization(true);
  return async ({ daDdtId, daDdtIds, opzioniDdt, daTicketId, daCanone, ...input }: CreateDocumentoInput, copia?: RichiestaCopiaDocumento) => {
    if (!companyId) throw new Error("Nessuna azienda selezionata");
    if ([daDdtId, daDdtIds, daTicketId, daCanone, copia].filter(Boolean).length > 1) throw new Error("Seleziona una sola origine per il documento");
    const scopedFiscalCreation = billing.scoped && input.tipo !== "ddt";
    if (scopedFiscalCreation && !(input.tipo === "nota_credito" ? billing.credit : billing.create)) throw new Error("Non hai il permesso di consultare questa sezione.");
    if (scopedFiscalCreation && (daDdtId||daDdtIds||daTicketId||daCanone)) {
      const {data,error}=await supabase.rpc("authorization_billing_create_source" as never,{
        c:companyId,kind:daDdtIds?"ddts":daDdtId?"ddt":daTicketId?"ticket":"contract",
        source:daDdtId??daTicketId??daCanone?.contrattoId??null,ids:daDdtIds??null,data:input,options:opzioniDdt??{},
        period_start:daCanone?.dal??null,period_end:daCanone?.al??null,
      } as never);
      if(error)throw new Error(error.message);
      const created=data as {id?:string;riutilizzata?:boolean}|null;
      if(!created?.id)throw new Error("Il documento non e' stato creato");
      return{id:created.id,riutilizzata:created.riutilizzata===true};
    }
    if (scopedFiscalCreation) {
      const { data, error } = await supabase.rpc("authorization_billing_create" as never, {
        _company: companyId, _data: input, _origin: copia?.origineId ?? null, _request: copia?.id ?? null,
      } as never);
      if (error) throw new Error(error.message);
      const created = data as { id?: string; riutilizzata?: boolean } | null;
      if (!created?.id) throw new Error("Il documento non e' stato creato");
      return { id: created.id, riutilizzata: created.riutilizzata === true };
    }

    await assicuraAnagraficaAzienda(companyId);

    // Numero e documento nascono nella stessa transazione.
    //
    // Prima erano due chiamate: `genera_numero_documento_native` e poi
    // l'insert. Quella funzione non calcola un massimo, INCREMENTA E SCRIVE
    // un contatore, e la scrittura era gia' committata quando arrivava
    // l'insert: se l'insert falliva, il numero era consumato per sempre.
    // Non un caso di scuola — il menu offre sedici tipi di documento e il
    // vincolo sulla tabella ne ammette nove, quindi parcella, acconti e
    // reverse charge bruciavano un numero di FATTURA a ogni tentativo,
    // perche' il ramo di riserva della funzione usa quel contatore.
    //
    // `documento_crea` rifiuta i tipi non gestiti PRIMA di toccare il
    // contatore, e se l'inserimento fallisce anche l'incremento torna
    // indietro. Provato su dati veri in transazione annullata: tentativo con
    // «parcella» -> contatore fermo a 37; fattura valida -> 38, documento
    // FT-2026-0038 scritto.
    const risultato = copia
      ? await supabase.rpc("documento_duplica_bozza", {
        p_company_id: companyId, p_origine_id: copia.origineId, p_richiesta_id: copia.id, p_dati: input as never,
      })
      : daCanone
        ? await (supabase.rpc as unknown as (nome: string, args: { p_contratto: string; p_dal: string; p_al: string; p_dati: unknown }) => Promise<{ data: unknown; error: { message?: string } | null }>)('manutenzione_crea_fattura_canone', { p_contratto: daCanone.contrattoId, p_dal: daCanone.dal, p_al: daCanone.al, p_dati: input })
      : daTicketId
        ? await (supabase.rpc as unknown as (nome: string, args: { p_ticket: string; p_dati: unknown }) => Promise<{ data: unknown; error: { message?: string } | null }>)("assistenza_crea_fattura", { p_ticket: daTicketId, p_dati: input })
      : daDdtIds
        ? await supabase.rpc("documento_fattura_da_ddt_multipli" as never, {
          p_company_id: companyId, p_ddt_ids: daDdtIds, p_opzioni: opzioniDdt,
        } as never)
      : daDdtId
        ? await supabase.rpc("documento_fattura_da_ddt", {
          p_company_id: companyId, p_ddt_id: daDdtId, p_dati: input as never,
        })
        : await supabase.rpc("documento_crea", { p_company_id: companyId, p_dati: input as never });
    const { data: creato, error: rpcError } = risultato as {
      data: { id?: string; riutilizzata?: boolean } | null; error: { message?: string } | null;
    };

    if (rpcError) throw new Error(rpcError.message ?? "Creazione documento non riuscita");
    if (!creato?.id) throw new Error("Il documento non e' stato creato");
    return { id: creato.id, riutilizzata: creato.riutilizzata === true };
  };
}

export function useCreateDocumento() {
  const crea = useOperazioneCreazioneDocumento();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateDocumentoInput) => {
      const creato = await crea(input);
      const { data, error } = await supabase
        .from("documenti_fiscali" as never)
        .select()
        .eq("id", creato.id)
        .single();

      if (error) throw error;
      // «Nuovo documento» riprende la bozza senza cliente già iniziata invece di
      // aprirne un'altra (e bruciare un numero): lo si dice, non è «creato».
      return Object.assign(mapRow(data as Record<string, unknown>), {
        riutilizzata: creato.riutilizzata === true,
      });
    },
    onSuccess: (doc, { daDdtId, daDdtIds, daCanone, daTicketId }) => {
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      if (daCanone) queryClient.invalidateQueries({ queryKey: ['fatture-canone-manutenzione'] });
      if ((daDdtId || daDdtIds) && doc.riutilizzata) toast.info(doc.stato === "bozza" ? "Bozza delle bolle aperta" : "Fattura delle bolle aperta");
      else if ((daCanone || daTicketId) && doc.riutilizzata) toast.info("Fattura già collegata: apro il documento esistente");
      else if (doc.riutilizzata) toast.info("Hai già una bozza aperta: completala o eliminala prima di crearne un'altra", { description: "Riprendi da dove eri rimasto." });
      else toast.success("Documento creato");
    },
    onError: (err: Error) => {
      toast.error("Errore nella creazione", { description: err.message });
    },
  });
}

export function useDuplicaDocumentoBozza() {
  const crea = useOperazioneCreazioneDocumento();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dati, richiesta }: { dati: CreateDocumentoInput; richiesta: RichiestaCopiaDocumento }) => crea(dati, richiesta),
    onSuccess: ({ riutilizzata }) => {
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      toast.success(riutilizzata ? "Bozza della copia recuperata" : "Documento duplicato");
    },
    onError: () => {
      toast.error("Impossibile confermare la copia", { description: "Riprova per recuperare la stessa bozza." });
    },
  });
}

// ─── Update mutation ──────────────────────────────────────────

export function useUpdateDocumento() {
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const billing = useBillingAuthorization();

  return useMutation({
    mutationFn: async ({ id, originale, ...updates }: { id: string; originale?: DocumentoFiscale; [key: string]: unknown }) => {
      if (!companyId) throw new Error("Nessuna azienda selezionata");
      const version = updates.version;
      if (!Number.isSafeInteger(version) || Number(version) < 1) throw new ConflittoDocumento("Riapri il documento per leggere la versione aggiornata prima di salvare.");

      const scoped = billing.scoped && originale?.tipo !== "ddt";
      if (scoped && !billing.edit) throw new Error("Non hai il permesso di consultare questa sezione.");
      const scrivi = async (versione: number): Promise<{ data: Record<string, unknown> | null; error: { code: string; message: string } | null }> => {
        if (scoped) {
          const { version: _version, ...patch } = updates;
          const response = await supabase.rpc("authorization_billing_edit" as never, { c: companyId, d: id, expected: versione, patch } as never);
          // A scoped CAS conflict uses the same single, content-checked retry
          // as an empty REST update when only the generated PDF changed.
          if (response.error?.code === "PT409" && originale?.id === id && originale.company_id === companyId) return { data: null, error: null };
          if (response.error) return { data: null, error: response.error };
          const result = response.data as { saved?: boolean; document?: Record<string, unknown>; motivo?: string } | null;
          if (!result?.saved || !result.document) throw new Error(result?.motivo || "Non hai il permesso di consultare questa sezione.");
          return { data: result.document, error: null };
        }
        return supabase
        .from("documenti_fiscali" as never)
        .update({ ...updates, version: versione, updated_at: new Date().toISOString() } as never)
        .eq("id", id)
        .eq("company_id", companyId)
        .eq("version", versione)
        .is("deleted_at", null)
        .select()
        .maybeSingle<Record<string, unknown>>();
      };

      let { data, error } = await scrivi(Number(version));

      if (!data && !error && originale?.id === id && originale.company_id === companyId) {
        const lettura = await supabase.from("documenti_fiscali" as never).select("*")
          .eq("id", id).eq("company_id", companyId).is("deleted_at", null).maybeSingle<Record<string, unknown>>();
        if (lettura.error) throw lettura.error;
        const attuale = lettura.data && mapRow(lettura.data as Record<string, unknown>);
        if (!attuale || !Number.isSafeInteger(attuale.version) || Number(attuale.version) <= Number(version)
          || !documentoInvariatoPerSalvataggio(originale, attuale)) throw new ConflittoDocumento();
        // Un solo tentativo, ancora vincolato alla versione appena letta e
        // alle stesse policy. Una seconda modifica concorrente resta un conflitto.
        ({ data, error } = await scrivi(Number(attuale.version)));
      }

      if (error) {
        if (error.code === "40001" || error.code === "PT409") throw new ConflittoDocumento();
        throw error;
      }
      if (!data) throw new ConflittoDocumento();
      return mapRow(data as Record<string, unknown>);
    },
    onSuccess: (doc) => {
      // Riaprendo subito la bozza si vede già la versione confermata dal
      // salvataggio, anche mentre la rilettura dal server è in corso.
      queryClient.setQueryData<DocumentoFiscale>(queryKeys.documentiFiscali.detail(doc.id), (precedente) =>
        precedente && { ...doc, stornato: precedente.stornato, storno_sdi: precedente.storno_sdi },
      );
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      // No toast — the editor top bar already shows "Salvata X fa" indicator
    },
    onError: (err: Error) => {
      toast.error("Errore nell'aggiornamento", { description: err.message });
    },
  });
}

// ─── Ripristino dal cestino ──────────────────────────────────
export function useRipristinaDocumento() {
  const companyId = useEffectiveCompanyId();
  const billing = useBillingAuthorization();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (billing.scoped) {
        const { data: row,error: readError }=await supabase.from("documenti_fiscali").select("tipo").eq("id",id).eq("company_id",companyId!).single();
        if(readError)throw readError;
        if(row.tipo!=="ddt"){
          if(!billing.edit)throw new Error("Non hai il permesso di consultare questa sezione.");
          const {error}=await supabase.rpc("authorization_billing_restore" as never,{c:companyId,d:id} as never);
          if(error)throw new Error(error.message);
          return;
        }
      }
      const { error } = await supabase.rpc("documento_ripristina" as never, { p_documento_id: id } as never);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      toast.success("Documento ripristinato");
    },
    onError: (err: Error) => toast.error("Documento non ripristinato", { description: err.message }),
  });
}

// ─── Soft-delete mutation ─────────────────────────────────────
// Italian fiscal law requires document retention — physical deletion is
// illegal for emitted invoices. We therefore:
//   bozza      → stato = annullata, deleted_at = now()  (hidden from all views)
//   annullata  → deleted_at = now()                     (already annulled, just hide)
// Emitted invoices must be reversed via nota di credito; this hook refuses them.
//
// Unica eccezione (26/11/2026): una emessa che non è mai uscita di qui — niente SDI,
// niente incassi, nessuna nota che la citi. Per l'Agenzia non esiste, quindi non c'è
// nulla da stornare: si annulla e il numero torna alla serie. La decide il database
// (documento_elimina_bozza), che controlla anche le email al cliente e la contabilità
// collegata; qui il controllo serve solo a scegliere la strada.

export function useDeleteDocumento() {
  const companyId = useEffectiveCompanyId();
  const billing = useBillingAuthorization();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data: doc, error: fetchErr } = await supabase
        .from("documenti_fiscali" as never)
        .select("stato, tipo, sdi_id_trasmissione, sdi_stato, sdi_identificativo, importo_pagato, pagato_at")
        .eq("id", id)
        .eq("company_id", companyId!)
        .single();

      if (fetchErr) throw fetchErr;
      const riga = doc as Record<string, unknown> | null;
      const stato = riga?.stato as string | undefined;
      const tipo = riga?.tipo as string | undefined;

      if (!stato || !tipo) throw new Error("Documento non trovato");

      if (billing.scoped&&tipo!=="ddt") {
        const draft=stato==="bozza";
        if(!(draft?billing.remove:billing.edit))throw new Error("Non hai il permesso di consultare questa sezione.");
        const {error}=await supabase.rpc((draft?"authorization_billing_delete_draft":"authorization_billing_annul_issued") as never,{c:companyId,d:id} as never);
        if(error)throw new Error(error.message);
        return;
      }

      const maiUscita = emessaMaiUscita({
        tipo,
        stato,
        sdi_id_trasmissione: riga?.sdi_id_trasmissione as string | null,
        sdi_stato: riga?.sdi_stato as string | null,
        sdi_identificativo: riga?.sdi_identificativo as string | null,
        importo_pagato: Number(riga?.importo_pagato ?? 0),
        pagato_at: riga?.pagato_at as string | null,
      });

      if (stato !== "bozza" && stato !== "annullata" && !maiUscita) {
        throw new Error(
          "I documenti emessi non possono essere eliminati. Emetti una nota di credito per stornare la fattura."
        );
      }

      // Bozza di un documento fiscale, o emessa mai uscita: il numero va restituito
      // alla serie, se no la fattura dopo salta un numero. Lo fa il database
      // (documento_elimina_bozza): il documento va nel cestino con un segnaposto al
      // posto del numero e il contatore torna al più alto ancora in uso.
      if ((stato === "bozza" || maiUscita) && TIPI_NUMERO_FISCALE.includes(tipo)) {
        const { error: rpcErr } = await (supabase.rpc.bind(supabase) as unknown as (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: { message: string } | null }>)("documento_elimina_bozza", { p_documento_id: id });
        if (rpcErr) throw new Error(rpcErr.message);
        return;
      }

      // Soft delete: annul + mark as deleted (hidden from all views)
      const { data, error } = await supabase
        .from("documenti_fiscali" as never)
        .update({
          stato: "annullata",
          deleted_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as never)
        .eq("id", id)
        .eq("company_id", companyId!)
        .select("id");

      if (error) throw error;
      pretendiRigheToccate(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      toast.success("Documento spostato nel Cestino");
    },
    onError: (err: Error) => {
      toast.error("Errore nell'annullamento", { description: err.message });
    },
  });
}

// ─── Emit mutation (bozza → emessa) ──────────────────────────

export function useEmittiDocumento() {
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const billing = useBillingAuthorization();

  return useMutation({
    // La data del documento si sceglie all'emissione: chi il 1º dicembre
    // emette le fatture di novembre le data 30/11 e poi ha 12 giorni per
    // mandarle allo SDI. Senza data vale oggi, come prima.
    mutationFn: async (arg: string | { id: string; data?: string | null }) => {
      const id = typeof arg === "string" ? arg : arg.id;
      const dataScelta = typeof arg === "string" ? null : (arg.data ?? null);
      if (!companyId) throw new Error("Nessuna azienda selezionata");

      const { data: doc, error: fetchErr } = await supabase
        .from("documenti_fiscali" as never)
        .select("*")
        .eq("id", id)
        .eq("company_id", companyId)
        .single();

      if (fetchErr) throw fetchErr;

      const d = doc as Record<string, unknown>;
      const scoped = billing.scoped && d.tipo !== "ddt";
      if (scoped && !billing.emit) throw new Error("Non hai il permesso di consultare questa sezione.");
      if (d.stato !== "bozza") {
        throw new Error("Solo i documenti in bozza possono essere emessi");
      }

      const righe = (d.righe as unknown[]) ?? [];
      const tipo = d.tipo as string;
      if (righe.length === 0) {
        throw new Error("Il documento deve avere almeno una riga");
      }

      const clienteSnapshot = d.cliente_snapshot as Record<string, unknown> | null;
      if (!clienteSnapshot?.ragione_sociale) {
        throw new Error(tipo === "reverse_charge_interno" || tipo.startsWith("integrazione_")
          ? "Il fornitore è obbligatorio per emettere il documento"
          : "Il cliente è obbligatorio per emettere il documento");
      }

      // Una sola transazione server: data italiana di oggi per le bozze senza
      // numero, poi assegnazione del progressivo. Le emesse non si ridatano e
      // i recuperi già numerati mantengono i controlli cronologici esistenti.
      const { error: rpcErr } = scoped
        ? await supabase.rpc("authorization_billing_emit" as never, { c: companyId, d: id, emission_date: dataScelta } as never)
        : dataScelta
        ? await supabase.rpc("documento_emetti_in_data" as never, { p_documento_id: id, p_data: dataScelta } as never)
        : await supabase.rpc("documento_emetti_oggi" as never, { p_documento_id: id } as never);
      if (rpcErr) throw new Error(rpcErr.message);

      const { data: updated, error } = await supabase
        .from("documenti_fiscali" as never)
        .select()
        .eq("id", id)
        .eq("company_id", companyId)
        .single();

      if (error) throw error;
      return mapRow(updated as Record<string, unknown>);
    },
    onSuccess: (doc) => {
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.detail(doc.id) });
      toast.success("Documento emesso");
    },
    onError: (err: Error) => {
      toast.error("Errore nell'emissione", { description: err.message });
    },
  });
}
