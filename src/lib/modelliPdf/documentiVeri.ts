/**
 * «Un tuo documento» nell'anteprima dei Modelli PDF (22/12/2026): la bozza del modello provata su un ordine, un
 * rapportino o un SAL veri dell'azienda, invece che sui dati di esempio. Solo letture, con le regole di chi guarda, e
 * passando dalle stesse funzioni che stampano il documento vero: così l'anteprima è quello che uscirà. Non si crea, non
 * si salva e non si invia niente.
 */
import { supabase } from "@/integrations/supabase/client";
import { tipoModelloDocumento, dataIt, type DocumentoOperativo } from "@/lib/documentiOperativi/modello";
import type { RendicontoAppaltoPDFProps } from "@/components/orders/RendicontoAppaltoPDF";
import type { PdfContext, RecordData } from "../../../supabase/functions/genera-pdf-rapportino/model";
import type { RaggruppamentoPeriodo, TipoModelloPdf } from "./catalogo";

export interface DocumentoVero { id: string; nome: string }
export type ContenutoVero =
  | { genere: "operativo"; documento: DocumentoOperativo }
  | { genere: "appalto"; dati: Omit<RendicontoAppaltoPDFProps, "modello"> }
  | { genere: "rapportino"; report: RecordData; attorno: Pick<PdfContext, "phases" | "punches" | "subphases" | "materiali" | "viaggi" | "warnings"> };

const QUANTI = 15;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- appalto_*, viste e richieste d'offerta si leggono senza tipi, come altrove
const db = supabase as any;
const unisci = (...parti: (string | null | undefined)[]) => parti.map((p) => p?.trim()).filter(Boolean).join(" · ");

async function leggi<T>(richiesta: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await richiesta;
  if (error) throw new Error("Non riesco a leggere i tuoi documenti. Riprova.");
  return (data ?? []) as T[];
}

interface Testata { id: string; order_id: string; data: string; numero: number; stato: string; righe: number; n_trasporti: number }
const soloViaggi = (r: Pick<Testata, "righe" | "n_trasporti">) => Number(r.n_trasporti) === Number(r.righe);
const meseIt = (mese: string) => mese.split("-").reverse().join("/");

/** Gli ultimi rendiconti con righe, senza quelli annullati e quelli di commesse nel cestino. */
async function ultimiRendiconti(companyId: string) {
  const righe = await leggi<Testata>(db.from("v_rendiconti_giornalieri")
    .select("id, order_id, data, numero, stato, righe, n_trasporti").eq("company_id", companyId)
    .neq("stato", "annullato").gt("righe", 0)
    .order("data", { ascending: false }).order("numero", { ascending: false }).limit(QUANTI * 6));
  const ids = [...new Set(righe.map((r) => r.order_id))];
  const commesse = ids.length
    ? await leggi<{ id: string; order_code: string | null; client_name: string | null; deleted_at: string | null }>(
        supabase.from("orders").select("id, order_code, client_name, deleted_at").eq("company_id", companyId).in("id", ids))
    : [];
  const nomi = new Map(commesse.filter((c) => !c.deleted_at).map((c) => [c.id, unisci(c.order_code, c.client_name) || "Commessa"]));
  return righe.flatMap((r) => (nomi.has(r.order_id) ? [{ ...r, commessa: nomi.get(r.order_id)! }] : []));
}

