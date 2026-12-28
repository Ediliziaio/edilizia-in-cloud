/**
 * Cosa sa il popup di un preventivo dell'elenco oltre alla riga (22/12/2026).
 *
 * Il preventivo classico vive in `quotes`. Un preventivatore (serramenti, bagni…) ha il suo progetto
 * `<chiave>_progetti`, e una riga `quotes` «ombra» solo da quando viene preparato per l'invio: prima
 * di allora il popup non sapeva niente di costi, note, opportunità e commessa. Qui si legge il
 * progetto, e i costi delle voci dove il progetto non li tiene.
 */
import { rigaDiConguaglio, righeDelComputo } from "@/lib/preventivi/costiDaRighe";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PreventivoTipo, UnifiedRow } from "./UnifiedPreventiviList";

// I progetti dei moduli hanno generazioni di tipi diverse: si leggono con colonne esplicite.
const db = supabase as unknown as SupabaseClient;
const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

type Progetto = {
  tabella: string;
  colonne: string;
  /** Dove sta la nota interna (il fotovoltaico non ne ha). */
  nota?: string;
  opportunita: string;
  /** Dove sta l'indirizzo dei lavori, e il sopralluogo da cui è nato (se il modulo lo tiene). */
  indirizzo: string;
  sopralluogo?: string;
  /** Tabella delle voci con costo materiali e manodopera, per i moduli edili. */
  voci?: string;
};

const PROGETTI: Partial<Record<PreventivoTipo, Progetto>> = {
  serramenti: { tabella: "sr_progetti", colonne: "id,created_at,firmato_il,note_interne,opportunita_id,ordine_id,cliente_id,cantiere_indirizzo,sopralluogo_id", nota: "note_interne", opportunita: "opportunita_id", indirizzo: "cantiere_indirizzo", sopralluogo: "sopralluogo_id" },
  fotovoltaico: { tabella: "fv_progetti", colonne: "id,created_at,firmato_il,opportunita_crm_id,ordine_id,costo_totale_netto,margine_eur,margine_pct,cliente_id,indirizzo,firma_modo,firmato_da,contratto_firmato", opportunita: "opportunita_crm_id", indirizzo: "indirizzo" },
  ...Object.fromEntries(
    (
      [
        ["ristrutturazione", "rst"], ["bagni", "bgn"], ["tetti", "tet"], ["climatizzazione", "clm"],
        ["elettrico", "ele"], ["termoidraulico", "idr"], ["pavimenti", "pav"], ["piscine", "pis"],
      ] as const
    ).map(([tipo, k]) => [
      tipo,
      { tabella: `${k}_progetti`, colonne: `id,created_at,note,opportunita_id,ordine_id,totale_imponibile,cliente_id,cantiere_indirizzo${k === "bgn" ? ",survey_id" : ""}`, nota: "note", opportunita: "opportunita_id", indirizzo: "cantiere_indirizzo", sopralluogo: k === "bgn" ? "survey_id" : undefined, voci: `${k}_computo_voci` },
    ]),
  ),
};

export type DatiProgetto = {
  creato: string | null;
  firmatoIl: string | null;
  /** Solo il fotovoltaico tiene la firma nel progetto: gli altri nel documento del cliente. */
  firma: { firma_modo: string | null; signed_at: string | null; signed_by_name: string | null; contratto_firmato: unknown };
  nota: string | null;
  /** Colonna della nota, se si può scrivere dal popup. */
  colonnaNota: string | null;
  tabella: string;
  opportunitaId: string | null;
  ordineId: string | null;
  /** Chi è stato scelto nel preventivo: un contatto del CRM o un cliente dell'anagrafica. */
  clienteId: string | null;
  indirizzo: string | null;
  sopralluogoId: string | null;
  /** Costo interno: dal progetto (fotovoltaico) o somma delle voci (moduli edili). `null` = non si sa. */
  costo: number | null;
  /** Imponibile su cui si calcola il margine, se diverso dal totale IVA inclusa. */
  imponibile: number | null;
  marginePct: number | null;
  /** Voci (non opzionali) senza nessun costo scritto: il costo è parziale. */
  vociSenzaCosto: number;
};

