/**
 * Il preventivo classico non si modifica più nel vecchio editor (18/12/2026): «Modifica» lo porta nel
 * preventivatore del suo mestiere o, se non ce n'è uno, nel computo. Numero, stato, date d'invio e voci
 * restano: la riga di `quotes` diventa il documento di firma del progetto (`source` = «modulo:<chiave>:<id>»).
 *
 * Il progetto prende lo stesso id del preventivo, quindi riprovare dopo un guasto non crea doppioni.
 * Se gli importi non si riproducono al centesimo si lancia ImportiNonRiproducibili e non si scrive niente.
 */
import { supabase } from "@/integrations/supabase/client";
import { calcTotaliComputo } from "@/lib/bagni/calcoli";
import { arrotondaDecimale, type BozzaComputo } from "@/lib/computo/editorNativo";
import { ConflittoComputoCloud, leggiComputoCloud, salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { idComputoNativo, percorsoComputoNativo } from "@/lib/computo/percorsiComputo";
import { eRigaDiModulo, getModuleQuote, moduleSourceTag, preventivoDelModulo } from "@/lib/moduli/quoteBridge";
import { tornaInBozzaSeModificato } from "@/lib/quoteStatus";
import { normalizzaStatoPreventivo } from "../../../supabase/functions/_shared/statoPreventivo";
import type { PianoPagamento } from "@/lib/preventivi/pianoPagamento";
import { pianoPerComputo, pianoPerMestiere } from "./pagamentiDalClassico";
import { CAMPI_STORICO, daStorico, ImportiNonRiproducibili, type RigaStorica, type TestataStorica } from "./copiaInComputo";

export const MESTIERI = [
  { chiave: "bagni", prefisso: "bgn", flag: "modulo_bagni_attivo", tipo: /^bagn/, origine: true },
  { chiave: "tetti", prefisso: "tet", flag: "modulo_tetti_attivo", tipo: /^(tett|rifacimento_tett|copertur)/, origine: false },
  { chiave: "pav", prefisso: "pav", flag: "modulo_pavimenti_attivo", tipo: /^paviment/, origine: true },
  { chiave: "rst", prefisso: "rst", flag: "modulo_ristrutturazione_attivo", tipo: /^ristruttur/, origine: true },
  { chiave: "clm", prefisso: "clm", flag: "modulo_climatizzazione_attivo", tipo: /^climatizz/, origine: true },
  { chiave: "ele", prefisso: "ele", flag: "modulo_elettrico_attivo", tipo: /^(elettric|impianto_elettric)/, origine: true },
  { chiave: "idr", prefisso: "idr", flag: "modulo_termoidraulico_attivo", tipo: /^(idraulic|termoidraulic|impianto_idraulic)/, origine: true },
  { chiave: "pis", prefisso: "pis", flag: "modulo_piscine_attivo", tipo: /^piscin/, origine: true },
] as const;
export type Mestiere = (typeof MESTIERI)[number];

/** Il preventivatore del mestiere, dal tipo di lavoro scritto sul preventivo e tra quelli accesi per l'azienda. */
export function mestiereDelPreventivo(tipoLavoro: string | null | undefined, attivo: (flag: string) => boolean): Mestiere | null {
  const tipo = (tipoLavoro ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  const trovato = tipo ? MESTIERI.find((m) => m.tipo.test(tipo)) : undefined;
  return trovato && attivo(trovato.flag) ? trovato : null;
}

type Testata = TestataStorica & {
  source: string | null; status: string; updated_at: string; tipo_lavoro: string | null; opportunity_id: string | null;
  payment_phases: unknown; payment_method: string | null; ritenuta_garanzia: unknown;
};
type Riga = RigaStorica & { item_type: string | null; prezzo_acquisto: number | null };

/** Le voci nel formato dei preventivatori; null se lì il totale non torna (sconto a importo, voci in detrazione). */
export function vociPerMestiere(q: Testata, righe: Riga[]) {
  // Più aliquote, o nessuna voce: il preventivatore del mestiere non le sa scrivere, il computo sì.
  const aliquote = new Set(righe.filter((r) => r.line_total).map((r) => r.vat_rate));
  const iva = [...aliquote][0] ?? righe[0]?.vat_rate ?? 22;
  if ((!righe.length && q.total) || aliquote.size > 1 || (q.discount_amount && !q.discount_percent) || righe.some((r) => (r.quantity ?? 0) < 0 || (r.unit_price ?? 0) < 0)) return null;
  const voci = righe.map((r, ordine) => {
    const manodopera = ["manodopera", "labor"].includes(String(r.item_type));
    const costo = Number(r.prezzo_acquisto ?? 0);
    return {
      analisi_riga_id: crypto.randomUUID(), progetto_id: q.id, company_id: q.company_id,
      capitolo_nome: manodopera ? "Manodopera" : "Forniture", descrizione: (r.name || r.description || "").trim(),
      descrizione_estesa: r.name ? r.description : null, unita_misura: r.unit_of_measure,
      quantita: r.quantity, prezzo_unitario: r.unit_price, sconto_pct: r.discount_percent ?? 0, importo: r.line_total,
      costo_materiali: manodopera ? 0 : costo, costo_manodopera: manodopera ? costo : 0,
      margine_eur: costo ? arrotondaDecimale((r.line_total ?? 0) - costo * (r.quantity ?? 0)) : 0,
      margine_pct: costo && r.line_total ? ((r.line_total - costo * (r.quantity ?? 0)) / r.line_total) * 100 : 0,
      opzionale: !!r.is_optional, ordine,
    };
  });
  const prezzoManuale = q.prezzo_manuale ?? null;
  const t = calcTotaliComputo(voci as unknown as Parameters<typeof calcTotaliComputo>[0], {
    sconto_pct: q.discount_percent ?? 0, iva_pct: iva, prezzo_manuale: prezzoManuale,
  });
  return arrotondaDecimale(t.totale) === arrotondaDecimale(q.total ?? 0)
    ? { voci, iva, totali: { totale_imponibile: t.imponibile, totale: t.totale }, prezzoManuale } : null;
}

// Le tabelle dei mestieri si scelgono dal prefisso: i tipi generati non lo esprimono.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any;

async function scriviNelMestiere(m: Mestiere, q: Testata, piano: PianoPagamento | null, pronto: NonNullable<ReturnType<typeof vociPerMestiere>>): Promise<string> {
  const tabella = `${m.prefisso}_progetti`;
  const { data: gia, error: erroreLettura } = await db().from(tabella).select("id").eq("company_id", q.company_id).eq("id", q.id).maybeSingle();
  if (erroreLettura) throw new Error(erroreLettura.message);
  // WhatsApp e le copie fatte a mano possono averne già creato uno da questo preventivo.
  let copia: { id: string; totale: number | null } | null = null;
  if (!gia && m.origine) {
    const { data, error } = await db().from(tabella).select("id,totale").eq("company_id", q.company_id).eq("origine_quote_id", q.id).maybeSingle();
    if (error) throw new Error(error.message);
    copia = data;
  }
  // Uguale e ancora senza un'offerta sua: è lui, e si continua lì invece di farne un doppione.
  if (copia && arrotondaDecimale(copia.totale ?? 0) === arrotondaDecimale(q.total ?? 0) && !(await getModuleQuote(q.company_id, m.chiave, copia.id))) {
    const { data, error } = await db().from(tabella).update({ code: q.quote_number, ...(piano ? { piano_pagamento: piano } : {}) })
      .eq("company_id", q.company_id).eq("id", copia.id).is("deleted_at", null).select("id");
    if (error) throw new Error(error.message);
    if (data?.length) return copia.id;
  }
  if (!gia) {
    const azienda = q.client_tipo === "azienda" || q.client_tipo === "pa";
    const { error } = await db().from(tabella).insert({
      id: q.id, company_id: q.company_id, code: q.quote_number, stato: "bozza",
      cliente_nome: q.client_name, cliente_email: q.client_email, cliente_telefono: q.client_phone,
      cliente_tipo: azienda ? q.client_tipo : "privato", cliente_ragione_sociale: azienda ? q.client_company || q.client_name : null,
      cliente_codice_fiscale: q.client_fiscal_code, cliente_partita_iva: q.client_vat_number, cliente_id: q.contact_id,
      opportunita_id: q.opportunity_id, cantiere_indirizzo: q.indirizzo_lavori, iva_pct: pronto.iva,
      sconto_pct: q.discount_percent ?? 0, prezzo_manuale: pronto.prezzoManuale, condizioni_testo: q.terms_and_conditions || null,
      note: q.title, piano_pagamento: piano, ...pronto.totali, ...(m.origine && !copia ? { origine_quote_id: q.id, origine_quote_revision: q.updated_at } : {}),
    });
    if (error) throw new Error(error.message);
  }
  if (!pronto.voci.length) return q.id;
  const { error } = await db().rpc("computo_salva_atomico", {
    p_prefisso: m.prefisso, p_progetto_id: q.id, p_righe: pronto.voci, p_totali: pronto.totali,
  });
  if (error) throw new Error(error.message);
  return q.id;
}

async function scriviNelComputo(q: Testata, bozza: BozzaComputo) {
  if (await leggiComputoCloud(q.company_id, q.id)) return;
  try {
    await salvaComputoCloud(q.company_id, q.id, "", { ...bozza, titolo: (q.title || "Preventivo").slice(0, 160), numero: (q.quote_number ?? "").slice(0, 80) }, 0);
  } catch (e) {
    // Un'altra scheda l'ha appena creato: è lo stesso preventivo.
    if (!(e instanceof ConflittoComputoCloud)) throw e;
  }
}

const inCorso = new Map<string, Promise<Apertura>>();
export type Apertura = { percorso: string; pagamentiDaRifare: boolean };

/** Dove si modifica questo preventivo. La prima volta lo porta nel preventivatore nuovo, poi dà solo l'indirizzo. */
export function apriNelPreventivatore(id: string, azienda: string, attivo: (flag: string) => boolean): Promise<Apertura> {
  const chiave = `${azienda}/${id}`;
  const gia = inCorso.get(chiave);
  if (gia) return gia;
  const lavoro = apri(id, azienda, attivo).finally(() => inCorso.delete(chiave));
  inCorso.set(chiave, lavoro);
  return lavoro;
}

async function apri(id: string, azienda: string, attivo: (flag: string) => boolean): Promise<Apertura> {
  const { data, error } = await db().from("quotes")
    .select(`source,status,updated_at,tipo_lavoro,opportunity_id,payment_phases,payment_method,ritenuta_garanzia,${CAMPI_STORICO.replace("line_total)", "line_total,item_type,prezzo_acquisto)")}`)
    .eq("company_id", azienda).eq("id", id).is("deleted_at", null)
    .order("sort_order", { referencedTable: "quote_items" }).single();
  if (error || !data || data.conteggio[0]?.count !== data.quote_items.length) throw new Error("Impossibile leggere il preventivo completo.");
  const q = data as Testata;
  const righe = data.quote_items as Riga[];

  if (eRigaDiModulo(q.source)) {
    const computo = idComputoNativo(q.source);
    const percorso = computo ? percorsoComputoNativo(computo) : preventivoDelModulo(q.source)?.href;
    if (!percorso) throw new ImportiNonRiproducibili();
    return { percorso, pagamentiDaRifare: false };
  }
  const stato = normalizzaStatoPreventivo(q.status);
  if (stato !== "bozza" && !tornaInBozzaSeModificato(stato)) {
    throw new Error("Questo preventivo è già stato accettato o chiuso: per cambiarlo crea una nuova revisione.");
  }

  // Nato da un sopralluogo, da una pianta o dalla scheda di un contatto: il cliente è solo collegato, qui si scrive.
  if (!q.client_name && q.contact_id) {
    const { data: c } = await db().from("marketing_contacts").select("first_name,last_name,email,phone,company_name,fiscal_code,vat_number")
      .eq("company_id", azienda).eq("id", q.contact_id).maybeSingle();
    if (c) {
      q.client_name = [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company_name || null;
      q.client_email ||= c.email; q.client_phone ||= c.phone; q.client_company ||= c.company_name;
      q.client_fiscal_code ||= c.fiscal_code; q.client_vat_number ||= c.vat_number;
      if (!q.client_tipo && c.vat_number) q.client_tipo = "azienda";
    }
  }

  // La verifica al centesimo viene prima di ogni scrittura.
  const bozza = daStorico(q, righe);
  const mestiere = mestiereDelPreventivo(q.tipo_lavoro, attivo);
  const pronto = mestiere ? vociPerMestiere(q, righe) : null;
  const ciSonoRate = Array.isArray(q.payment_phases) && q.payment_phases.length > 0;
  const piano = mestiere && pronto
    ? pianoPerMestiere(q.payment_phases, q.total ?? 0, q.ritenuta_garanzia, q.payment_method)
    : null;
  const pianoComputo = mestiere && pronto ? null : pianoPerComputo(q.payment_phases, q.total ?? 0, q.ritenuta_garanzia);
  let progetto = q.id;
  if (mestiere && pronto) progetto = await scriviNelMestiere(mestiere, q, piano, pronto);
  else await scriviNelComputo(q, { ...bozza, opportunitaId: q.opportunity_id ?? "", pagamenti: q.payment_method ?? "", ...(pianoComputo ? { pianoPagamenti: pianoComputo } : {}) });

  const tag = moduleSourceTag(mestiere && pronto ? mestiere.chiave : "computo", progetto);

  // Un rifiutato riparte da bozza, altrimenti non si può rimandare. Inviato e scaduto restano com'erano.
  const { data: collegato, error: erroreCollegamento } = await db().from("quotes")
    .update({ source: tag, ...(stato === "rifiutata" ? { status: "bozza" } : {}) })
    .eq("company_id", azienda).eq("id", id).eq("updated_at", q.updated_at).select("id");
  if (erroreCollegamento) throw new Error(erroreCollegamento.message);
  if (!collegato?.length) throw new Error("Il preventivo è cambiato mentre lo aprivo: riprova.");
  return {
    percorso: mestiere && pronto ? preventivoDelModulo(tag)!.href : percorsoComputoNativo(q.id),
    pagamentiDaRifare: ciSonoRate && !piano && !pianoComputo,
  };
}