export async function elencaDocumentiVeri(companyId: string, tipo: TipoModelloPdf): Promise<DocumentoVero[]> {
  switch (tipo) {
    case "materiali":
    case "servizi": {
      let q = supabase.from("purchase_orders").select("id, oda_number, issue_date, suppliers(name)")
        .eq("company_id", companyId).neq("status", "annullato");
      // Senza dettagli salvati un ordine esce come ordine di materiali.
      q = tipo === "servizi"
        ? q.eq("document_details->>tipo", "servizi")
        : q.or("document_details->>tipo.is.null,document_details->>tipo.neq.servizi");
      return (await leggi<{ id: string; oda_number: string; issue_date: string | null; suppliers: { name: string } | null }>(
        q.order("issue_date", { ascending: false }).order("id").limit(QUANTI)))
        .map((o) => ({ id: o.id, nome: unisci(o.oda_number, o.suppliers?.name, dataIt(o.issue_date)) }));
    }
    case "richiesta":
      return (await leggi<{ rfq_number: string; created_at: string; supplier_rfq_suppliers: { id: string; suppliers: { name: string } | null }[] }>(
        db.from("supplier_rfqs").select("id, rfq_number, created_at, supplier_rfq_suppliers(id, suppliers(name))")
          .eq("company_id", companyId).order("created_at", { ascending: false }).order("id").limit(QUANTI)))
        .flatMap((r) => r.supplier_rfq_suppliers.map((f) => ({ id: f.id, nome: unisci(r.rfq_number, f.suppliers?.name, dataIt(r.created_at.slice(0, 10))) })))
        .slice(0, QUANTI);
    case "rendiconto_giorno":
    case "trasporti":
      return (await ultimiRendiconti(companyId)).filter((r) => soloViaggi(r) === (tipo === "trasporti")).slice(0, QUANTI)
        .map((r) => ({ id: r.id, nome: unisci(`n. ${r.numero}`, r.commessa, dataIt(r.data)) }));
    case "rendiconto_periodo": {
      const mesi = new Map<string, string>();
      for (const r of await ultimiRendiconti(companyId)) {
        const mese = r.data.slice(0, 7);
        if (!soloViaggi(r)) mesi.set(`${r.order_id}|${mese}`, unisci(r.commessa, meseIt(mese)));
      }
      return [...mesi].slice(0, QUANTI).map(([id, nome]) => ({ id, nome }));
    }
    case "rendiconto_appalto":
      return (await leggi<{ id: string; numero: number; periodo_dal: string; periodo_al: string; committente: { business_name: string | null; first_name: string | null; last_name: string | null } | null }>(
        db.from("appalto_sal").select("id, numero, periodo_dal, periodo_al, committente:profiles!appalto_sal_committente_id_fkey(business_name, first_name, last_name)")
          .eq("company_id", companyId).order("periodo_al", { ascending: false }).order("id").limit(QUANTI)))
        .map((s) => ({
          id: s.id,
          nome: unisci(`n. ${s.numero}`, s.committente?.business_name || [s.committente?.first_name, s.committente?.last_name].filter(Boolean).join(" "), `${dataIt(s.periodo_dal)}–${dataIt(s.periodo_al)}`),
        }));
    case "economia":
    case "rapportino":
    case "fine_lavori": {
      let q = db.from("campo_rapportini")
        .select("id, data_lavoro, ordine:orders!campo_rapportini_order_id_fkey(order_code, client_name, deleted_at)")
        .eq("company_id", companyId).is("annullato_at", null);
      if (tipo === "economia") q = q.eq("stato", "approvato");
      else if (tipo === "fine_lavori") q = q.eq("lavoro_completato", true);
      else q = q.or("lavoro_completato.is.null,lavoro_completato.eq.false");
      return (await leggi<{ id: string; data_lavoro: string; ordine: { order_code: string | null; client_name: string | null; deleted_at: string | null } | null }>(
        q.order("data_lavoro", { ascending: false }).order("id").limit(QUANTI)))
        .filter((r) => r.ordine && !r.ordine.deleted_at)
        .map((r) => ({ id: r.id, nome: unisci(dataIt(r.data_lavoro), r.ordine?.order_code, r.ordine?.client_name) }));
    }
  }
}

async function ordine(companyId: string, id: string): Promise<DocumentoOperativo> {
  const [{ documentoDaOrdineAcquisto }, { loadCatalogPages }] = await Promise.all([
    import("@/lib/documentiOperativi/daOrdineAcquisto"), import("@/lib/listino/loadCatalogPages"),
  ]);
  const [testata, righe] = await Promise.all([
    db.from("purchase_orders").select("*, suppliers(*), orders(order_code, work_address)").eq("company_id", companyId).eq("id", id).single(),
    loadCatalogPages<import("@/hooks/usePurchaseOrders").PurchaseOrderItem>((a, b) =>
      db.from("purchase_order_items").select("*").eq("company_id", companyId).eq("purchase_order_id", id).order("sort_order").order("id").range(a, b)),
  ]);
  if (testata.error || !testata.data) throw new Error("Documento non disponibile. Scegline un altro.");
  return documentoDaOrdineAcquisto(testata.data, righe);
}

async function richiesta(companyId: string, id: string): Promise<DocumentoOperativo> {
  const { documentoDaRichiestaOfferta } = await import("@/lib/documentiOperativi/daRichiestaOfferta");
  const { data: f, error } = await db.from("supplier_rfq_suppliers").select("*, suppliers(*)").eq("company_id", companyId).eq("id", id).single();
  if (error || !f) throw new Error("Documento non disponibile. Scegline un altro.");
  const [testata, righe] = await Promise.all([
    db.from("supplier_rfqs").select("*, orders(order_code, work_address)").eq("company_id", companyId).eq("id", f.rfq_id).single(),
    db.from("supplier_rfq_items").select("*").eq("rfq_id", f.rfq_id).order("posizione"),
  ]);
  if (testata.error || righe.error) throw new Error("Documento non disponibile. Scegline un altro.");
  return documentoDaRichiestaOfferta(testata.data, righe.data ?? [], f, f.suppliers ?? undefined);
}