export function useDatiProgetto(r: UnifiedRow, company: string, abilitato: boolean, conCosti: boolean) {
  const conf = PROGETTI[r.tipo];
  return useQuery({
    queryKey: ["hub-progetto", company, r.tipo, r.id, conCosti],
    enabled: abilitato && !!company && !!conf,
    retry: false,
    queryFn: async (): Promise<DatiProgetto> => {
      const c = conf!;
      let vociSenzaCosto = 0;
      const { data, error } = await db.from(c.tabella).select(conCosti ? c.colonne : c.colonne.replace(/,(costo_totale_netto|margine_eur|margine_pct)\b/g, "")).eq("company_id", company).eq("id", r.id).maybeSingle();
      if (error) throw error;
      const p = (data ?? {}) as Record<string, unknown>;
      let costo = num(p.costo_totale_netto) || null;
      if (conCosti && c.voci) {
        const { data: voci, error: errVoci } = await db
          .from(c.voci)
          .select("quantita,costo_materiali,costo_manodopera,opzionale")
          .eq("company_id", company)
          .eq("progetto_id", r.id);
        if (errVoci) throw errVoci;
        // Le voci opzionali non sono nel totale. I costi hanno 0 come valore di partenza: una voce a zero
        // non dice che costa zero, dice che nessuno l'ha scritto. Senza nessun costo scritto il costo non si sa.
        const righe = ((voci ?? []) as Array<Record<string, unknown>>).filter((v) => !v.opzionale);
        const unitario = (v: Record<string, unknown>) => (num(v.costo_materiali) ?? 0) + (num(v.costo_manodopera) ?? 0);
        const conCosto = righe.filter((v) => unitario(v) > 0);
        costo = conCosto.length ? conCosto.reduce((s, v) => s + unitario(v) * (num(v.quantita) ?? 1), 0) : null;
        vociSenzaCosto = righe.length - conCosto.length;
      }
      const imponibile = num(p.totale_imponibile);
      const marginePct =
        // Solo il fotovoltaico lo salva, come frazione: 0,124 vuol dire 12,4%.
        (num(p.margine_pct) != null ? Math.round(num(p.margine_pct)! * 1000) / 10 : null) ?? (costo != null && imponibile ? Math.round(((imponibile - costo) / imponibile) * 1000) / 10 : null);
      return {
        creato: (p.created_at as string) ?? null,
        firmatoIl: (p.firmato_il as string) ?? null,
        firma: {
          firma_modo: (p.firma_modo as string) ?? null, signed_at: (p.firmato_il as string) ?? null,
          signed_by_name: (p.firmato_da as string) ?? null, contratto_firmato: p.contratto_firmato ?? null,
        },
        nota: c.nota ? ((p[c.nota] as string) ?? null) : null,
        colonnaNota: c.nota ?? null,
        tabella: c.tabella,
        opportunitaId: (p[c.opportunita] as string) ?? null,
        ordineId: (p.ordine_id as string) ?? null,
        clienteId: (p.cliente_id as string) ?? null,
        indirizzo: (p[c.indirizzo] as string)?.trim() || null,
        sopralluogoId: c.sopralluogo ? ((p[c.sopralluogo] as string) ?? null) : null,
        costo: conCosti ? costo : null,
        imponibile,
        marginePct: conCosti ? marginePct : null,
        vociSenzaCosto: conCosti ? vociSenzaCosto : 0,
      };
    },
  });
}

export type RigaCosto = { quantity: number | null; prezzo_acquisto: number | null; is_optional: boolean | null; description: string | null };

/**
 * Il costo di un preventivo nato da un computo, dalle sue righe (28/12/2026): la testata ha solo lo 0 di partenza e il
 * popup scriveva «0,00 €» anche coi costi inseriti. Senza nessun costo scritto il costo non si sa; se ne manca
 * qualcuno è parziale, e il margine non si dice.
 */