async function periodo(companyId: string, chiave: string, raggruppamento: RaggruppamentoPeriodo): Promise<DocumentoOperativo> {
  const [orderId, mese] = chiave.split("|");
  const [{ elencoRendiconti }, { preparaRendicontoPeriodo }] = await Promise.all([
    import("@/lib/rendiconti/rendicontiGiornalieri"), import("@/lib/documentiOperativi/preparaRendicontoPeriodo"),
  ]);
  const delMese = (await elencoRendiconti(orderId)).filter((r) => r.data.startsWith(mese));
  return preparaRendicontoPeriodo(companyId, orderId, delMese, false, undefined, raggruppamento);
}

async function economia(companyId: string, id: string): Promise<DocumentoOperativo> {
  const [{ leggiRapportiniMese }, { preparaRapportoEconomia }, { leggiDestinatarioRapporto }] = await Promise.all([
    import("@/hooks/useRapportiniMese"), import("@/lib/documentiOperativi/preparaRapportoEconomia"), import("@/lib/documentiOperativi/destinatarioRapporto"),
  ]);
  const { data } = await db.from("campo_rapportini").select("data_lavoro").eq("company_id", companyId).eq("id", id).maybeSingle();
  const giorno = data?.data_lavoro as string | undefined;
  const rapportino = giorno
    ? (await leggiRapportiniMese(companyId, { da: giorno, a: giorno }, false)).find((r) => r.id === id) : undefined;
  if (!rapportino?.order_id) throw new Error("Documento non disponibile. Scegline un altro.");
  const orderId = rapportino.order_id;
  return preparaRapportoEconomia([rapportino], dataIt(giorno), async (r) => {
    // I prezzi di vendita li dà solo a chi può vederli: per gli altri il documento resta senza.
    const { data: quadro, error } = await db.rpc("rapportino_quadro_economico", { p_rapportino_id: r });
    return error ? null : quadro;
  }, undefined, () => leggiDestinatarioRapporto(companyId, orderId));
}

async function rapportino(companyId: string, id: string): Promise<ContenutoVero> {
  const [{ COLONNE_RAPPORTINO_CON_AUTORE }, { datiDelRapportino }] = await Promise.all([
    import("@/lib/campo/colonneRapportino"), import("../../../supabase/functions/genera-pdf-rapportino/dati"),
  ]);
  const { data: report, error } = await db.from("campo_rapportini")
    .select(`${COLONNE_RAPPORTINO_CON_AUTORE}, ordine:orders!campo_rapportini_order_id_fkey(order_code, description, client_name, work_address, indirizzo_lavori)`)
    .eq("company_id", companyId).eq("id", id).maybeSingle();
  if (error || !report) throw new Error("Documento non disponibile. Scegline un altro.");
  return { genere: "rapportino", report, attorno: await datiDelRapportino(supabase, supabase, report) };
}

export async function leggiDocumentoVero(
  azienda: { id: string; name: string }, tipo: TipoModelloPdf, id: string, raggruppamento: RaggruppamentoPeriodo,
): Promise<ContenutoVero> {
  if (tipo === "rapportino" || tipo === "fine_lavori") return rapportino(azienda.id, id);
  if (tipo === "rendiconto_appalto") {
    const { datiRendicontoAppalto } = await import("@/lib/appalto/documentoSal");
    return { genere: "appalto", dati: await datiRendicontoAppalto(azienda.id, azienda.name, id) };
  }
  const documento = tipo === "richiesta" ? await richiesta(azienda.id, id)
    : tipo === "economia" ? await economia(azienda.id, id)
    : tipo === "rendiconto_periodo" ? await periodo(azienda.id, id, raggruppamento)
    : tipo === "rendiconto_giorno" || tipo === "trasporti"
      ? await (await import("@/lib/documentiOperativi/preparaRendicontoGiornaliero")).preparaRendicontoGiornaliero(azienda.id, id)
      : await ordine(azienda.id, id);
  // Un viaggio senza tratta, o un mese di soli trasporti, si stampa con un altro modello: mostrarlo qui ingannerebbe.
  if (tipoModelloDocumento(documento) !== tipo) throw new Error("Questo documento segue un altro modello PDF. Scegline un altro.");
  return { genere: "operativo", documento };
}