export function costoDalleRighe(righe: RigaCosto[], imponibile: number | null) {
  // Sconto e arrotondamento per aliquota (`conguagliPerAliquota`) sono righe del prezzo: un costo non l'hanno.
  const vere = righe.filter((v) => !v.is_optional && !rigaDiConguaglio(v));
  // Una voce ancora da quantificare ha un costo che non si può contare.
  const conCosto = vere.filter((v) => Number(v.prezzo_acquisto) > 0 && Number(v.quantity));
  if (!conCosto.length) return { costo: null, vociSenzaCosto: vere.length, marginePct: null };
  const costo = Math.round(conCosto.reduce((s, v) => s + Number(v.prezzo_acquisto) * (Number(v.quantity) || 0), 0) * 100) / 100;
  const vociSenzaCosto = vere.length - conCosto.length;
  return { costo, vociSenzaCosto, marginePct: imponibile && !vociSenzaCosto ? Math.round(((imponibile - costo) / imponibile) * 1000) / 10 : null };
}

type CostoVoci = ReturnType<typeof costoDalleRighe>;

/** Preventivo classico: lo stesso conto dell'editor, con sconto, prezzo a mano e spese generali. */
async function costoDelClassico(company: string, quoteId: string): Promise<CostoVoci> {
  const [{ calcolaTotaliPreventivo }, { leggiProgressione }, testata, righe, impostazioni] = await Promise.all([
    import("@/hooks/usePreventivoCosti"), import("@/lib/preventivi/progressioneVoce"),
    db.from("quotes").select("discount_percent,prezzo_manuale").eq("company_id", company).eq("id", quoteId).maybeSingle(),
    db.from("quote_items").select("id,quantity,unit_price,discount_percent,vat_rate,prezzo_acquisto,is_optional,item_category,progressione_dati")
      .eq("company_id", company).eq("quote_id", quoteId),
    db.from("preventivo_impostazioni").select("overhead_percentuale").eq("company_id", company).maybeSingle(),
  ]);
  const errore = testata.error ?? righe.error ?? impostazioni.error;
  if (errore) throw errore;
  const voci = ((righe.data ?? []) as unknown as Array<Parameters<typeof calcolaTotaliPreventivo>[0][number] & { progressione_dati?: unknown }>)
    .map((v) => ({ ...v, progressione_dati: leggiProgressione(v.progressione_dati) ?? null }));
  const tot = calcolaTotaliPreventivo(voci, num(impostazioni.data?.overhead_percentuale) ?? 0, num(testata.data?.discount_percent) ?? 0, num(testata.data?.prezzo_manuale));
  return {
    costo: tot.costo_totale || null, vociSenzaCosto: tot.righe_senza_costo,
    marginePct: tot.costi_completi && tot.subtotale_netto > 0 ? Math.round(tot.margine_totale_pct * 10) / 10 : null,
  };
}

/** Un computo mai inviato non ha ancora righe: i costi stanno nella sua bozza, nel gestionale o solo su questo computer. */
async function costoDellaBozza(company: string, id: string, utente: string | undefined): Promise<CostoVoci> {
  const [{ leggiComputoCloud }, { elencaComputiPreventivo }, { economiaAnalisiComputo }, { moltiplicatoreProgressivo }] = await Promise.all([
    import("@/lib/computo/cloudComputo"), import("@/lib/computo/editorNativo"), import("@/lib/preventivi/analisiCostiEditor"), import("@/lib/preventivi/progressioneVoce"),
  ]);
  const cloud = await leggiComputoCloud(company, id);
  const bozza = cloud?.bozza ?? (utente ? elencaComputiPreventivo(localStorage, company, utente).find((c) => c.id === id)?.bozza : undefined);
  if (!bozza) return { costo: null, vociSenzaCosto: 0, marginePct: null };
  const { voci, imponibile } = economiaAnalisiComputo(bozza);
  return costoDalleRighe(voci.filter((v) => v.inclusa).map((v) => ({
    // A corpo il costo vale una volta sola, qualunque sia la quantità.
    quantity: moltiplicatoreProgressivo(v.quantita, v.basePrezzo, v.detrazione), prezzo_acquisto: v.costoUnitario, is_optional: false, description: null as null,
  })), imponibile);
}

/** Il costo dalle voci, quando la testata del preventivo non ce l'ha: classici e computi, anche mai inviati. */
export function useCostoDalleVoci(company: string, r: Pick<UnifiedRow, "id" | "tipo">, quote: { id: string; subtotal: number | null } | null | undefined, utente: string | undefined, abilitato: boolean) {
  return useQuery({
    queryKey: ["hub-costo-voci", company, r.tipo, r.id, quote?.id, quote?.subtotal, utente],
    enabled: !!abilitato && !!company && (r.tipo === "computo" || (r.tipo === "classico" && !!quote)),
    // Si possono cambiare i soli costi: l'imponibile, che è nella chiave, resta lo stesso.
    staleTime: 0,
    retry: false,
    queryFn: async (): Promise<CostoVoci> => {
      if (r.tipo === "classico") return costoDelClassico(company, r.id);
      if (!quote) return costoDellaBozza(company, r.id, utente);
      const { data, error } = await db.from("quote_items").select("name,unit_of_measure,quantity,prezzo_acquisto,is_optional,description")
        .eq("company_id", company).eq("quote_id", quote.id);
      if (error) throw error;
      const righe = await righeDelComputo(db, company, r.id, (data ?? []) as unknown as Array<RigaCosto & { name: string | null; unit_of_measure: string | null }>);
      return costoDalleRighe(righe, quote.subtotal);
    },
  });
}

/** Il computo tiene cliente, opportunità e cantiere nella sua bozza. Una bozza solo su questo computer non ne ha qui. */
export function useCollegamentiComputo(company: string, id: string, abilitato: boolean) {
  return useQuery({
    queryKey: ["hub-computo", company, id],
    enabled: abilitato && !!company,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.from("computo_preventivo_drafts")
        .select("contatto:payload->>clienteId,cliente:payload->>clienteAnagraficaId,opportunita:payload->>opportunitaId,indirizzo:payload->>cantiere_indirizzo")
        .eq("company_id", company).eq("id", id).maybeSingle();
      if (error) throw error;
      return data as { contatto: string | null; cliente: string | null; opportunita: string | null; indirizzo: string | null } | null;
    },
  });
}

export type Collegamenti = {
  contatto: { id: string; nome: string; telefono: string | null; email: string | null } | null;
  cliente: { id: string; nome: string; telefono: string | null; email: string | null } | null;
  opportunita: {
    id: string; nome: string; fase: string | null; valore: number | null; prossima: string | null;
    /** Il contatto dell'opportunità: gli appunti vanno su questo, non su quello del preventivo. */
    contattoId: string | null; pipelineId: string | null;
  } | null;
  sopralluoghi: { id: string; codice: string | null }[];
};

/** Persona e azienda insieme, quando ci sono tutte e due: «Giulia Fabbri · Abitare Progetti Srl». */
const nomeScheda = (azienda: unknown, nome: unknown, cognome: unknown) =>
  [...new Set([[nome, cognome].map((v) => String(v ?? "").trim()).filter(Boolean).join(" "), String(azienda ?? "").trim()])].filter(Boolean).join(" · ");

/**
 * Le schede a cui il preventivo è collegato, coi loro nomi (22/12/2026). `chi` può essere un contatto o un
 * cliente: i preventivatori tengono un solo `cliente_id` per entrambi. Quello che chi guarda non può leggere,
 * o che non esiste più, resta vuoto: il popup non mostra un collegamento che porta a una pagina vuota.
 */
export function useSchedeCollegate(company: string, ids: { chi: string[]; opportunita: string | null; sopralluogo: string | null }, abilitato: boolean) {
  return useQuery({
    queryKey: ["hub-schede", company, ids],
    enabled: abilitato && !!company && (ids.chi.length > 0 || !!ids.opportunita || !!ids.sopralluogo),
    retry: false,
    queryFn: async (): Promise<Collegamenti> => {
      const riga = async (tabella: string, colonne: string, id: string[]) => {
        if (!id.length) return null;
        const { data, error } = await db.from(tabella).select(colonne).eq("company_id", company).is("deleted_at", null).in("id", id).limit(1).maybeSingle();
        if (error) throw error;
        return data as unknown as Record<string, unknown> | null;
      };
      const sopralluoghi = async () => {
        const filtri = [ids.sopralluogo && `id.eq.${ids.sopralluogo}`, ids.opportunita && `opportunity_id.eq.${ids.opportunita}`].filter(Boolean);
        if (!filtri.length) return [];
        const { data } = await db.from("surveys").select("id,code").eq("company_id", company).or(filtri.join(",")).order("updated_at", { ascending: false }).limit(3);
        return ((data ?? []) as Array<{ id: string; code: string | null }>).map((x) => ({ id: x.id, codice: x.code }));
      };
      const o = await riga("marketing_opportunities", "id,name,value,contact_id,pipeline_id,next_action,stage:marketing_pipeline_stages(name)", ids.opportunita ? [ids.opportunita] : []);
      // Senza un contatto scelto nel preventivo vale quello dell'opportunità.
      const chi = ids.chi.length ? ids.chi : o?.contact_id ? [String(o.contact_id)] : [];
      const [c, p, s] = await Promise.all([
        riga("marketing_contacts", "id,first_name,last_name,company_name,phone,email,customer_profile_id", chi),
        riga("profiles", "id,first_name,last_name,business_name,phone,email", chi),
        sopralluoghi(),
      ]);
      const cliente = p ?? (c?.customer_profile_id ? await riga("profiles", "id,first_name,last_name,business_name,phone,email", [String(c.customer_profile_id)]) : null);
      const scheda = (x: Record<string, unknown> | null, azienda: string) =>
        x && { id: String(x.id), nome: nomeScheda(x[azienda], x.first_name, x.last_name), telefono: (x.phone as string) || null, email: (x.email as string) || null };
      return {
        contatto: scheda(c, "company_name"),
        cliente: scheda(cliente, "business_name"),
        opportunita: o && {
          id: String(o.id), nome: String(o.name ?? ""), fase: (o.stage as { name?: string } | null)?.name ?? null,
          valore: o.value == null ? null : Number(o.value), prossima: (o.next_action as string) || null,
          contattoId: (o.contact_id as string) || null, pipelineId: (o.pipeline_id as string) || null,
        },
        sopralluoghi: s,
      };
    },
  });
}

/** La commessa nata da un preventivo classico (o dalla sua riga ombra). Se è nel cestino lo si dice: non è «nessuna». */
export function useCommessaDelPreventivo(company: string, quoteId: string | undefined) {
  return useQuery({
    // «Crea commessa» del computo tiene sotto le stesse prime tre voci solo l'id: la chiave non può essere la stessa.
    queryKey: ["hub-commessa", company, quoteId, "stato"],
    enabled: !!company && !!quoteId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id,order_code,deleted_at")
        .eq("company_id", company)
        .eq("quote_id", quoteId!)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data && { id: data.id, codice: data.order_code, nelCestino: !!data.deleted_at };
    },
  });
}

/** Salva la nota interna dove la tiene il preventivo: `quotes.internal_notes` o la colonna del progetto. */
export async function salvaNotaInterna(company: string, dove: { tabella: string; colonna: string; id: string }, testo: string) {
  const valore = testo.trim() ? testo : null;
  const { data, error } = await db
    .from(dove.tabella)
    .update({ [dove.colonna]: valore })
    .eq("company_id", company)
    .eq("id", dove.id)
    .select("id");
  if (error) throw error;
  if (data?.length !== 1) throw new Error("Nota non salvata: il preventivo non è più disponibile o non hai i permessi.");
}
