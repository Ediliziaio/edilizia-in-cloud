import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import {OriginaleEstero} from "./OriginaleEstero";
import { verificaPianoRicevuta } from "@/lib/fatturazione/verificaPianoRicevuta";
import { StatoFatturaChip, type ChipStato } from "./StatoFatturaChip";
import { useSaldiRicevute } from "@/hooks/useSaldiRicevute";
import { saldoRicevutaConfermato, conflittoPagamento, etichettaPagamento } from "@/lib/fatturazione/saldoDocumento";
import { PagaRataDialog, type RataDaPagare } from "../scadenzario/PagaRataDialog";
import { ScadenzaAMano } from "./ScadenzaAMano";
import { statoConsentePagamentoRata } from "@/lib/fatturazione/rateFornitoriScadenzario";
import { percorsoDocumentoGenerale, useAspettoOperativo } from "@/components/orders/generali/design/ContestoOperativo";
import { DocumentiInPopupSeServe } from "@/components/orders/DocumentiInPopup";
import { nonSiPaga } from "@/lib/fatturazione/noteDiCredito";
import { etichettaModalitaPagamento, pagamentoDaMostrare } from "@/lib/fatturazione/pagamentoFatturaRicevuta";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useApriRicevuta, useLetturaRicevuta, useLettoriRicevute } from "@/hooks/useLetturaRicevuta";
import { ricevutaDaLeggere } from "@/lib/fatturazione/letturaRicevuta";
import { AlertTriangle, ArrowLeftRight, Download, FileText, Link2, PackageCheck, Receipt, Sparkles } from "lucide-react";
import { ConfrontoFatturaDialog } from "./ConfrontoFatturaDialog";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent, SheetContentOperativo as SheetContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { VerificaFatturaPill } from "@/components/fatturazione/VerificaFatturaPill";
import { AbbinaPagamentoSegnato } from "@/components/fatturazione/AbbinaPagamentoSegnato";
import { PagamentoRicevutaCella, TogliSaldoRicevuta, isNotaCreditoRicevuta } from "@/components/fatturazione/PagamentoRicevuta";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { useContabilizzaPerPagare } from "@/hooks/useContabilizzaPerPagare";
import { fatturaVerificata, quoteDelCosto, quotaMagazzinoDelCosto } from "@/lib/fatturazione/ripartizioneFattura";
import { usePermissions } from "@/hooks/usePermissions";
import { CollegamentiFattura } from "@/components/fatturazione/CollegamentiFattura";
import { CollegaRicezioneAutonomaFattura } from "@/components/fatturazione/CollegaRicezioneAutonomaFattura";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { NoteInterneFattura } from "@/components/fatturazione/NoteInterneFattura";
import { DisfaRegistrazione } from "@/components/fatturazione/DisfaRegistrazione";
import { OrdineCitatoProposta } from "@/components/fatturazione/OrdineCitatoProposta";
import { CollegaFatturaCommesseDialog } from "./CollegaFatturaCommesseDialog";
import { ContoDiCosto } from "@/components/fatturazione/ContoDiCosto";
import { ContoRigaMenu, ProposteContiRighe, useContiRighe } from "@/components/fatturazione/ContoPerRiga";
import { CespiteDaRiga, useCespitiDellaFattura } from "@/components/contabilita/CespiteDaRiga";
import { rigaPuoEssereCespite } from "@/lib/fatturazione/contoPerRiga";
import {
  etichettaAliquota,
  nomeNatura,
  nomeTipoDocumento,
  riepilogoIvaLeggibile,
  righeLeggibili,
} from "@/lib/fatturazione/riepilogoRicevuta";
import { INFO_TIPO_FORNITORE, isTipoFornitore } from "@/lib/fornitori/tipiFornitore";
import { leggiFattureXmlStampabili, riferimentiRigaXml } from "@/lib/fatturazione/fatturaXmlTabellare";
import { AltriDatiXmlRicevuta, CampiXmlRicevuta, RiferimentiXmlRicevuta, RigheXmlAggiuntiveRicevuta } from "./DatiXmlRicevuta";
import { leggiXmlRicevuta, scaricaOriginaleRicevuta } from "@/lib/fatturazione/originaleRicevuta";
import { fatturaRicevutaHtml, type FatturaRicevutaVista } from "@/lib/fatturazione/fatturaRicevutaHtml";
import { FatturaRicevutaCompletaDialog } from "./FatturaRicevutaCompletaDialog";
import { useExpensePaymentDetail } from "@/hooks/useExpensePaymentDetail";
import { VerificaPrimaDelPagamento } from "@/components/operazioni/VerificaPrimaDelPagamento";
import { PrezziListinoFattura } from "@/components/fatturazione/PrezziListinoFattura";
import { ExpensePaymentSummary } from "@/components/orders/ExpensePaymentSummary";
import { ContestoFornitoreRicevuta } from "./ContestoFornitoreRicevuta";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import "./riepilogo-ricevuta.css";

/**
 * La fattura ricevuta come si legge su carta: chi la manda, cosa fattura, quanto,
 * e a cosa è collegata (ordini, commessa, costo, fornitore in anagrafica,
 * subappalto). Funziona anche senza XML: prende righe e totali dal database.
 * L'XML resta dietro «Scarica il file originale» e la versione completa
 * (stampa, PDF del fornitore) quando c'è.
 */

type Riga = Record<string, unknown>;

interface Dettaglio {
  fattura: Riga;
  riparto: { id?: string; codice?: string; nome: string; centesimi: number; percentuale: number | null }[];
  rateRegistrate: { id: string; numero: number; scadenza: string | null; metodo: string | null; importo: number | null; stato: string; pagata_il: string | null; updated_at: string }[];
  ordini: Array<{ id: string; oda_number: string; importo: number | null; commessa: { id: string; order_code: string } | null; destinazioni?: boolean }>;
  costo: { id: string; amount: number | null; category: string | null; commessa: { id: string; order_code: string } | null; ripartito: boolean;
           registrata_dal_sistema: boolean; registrazione_motivo: string | null } | null;
  fornitore: { id: string; name: string; tipo?: string | null } | null;
  /** Senza fornitore: le schede dell'anagrafica con la stessa partita IVA (o codice fiscale). */
  candidatiFornitore: Array<{ id: string; name: string }>;
  /** Schede con la stessa partita IVA ma l'altro identificativo diverso: da correggere, non da duplicare. */
  schedeDiscordanti: Array<{ id: string; name: string }>;
  /** Le fatture dello stesso cedente ancora senza fornitore (questa compresa), fino a 500. */
  daCollegareStessoCedente: string[];
  suggerita: { id: string; order_code: string; nome: string } | null;
  subappalto: { id: string; numero_contratto: string | null } | null;
}

export interface AzioniRiepilogo {
  /** Apre la scelta degli ordini d'acquisto (uno o più, con le quote). */
  onCollegaOrdine?: () => void;
  /** Apre la scelta di una o più commesse, con le quote. */
  onCollegaCommesse?: () => void;
  /** Contabilizza: la fattura diventa un costo. */
  onContabilizza?: () => void;
  /** Nota di credito: apre la scelta della fattura che storna, o la cambia. */
  onCollegaNota?: () => void;
  /** La versione completa dall'XML (stampa, PDF del fornitore): solo se l'XML c'è. */
  onVersioneCompleta?: () => void;
  /** Scarica l'XML originale. */
  onScaricaOriginale?: () => void;
  /** Spazio per i collegamenti che il chiamante aggiunge (commessa, fornitore). */
  extraCollegamenti?: (d: Dettaglio) => ReactNode;
}

/** Come partner_tax_key() del database: solo lettere e cifre, senza «IT» davanti alla partita IVA. */
export const chiaveFiscale = (v: unknown): string => {
  const x = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^IT\d{11}$/.test(x) ? x.slice(2) : x;
};

const commessaDi = (v: unknown): { id: string; order_code: string } | null => {
  const o = (Array.isArray(v) ? v[0] : v) as { id?: string; order_code?: string } | null | undefined;
  return o?.id ? { id: o.id, order_code: o.order_code ?? "Commessa" } : null;
};

export async function leggiDettaglio(fatturaId: string, companyId: string): Promise<Dettaglio | null> {
  const db = supabase as any;
  const { data: f, error } = await db
    .from("fatture_ricevute")
    .select(
      "id, da_leggere, prima_nota_id, verifica_manuale, rettifica_motivo, note_interne, pagata_il, cedente_ragione_sociale, cedente_piva, cedente_cf, cedente_indirizzo, cedente_cap, cedente_comune, cedente_provincia, cedente_paese, tipo_documento, numero_fattura, data_fattura, data_ricezione_sdi, imponibile_totale, iva_totale, totale_documento, pdf_url, pdf_storage_bucket, pdf_storage_path, righe, conti_righe, riepilogo_iva, stato, xml_url, xml_bytes, xml_raw, indice_corpo, purchase_order_id, aggancio_oda_manuale, company_cost_id, fornitore_id, order_id_suggerito, order_suggerito_motivo, order_match_confidenza, contratto_subappalto_id, sal_subappaltatore_id, categoria_ai, sottocategoria_ai, ai_riassunto, anomalie_rilevate, note, piano_pagamento, condizioni_pagamento, ritenuta_importo, ritenuta_aliquota, ritenuta_tipo, cassa_previdenziale, bollo_importo, trattenuta_garanzia, netto_a_pagare",
    )
    .eq("id", fatturaId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw error;
  if (!f) return null;
  // Alcuni import conservano solo il file nell'archivio, anche in formato p7m.
  let erroreXml: string | null = null;
  try { f.xml_raw = await leggiXmlRicevuta(f); }
  catch (e) { erroreXml = e instanceof Error ? e.message : "File originale non disponibile"; }

  const [quote, oda, costo, fornitore, suggerita, subappalto, pagamento, rateRegistrate] = await Promise.all([
    db.from("fattura_ricevuta_ordini").select("importo, purchase_orders(id, oda_number, orders(id, order_code))").eq("fattura_id", fatturaId).eq("company_id", companyId),
    f.purchase_order_id
      ? db.from("purchase_orders").select("id, oda_number, orders(id, order_code)").eq("id", f.purchase_order_id).eq("company_id", companyId).maybeSingle()
      : Promise.resolve({ data: null }),
    f.company_cost_id
      ? db.from("company_costs").select("id, amount, category, order_id, allocations, quota_magazzino, registrata_dal_sistema, registrazione_motivo, orders(id, order_code)").eq("id", f.company_cost_id).eq("company_id", companyId).maybeSingle()
      : Promise.resolve({ data: null }),
    f.fornitore_id
      ? db.from("suppliers").select("id, name, tipo").eq("id", f.fornitore_id).eq("company_id", companyId).maybeSingle()
      : Promise.resolve({ data: null }),
    f.order_id_suggerito
      ? db.from("orders").select("id, order_code, client_name, description").eq("id", f.order_id_suggerito).eq("company_id", companyId).is("deleted_at", null).maybeSingle()
      : Promise.resolve({ data: null }),
    f.contratto_subappalto_id
      ? db.from("contratti_subappalto").select("id, numero_contratto").eq("id", f.contratto_subappalto_id).eq("company_id", companyId).maybeSingle()
      : Promise.resolve({ data: null }),
    f.company_cost_id
      ? db.from("fatture_ricevute_pagamento").select("pagata_il,rate_pagate,rate_totali").eq("company_id", companyId).eq("id", fatturaId).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("rate_fornitori").select("id,numero,scadenza,metodo,importo,stato,pagata_il,updated_at").eq("company_id", companyId).eq("fattura_ricevuta_id", fatturaId).order("numero"),
  ]);

  // Il fornitore dell'anagrafica, se non è collegato: stessa partita IVA o stesso codice
  // fiscale, e l'altro identificativo che non contraddice la fattura (come
  // receipt_supplier_check, che altrimenti rifiuta il collegamento).
  let candidatiFornitore: Dettaglio["candidatiFornitore"] = [];
  const schedeDiscordanti: Dettaglio["schedeDiscordanti"] = [];
  let daCollegareStessoCedente: string[] = [];
  const piva = chiaveFiscale(f.cedente_piva);
  const cf = chiaveFiscale(f.cedente_cf);
  // Senza codici si riconosce dal nome, se è di un fornitore solo: niente doppioni con «Aggiungi ai fornitori».
  if (!f.fornitore_id && !piva && !cf && f.cedente_ragione_sociale) {
    const { data: idNome } = await db.rpc("fornitore_per_nome", { p_company_id: companyId, p_nome: String(f.cedente_ragione_sociale) });
    if (idNome) {
      const { data: scheda } = await db.from("suppliers").select("id, name").eq("id", idNome).eq("company_id", companyId).maybeSingle();
      if (scheda) candidatiFornitore = [{ id: String(scheda.id), name: String(scheda.name ?? "Fornitore") }];
    }
  }
  if (!f.fornitore_id && (piva || cf)) {
    const filtri = [piva && `vat_number.ilike.%${piva}%`, cf && `fiscal_code.ilike.%${cf}%`].filter(Boolean).join(",");
    const [sup, stesse] = await Promise.all([
      db.from("suppliers").select("id, name, vat_number, fiscal_code").eq("company_id", companyId).or(filtri).limit(20),
      db.from("fatture_ricevute").select("id").eq("company_id", companyId).is("fornitore_id", null)
        .eq(f.cedente_piva ? "cedente_piva" : "cedente_cf", f.cedente_piva || f.cedente_cf).limit(500),
    ]);
    const compatibile = (a: string, b: string) => !a || !b || a === b;
    for (const x of (sup.data ?? []) as Riga[]) {
      const sp = chiaveFiscale(x.vat_number), sc = chiaveFiscale(x.fiscal_code);
      if (!((piva && sp === piva) || (cf && sc === cf))) continue;
      const scheda = { id: String(x.id), name: String(x.name ?? "Fornitore") };
      (compatibile(piva, sp) && compatibile(cf, sc) ? candidatiFornitore : schedeDiscordanti).push(scheda);
    }
    daCollegareStessoCedente = ((stesse.data ?? []) as Riga[]).map((x) => String(x.id));
    if (!daCollegareStessoCedente.includes(fatturaId)) daCollegareStessoCedente.push(fatturaId);
  }

  const ordini: Dettaglio["ordini"] = [];
  for (const q of (quote.data ?? []) as Riga[]) {
    const po = (Array.isArray(q.purchase_orders) ? q.purchase_orders[0] : q.purchase_orders) as Riga | null;
    if (po?.id) ordini.push({ id: String(po.id), oda_number: String(po.oda_number ?? "ODA"), importo: Number(q.importo) || null, commessa: commessaDi(po.orders) });
  }
  if (oda.data && !ordini.some((o) => o.id === oda.data.id)) {
    ordini.push({ id: oda.data.id, oda_number: oda.data.oda_number ?? "ODA", importo: null, commessa: commessaDi(oda.data.orders) });
  }
  const allocazioni = Array.isArray(costo.data?.allocations) ? costo.data.allocations : [];
  if (costo.error || quote.error || oda.error) throw costo.error || quote.error || oda.error;
  // Un ordine senza commessa in testata può averla sulle righe: allora non gliene manca una (il server rifiuta entrambe).
  const senzaTestata = ordini.filter((o) => !o.commessa).map((o) => o.id);
  if (senzaTestata.length) {
    const { data: voci } = await db.from("purchase_order_items").select("purchase_order_id, destinazioni_previste").eq("company_id", companyId).in("purchase_order_id", senzaTestata);
    const conDestinazioni = new Set(((voci ?? []) as Riga[]).filter((v) => Array.isArray(v.destinazioni_previste) && v.destinazioni_previste.length).map((v) => v.purchase_order_id));
    for (const o of ordini) if (conDestinazioni.has(o.id)) o.destinazioni = true;
  }
  const sulCosto = quoteDelCosto(costo.data);
  const magazzino = quotaMagazzinoDelCosto(costo.data);
  const perCommessa = new Map<string, number>();
  const base = Math.round(Math.abs(Number(f.imponibile_totale ?? costo.data?.amount ??
    riepilogoIvaLeggibile(f.riepilogo_iva, righeLeggibili(f.righe)).reduce((tot, r) => tot + r.imponibile, 0))) * 100);
  const aggiungi = (id: string, centesimi: number) => perCommessa.set(id, (perCommessa.get(id) ?? 0) + centesimi);
  if (sulCosto.length) {
    let cumulata = 0;
    for (const q of sulCosto) {
      const prima = Math.round(cumulata);
      cumulata += q.importo != null ? Math.round(q.importo * 100) : base * q.pct / 100;
      aggiungi(q.order_id, Math.round(cumulata) - prima);
    }
  } else if (!magazzino) {
    for (const ordine of ordini) {
      if (!ordine.commessa) continue;
      if (ordine.importo != null) aggiungi(ordine.commessa.id, Math.round(ordine.importo * 100));
      else if (ordini.length === 1) aggiungi(ordine.commessa.id, base);
    }
  }
  const riparto: Dettaglio["riparto"] = [];
  const rigaQuota = (nome: string, centesimi: number, id?: string) => ({
    nome, centesimi, id, percentuale: base ? centesimi * 100 / base : null,
  });
  if (perCommessa.size) {
    const { data: lavori, error } = await supabase.from("orders").select("id,order_code,description,workflow_kind")
      .eq("company_id", companyId).in("id", [...perCommessa.keys()]);
    if (error) throw error;
    for (const [id, centesimi] of perCommessa) {
      const lavoro = lavori?.find(l => l.id === id);
      const codice = lavoro?.order_code ?? ordini.find(o => o.commessa?.id === id)?.commessa?.order_code ?? id;
      const nome = [lavoro?.workflow_kind === "generale" ? "Macrocommessa" : "Commessa", codice, lavoro?.description].filter(Boolean).join(" · ");
      riparto.push({ ...rigaQuota(nome, centesimi, id), codice });
    }
  }
  if (magazzino) riparto.push(rigaQuota("Magazzino", Math.round(magazzino * 100)));
  const residuo = base - riparto.reduce((tot, r) => tot + r.centesimi, 0);
  if (residuo > 0 && (costo.data || riparto.length)) riparto.push(rigaQuota("Costo generale", residuo));
  return {
    riparto,
    rateRegistrate: ((rateRegistrate.data ?? []) as Dettaglio["rateRegistrate"]).filter(r => r.stato !== "stornata"),
    fattura: { ...f, errore_xml: erroreXml, pagata_il: pagamento.data ? pagamento.data.pagata_il : f.pagata_il,
      data_segnata: f.pagata_il, rate_pagate: pagamento.data?.rate_pagate, rate_totali: pagamento.data?.rate_totali },
    ordini,
    costo: costo.data
      ? { id: costo.data.id, amount: costo.data.amount ?? null, category: costo.data.category ?? null, commessa: commessaDi(costo.data.orders), ripartito: allocazioni.length > 1,
          registrata_dal_sistema: costo.data.registrata_dal_sistema === true, registrazione_motivo: costo.data.registrazione_motivo ?? null }
      : null,
    fornitore: fornitore.data ?? null,
    candidatiFornitore,
    schedeDiscordanti,
    daCollegareStessoCedente,
    suggerita: suggerita.data
      ? { id: suggerita.data.id, order_code: suggerita.data.order_code, nome: suggerita.data.client_name || suggerita.data.description || "" }
      : null,
    subappalto: subappalto.data ?? null,
  };
}

export function riepilogoQueryKey(fatturaId: string | null, companyId?: string | null) {
  return ["fattura-ricevuta-riepilogo", companyId, fatturaId] as const;
}

interface PropsRiepilogo {
  fatturaId: string | null;
  companyId: string | null | undefined;
  navigazione?: { indice: number; totale: number; vai: (passo: number) => void };
  onClose: () => void;
  azioni?: AzioniRiepilogo;
  onApriFattura?: (id: string) => void;
  apriConfronto?: boolean;
  analisiDaAprire?: string;
}

export function RiepilogoFatturaRicevuta(props: PropsRiepilogo) {
  // Fuori dalla commessa il chip «ODA-…» o il DDT portavano via e chiudevano il riepilogo (18/12/2026).
  return <DocumentiInPopupSeServe><NavigazioneRiepilogo key={`${props.companyId}-${props.fatturaId}`} {...props} /></DocumentiInPopupSeServe>;
}

function NavigazioneRiepilogo(props: PropsRiepilogo) {
  const [fatturaAttiva, setFatturaAttiva] = useState(props.fatturaId);
  const [mostraFornitore, setMostraFornitore] = useState(false);
  return <ContenutoRiepilogo key={`${props.companyId}-${fatturaAttiva}`} {...props} fatturaId={fatturaAttiva}
    navigazione={fatturaAttiva === props.fatturaId ? props.navigazione : undefined}
    azioni={fatturaAttiva === props.fatturaId ? props.azioni : undefined}
    apriConfronto={fatturaAttiva === props.fatturaId ? props.apriConfronto : false}
    analisiDaAprire={fatturaAttiva === props.fatturaId ? props.analisiDaAprire : undefined}
    mostraFornitore={mostraFornitore} setMostraFornitore={setMostraFornitore} onApriAltraFattura={props.onApriFattura ?? setFatturaAttiva} />;
}

function ContenutoRiepilogo({
  fatturaId,
  companyId,
  onClose, navigazione,
  azioni = {},
  apriConfronto = false,
  analisiDaAprire,
  mostraFornitore,
  setMostraFornitore,
  onApriAltraFattura,
}: PropsRiepilogo & { mostraFornitore: boolean; setMostraFornitore: (mostra: boolean) => void; onApriAltraFattura: (id: string) => void }) {
  const t = useT();
  const aspettoGenerale = useAspettoOperativo();
  const isMobile = useIsMobile();
  // In mezzo allo schermo come gli altri documenti; da telefono resta il foglio dal basso.
  const Radice = isMobile ? Sheet : Dialog;
  const Contenuto = (isMobile ? SheetContent : DialogContent) as typeof DialogContent;
  const { data: d, isLoading, error } = useQuery({
    queryKey: riepilogoQueryKey(fatturaId, companyId),
    enabled: !!fatturaId && !!companyId,
    refetchInterval: query => query.state.data?.fattura.note_interne?.toString().startsWith("Pilota · SHA256 PDF ") ? 5000 : false,
    queryFn: () => leggiDettaglio(fatturaId!, companyId!),
  });

  const lettura = useLetturaRicevuta(companyId);
  const aperturaGestita = useRef(false);
  const segnaAperta = useApriRicevuta(companyId);
  const { data: lettori } = useLettoriRicevute(companyId);
  const apertaDaChi = (fatturaId && lettori?.[fatturaId]) || [];
  useEffect(() => {
    if (!d || !fatturaId || !companyId || aperturaGestita.current) return;
    aperturaGestita.current = true;
    void segnaAperta(fatturaId);
  }, [d, fatturaId, companyId, segnaAperta]);

  const annoSaldo = String(d?.fattura.data_fattura ?? "").slice(0, 4);
  const saldiFattura = useSaldiRicevute(d ? companyId : undefined, /^\d{4}$/.test(annoSaldo) ? annoSaldo : "all");
  // Rileggi i saldi annuali solo se il dettaglio pilota cambia.
  const queryClient = useQueryClient();
  const firmaSaldo = d?.fattura.note_interne?.toString().startsWith("Pilota · SHA256 PDF ")
    ? JSON.stringify([fatturaId,d.fattura.pagata_il,d.costo?.id,d.rateRegistrate.map(r=>[r.id,r.updated_at,r.stato])]) : null;
  const ultimaFirma = useRef<string|null>(null);
  useEffect(()=>{
    if(firmaSaldo && ultimaFirma.current && firmaSaldo!==ultimaFirma.current)
      void queryClient.invalidateQueries({queryKey:["fatture-ricevute-pagamento","saldi",companyId]});
    ultimaFirma.current=firmaSaldo;
  },[firmaSaldo,queryClient,companyId]);
  const saldoFattura = fatturaId ? saldiFattura.data?.get(fatturaId) : undefined;
  const permessi = usePermissions();
  // «Collega ricezione senza DDT» sta tra le azioni in alto: il pannello si apre sotto solo quando serve.
  const puoCollegareRicezioni = !!permessi.canManagePurchasing && !!permessi.canEditWarehouse && !permessi.solaLettura;
  const [ricezioniAperte, setRicezioniAperte] = useState(false);
  const [rataScelta, setRataScelta] = useState<RataDaPagare | null>(null);
  const [modificaQuote, setModificaQuote] = useState(false);
  // Una ripartizione cominciata e non salvata: chiudere la finestra la perderebbe.
  const [quoteInSospeso, setQuoteInSospeso] = useState(false);
  const [confronto, setConfronto] = useState(apriConfronto);
  const [pagamenti, setPagamenti] = useState<string | null>(null);
  const [contestoVisitato, setContestoVisitato] = useState(false);
  // 23/11/2026: i pagamenti si aprono dentro il riepilogo, nella loro sezione. Prima il riepilogo
  // spariva e al suo posto compariva il popup dei pagamenti: si perdeva la fattura di vista.
  const sezionePagamenti = useRef<HTMLElement | null>(null);
  const apriPagamenti = (costo: string) => {
    setMostraFornitore(false);
    setPagamenti(costo);
    requestAnimationFrame(() => sezionePagamenti.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }));
  };
  const [vistaCompleta, setVistaCompleta] = useState<FatturaRicevutaVista | null>(null);
  // Una sola strada per pagare, contabilizzata o no: senza costo, «Pagamenti e residuo»
  // contabilizza la fattura e apre lo stesso pannello (prima: il vecchio «Segna pagata»).
  const perPagare = useContabilizzaPerPagare();
  const pagaFattura = () => {
    if (d?.costo) { apriPagamenti(d.costo.id); return; }
    if (!fatturaId || perPagare.isPending) return;
    perPagare.mutate(fatturaId, { onSuccess: (costo) => apriPagamenti(costo) });
  };
  const pagamentoCosto = useExpensePaymentDetail(d?.costo?.id, !!permessi.canViewCosts);
  const statoPagamento = pagamentoCosto.data?.id === d?.costo?.id && Number.isFinite(Number(pagamentoCosto.data?.totale)) ? pagamentoCosto.data : null;

  const aggiorna = () => {
    queryClient.invalidateQueries({ queryKey: ["fatture-ricevute-pagamento"] });
    queryClient.invalidateQueries({ queryKey: ["fattura-ricevuta-riepilogo"] });
    queryClient.invalidateQueries({ queryKey: ["fatture-ricevute"] });
  };
  // Collega al fornitore questa fattura e le altre dello stesso cedente ancora senza.
  const collegaFornitore = useMutation({
    mutationFn: async (supplierId: string) => {
      const ids = d!.daCollegareStessoCedente;
      const { data, error } = await (supabase as any).rpc("collega_fornitore_ricevute", {
        p_company_id: companyId, p_invoice_ids: ids, p_supplier_id: supplierId,
      });
      if (error) throw error;
      return Number(data) || ids.length;
    },
    onSuccess: (n) => {
      aggiorna();
      toast.success(n > 1 ? t("Collegate al fornitore {n} fatture", { n: String(n ?? "") }) : t("Fattura collegata al fornitore"));
    },
    onError: (e: Error) => toast.error(t("Collegamento non riuscito"), { description: e.message }),
  });
  // Il cedente non è in anagrafica: la scheda nasce dai dati della fattura.
  const aggiungiFornitore = useMutation({
    mutationFn: async () => {
      const x = d!.fattura;
      const { data, error } = await (supabase as any).from("suppliers").insert({
        company_id: companyId,
        name: String(x.cedente_ragione_sociale || "Fornitore"),
        vat_number: x.cedente_piva || null,
        fiscal_code: x.cedente_cf || null,
        address: x.cedente_indirizzo || null,
        postal_code: x.cedente_cap || null,
        city: x.cedente_comune || null,
        province: x.cedente_provincia || null,
        country: x.cedente_paese || null,
      }).select("id").single();
      if (error) {
        if (error.code === "42501") throw new Error(t("Non hai il permesso di aggiungere fornitori: chiedi all'amministratore."));
        throw error;
      }
      return String(data.id);
    },
    onSuccess: (id) => collegaFornitore.mutate(id),
    onError: (e: Error) => toast.error(t("Fornitore non aggiunto"), { description: e.message }),
  });
  // La commessa senza ordine d'acquisto: commessa_collega_fattura_ricevuta (la stessa
  // della scheda commessa) contabilizza se serve e porta il costo sulla commessa.
  const collegaCommessa = useMutation({
    mutationFn: async (orderId: string) => {
      const { data, error } = await (supabase as any).rpc("commessa_collega_fattura_ricevuta", { p_fattura_id: fatturaId, p_order_id: orderId });
      if (error) throw error;
      return data as { esito: string };
    },
    onSuccess: (esito) => {
      aggiorna();
      queryClient.invalidateQueries({ queryKey: ["oda-contabilita"] });
      toast.success(esito?.esito === "contabilizzata_e_collegata" ? t("Fattura contabilizzata e messa sulla commessa") : t("Fattura messa sulla commessa"));
    },
    onError: (e: Error) => toast.error(t("Commessa non collegata"), { description: e.message }),
  });
  const occupato = collegaFornitore.isPending || aggiungiFornitore.isPending || collegaCommessa.isPending;

  const f = d?.fattura;
  const riparto = d?.riparto ?? [];
  const pianoDocumento = pagamentoDaMostrare(f);
  const rateRegistrate = d?.rateRegistrate ?? [];
  const rateNonSaldate = rateRegistrate.filter(r => r.stato !== "pagata" && !r.pagata_il);
  // La scadenza si mette a mano quando il documento non la dice (30/11/2026): serve a
  // chi gestisce i costi, non si tocca una nota di credito e non in sola lettura.
  const puoCambiareScadenza = !!f && permessi.canViewCosts && !permessi.solaLettura
    && !nonSiPaga(String(f.tipo_documento ?? "")) && f.stato !== "rifiutata";
  const scadenze = rateRegistrate.length
    ? rateRegistrate.filter(r => r.stato === "pagata" || r.pagata_il || statoConsentePagamentoRata(r.stato))
      .map(r => ({ data: r.scadenza, pagata: r.stato === "pagata" || !!r.pagata_il, importo: r.importo, metodo: etichettaModalitaPagamento(r.metodo) }))
    : (pianoDocumento?.rate ?? []).map(r => ({ data: r.scadenza, pagata: !!r.pagataIl, importo: r.importo, metodo: r.metodo }));
  const saldata = saldoRicevutaConfermato(saldoFattura);
  // Segnata pagata e dietro niente (30/11/2026): la data del saldo c'è, la tabella dei movimenti è
  // vuota. Il residuo lo dà per pagato, quindi la fattura sparisce dallo scadenzario senza che
  // nessuno l'abbia pagata: qui si dice, e si toglie senza passare dall'elenco.
  const saldoSenzaMovimenti = Number(saldoFattura?.segnata_non_registrata) > 0.005
    && !!statoPagamento && statoPagamento.movimenti.length === 0
    && !nonSiPaga(String(f?.tipo_documento ?? ""));
  const puoTogliereSaldo = saldoSenzaMovimenti && permessi.canViewCosts && !permessi.solaLettura;
  const datate = scadenze.filter(r => r.data && (saldata || !r.pagata)).sort((a,b) => a.data!.localeCompare(b.data!));
  const scadenza = saldata ? datate[datate.length - 1] : datate[0];
  const righe = useMemo(() => righeLeggibili(f?.righe), [f?.righe]);
  const xmlFattura = useMemo(() => {
    if (typeof f?.xml_raw !== "string" || !f.xml_raw.trim()) return null;
    try {
      return leggiFattureXmlStampabili(f.xml_raw, { indiceCorpo: Number(f.indice_corpo ?? 0) })[0];
    } catch {
      return null;
    }
  }, [f]);
  const verificaPiano = verificaPianoRicevuta(f);
  const totaleAssente = verificaPiano?.motivo === "totale" || xmlFattura?.totaleDichiarato === false;
  const righeXmlPerChiave = useMemo(() => {
    // Una posizione dell’array senza NumeroLinea non identifica una riga XML.
    const numeri = new Set((Array.isArray(f?.righe) ? f.righe : []).flatMap(r =>
      r && typeof r === "object" && r.numero_linea != null ? [String(r.numero_linea).trim()] : []));
    return new Map(righe.map(r => [r.chiave, numeri.has(r.chiave) ? riferimentiRigaXml(xmlFattura, r.chiave) : undefined]));
  }, [f, righe, xmlFattura]);
  const righeXmlNonAssociate = useMemo(() => {
    const associate = new Set(righeXmlPerChiave.values());
    return xmlFattura?.righeXml.filter(r => !associate.has(r)) ?? [];
  }, [righeXmlPerChiave, xmlFattura]);
  const monetaXml = (s: string) => s + (xmlFattura?.valuta === "EUR" ? " €" : xmlFattura?.valuta ? " " + xmlFattura.valuta : "");
  const aliquote = useMemo(() => riepilogoIvaLeggibile(f?.riepilogo_iva, righe), [f?.riepilogo_iva, righe]);
  // Il conto di costo riga per riga: dove una fattura mette insieme costi diversi.
  const contiSalvati = useMemo(() => {
    const c = f?.conti_righe;
    return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, string>) : {};
  }, [f?.conti_righe]);
  const contiRighe = useContiRighe({ companyId: companyId ?? "", fatturaId: String(f?.id ?? ""), salvati: contiSalvati, righe, onCambiato: aggiorna,
    fornitorePiva: f?.cedente_piva ? String(f.cedente_piva) : null,
    fornitoreNome: f?.cedente_ragione_sociale ? String(f.cedente_ragione_sociale) : null });
  // Con il piano dei conti anche una fattura di una riga sola sceglie il conto della riga: è quello che va nel giornale.
  const contiPerRiga = !!f && permessi.canViewCosts && !permessi.solaLettura && f.stato !== "rifiutata" && (righe.length > 1 || (righe.length === 1 && contiRighe.modo === "piano"));
  // Tutto ciò che smonta il riepilogo (chiudere, confronto, documento intero, pagamento, altra fattura) perderebbe le quote.
  const fermoSulleQuote = () => {
    if (quoteInSospeso) toast.info(t("La ripartizione tra le commesse non è salvata"), { description: t("Premi «Salva» oppure «Annulla» nel riquadro della commessa prima di chiudere.") });
    return quoteInSospeso;
  };
  const chiudiRiepilogo = () => {
    if (contiRighe.salvando) return;
    if (contiRighe.modificati) {
      toast.info(t("Ci sono conti non salvati"), { description: t("Usa «Salva conti della fattura» oppure «Annulla modifiche ai conti» prima di chiudere.") });
      return;
    }
    if (fermoSulleQuote()) return;
    onClose();
  };
  const nota = isNotaCreditoRicevuta(String(f?.tipo_documento ?? ""));
  // Quando la commessa non si può scegliere si dice perché (28/12/2026): prima il pulsante spariva e basta.
  const senzaCommessaPerche = !f ? null
    : f.stato === "rifiutata" ? t("Fattura rifiutata: non va su nessuna commessa.")
    : nota ? t("Una nota di credito segue la commessa della fattura che storna.")
    : permessi.solaLettura || !permessi.canViewCosts ? t("Per scegliere la commessa serve il permesso sui costi.")
    : null;
  const ordiniSenzaCommessa = d?.ordini.filter(o => !o.commessa && !o.destinazioni) ?? [];
  // Il pannello dei pagamenti vale per ogni fattura che si paga: contabilizzata (ha il costo)
  // o da contabilizzare al momento. Note di credito, rifiutate e documenti che non si pagano no.
  const siPagaNelPannello = !!d && !!f && !!permessi.canViewCosts && (!!d.costo ||
    (!permessi.solaLettura && !nota && !nonSiPaga(String(f.tipo_documento ?? "")) && f.stato !== "rifiutata"));
  // Con la contabilità generale accesa una riga può diventare un cespite (registro dei beni ammortizzabili).
  const cespitiPerRiga = !!f && contiRighe.modo === "piano" && permessi.canViewCosts && !permessi.solaLettura && f.stato !== "rifiutata" && !nota;
  const cespitiFattura = useCespitiDellaFattura(companyId ?? "", String(f?.id ?? ""), cespitiPerRiga);
  const haXml = !!f && (Number(f.xml_bytes) > 0 || !!f.xml_url || !!f.xml_raw);
  const apriCompleta = () => {
    if (fermoSulleQuote()) return;
    const vista = typeof f?.xml_raw === "string" ? fatturaRicevutaHtml(f.xml_raw, new DOMParser(), { indiceCorpo: Number(f.indice_corpo ?? 0) }) : null;
    if (vista) setVistaCompleta(vista);
    else if (azioni.onVersioneCompleta) azioni.onVersioneCompleta();
    else toast.error(t("Il file non è una fattura elettronica leggibile"), { description: t("Scarica il file originale per consultarlo.") });
  };
  const scaricaOriginale = async () => {
    if (!f?.xml_raw && !f?.xml_url && azioni.onScaricaOriginale) { azioni.onScaricaOriginale(); return; }
    try { if (f) await scaricaOriginaleRicevuta(f); }
    catch (e) { toast.error(t("Impossibile scaricare il file originale"), { description: e instanceof Error ? e.message : undefined }); }
  };
  const imponibile = f?.imponibile_totale != null ? Number(f.imponibile_totale) : aliquote.reduce((s, a) => s + a.imponibile, 0);
  const iva = f?.iva_totale != null ? Number(f.iva_totale) : aliquote.reduce((s, a) => s + a.imposta, 0);
  const totale = f?.totale_documento != null ? Number(f.totale_documento) : imponibile + iva;
  const anomalie = Array.isArray(f?.anomalie_rilevate)
    ? (f!.anomalie_rilevate as unknown[])
        .map((a) => (typeof a === "string" ? a : String((a as Riga | null)?.messaggio ?? (a as Riga | null)?.descrizione ?? "")))
        .filter(Boolean)
    : [];
  // Totale a zero con un imponibile: il residuo risulterebbe zero e la fattura sembrerebbe pagata.
  if (f && f.totale_documento != null && totale === 0 && Math.abs(imponibile) > 0.004)
    anomalie.push(t("Il totale del documento è zero, ma l’imponibile è {importo}: controlla il file originale prima di pagare.", { importo: formatCurrency(imponibile) }));
  const indirizzo = f
    ? [f.cedente_indirizzo, [f.cedente_cap, f.cedente_comune, f.cedente_provincia ? `(${f.cedente_provincia})` : ""].filter(Boolean).join(" ")]
        .map((v) => String(v ?? "").trim())
        .filter(Boolean)
        .join(", ")
    : "";

  const conflittoSaldo = conflittoPagamento(saldoFattura, !!(f?.data_segnata || saldoFattura?.pagata_il))
    || (!!f?.data_segnata && !saldoFattura?.stornata && Number(f.rate_pagate) < Number(f.rate_totali));
  const statoPagamentoTesto = etichettaPagamento(saldoFattura, conflittoSaldo);
  const chipStato: ChipStato[] = f && d ? [
    ...(permessi.canViewCosts ? [{ chiave: "verifica", tono: fatturaVerificata({ stato: String(f.stato ?? ""), verifica_manuale: f.verifica_manuale ? String(f.verifica_manuale) : null }) ? "ok" as const : "avviso" as const,
      testo: `${t("Verifica")}: ${fatturaVerificata({ stato: String(f.stato ?? ""), verifica_manuale: f.verifica_manuale ? String(f.verifica_manuale) : null }) ? t("Verificata") : t("Da verificare")}` },
      { chiave: "costi", tono: d.costo ? "ok" as const : "avviso" as const, testo: `${t("Nei costi")}: ${d.costo ? t("Sì, contabilizzata") : t("Non ancora contabilizzata")}` }] : []),
    ...(siPagaNelPannello && !nota && !nonSiPaga(String(f.tipo_documento ?? "")) ? [{ chiave: "pagamento", tono: saldata ? "ok" as const : "avviso" as const, testo: `${t("Pagamento")}: ${t(statoPagamentoTesto)}` }] : []),
    ...(siPagaNelPannello && !nota && !saldata && scadenza?.data ? [{ chiave: "scadenza", tono: scadenza.data.slice(0, 10) < new Date().toLocaleDateString("en-CA") ? "critico" as const : "neutro" as const,
      testo: `${t("Scadenza pagamento")}: ${formatDateShort(scadenza.data)}${scadenza.data.slice(0, 10) < new Date().toLocaleDateString("en-CA") ? ` · ${t("Scaduta")}` : ""}` }] : []),
  ] : [];

  return (
    <>
    {vistaCompleta && <FatturaRicevutaCompletaDialog vista={vistaCompleta} onClose={() => setVistaCompleta(null)} onScaricaOriginale={scaricaOriginale} />}
    {rataScelta && companyId && <PagaRataDialog companyId={companyId} scelta={rataScelta} onClose={() => setRataScelta(null)} />}
    {confronto && permessi.canViewCosts && f && companyId && <ConfrontoFatturaDialog key={`${companyId}-${fatturaId}`} fattura={f} companyId={companyId} ordineIds={d.ordini.map((o) => o.id)} puoModificare={!!permessi.canViewCosts && !permessi.solaLettura}
      daAttivita={apriConfronto} analisiDaAprire={analisiDaAprire} onClose={() => setConfronto(false)} onVersioneCompleta={azioni.onVersioneCompleta} />}
    {!!fatturaId && !(confronto && permessi.canViewCosts && f) && !rataScelta && !vistaCompleta && <Radice open onOpenChange={(o) => { if (!o) chiudiRiepilogo(); }}>
      <Contenuto
        {...(isMobile ? { side: "bottom" as const } : { onOpenAutoFocus: (e: Event) => e.preventDefault() })}
        className={`commessa-modal-layout ricevuta-riepilogo ${isMobile ? "max-h-[94dvh] rounded-t-2xl px-4 pb-4" : "max-h-[92dvh]"} outline-none [&_dl_a]:min-h-0 [&_dl_a]:min-w-0`}
      >
        <SheetHeader data-ui="dialog-header" className="ricevuta-testata text-left space-y-2">
          {navigazione && <div className="flex items-center gap-2 text-xs">
            {[-1, 1].map(passo => <button key={passo} type="button" className="rounded border px-2 py-1 disabled:opacity-40"
              disabled={contiRighe.salvando || contiRighe.modificati || quoteInSospeso || !!pagamenti || navigazione.indice + passo < 0 || navigazione.indice + passo >= navigazione.totale}
              onClick={() => navigazione.vai(passo)}>{passo < 0 ? t("Fattura precedente") : t("Fattura successiva")}</button>)}
            {navigazione.indice + 1} / {navigazione.totale}
          </div>}
          <div className="ricevuta-testata-riga">
            <div className="ricevuta-identita">
              <SheetTitle className="ricevuta-fornitore text-lg leading-tight">{String(f?.cedente_ragione_sociale || "Fattura ricevuta")}</SheetTitle>
              {f && (f.cedente_piva || f.cedente_cf || indirizzo) ? <div aria-label={t("Dati del fornitore")} className="ricevuta-anagrafica text-muted-foreground">
                <div className="flex flex-wrap gap-x-3">
                  {f.cedente_piva ? <span>P.IVA {String(f.cedente_piva)}</span> : null}
                  {f.cedente_cf && f.cedente_cf !== f.cedente_piva ? <span>C.F. {String(f.cedente_cf)}</span> : null}
                </div>
                {indirizzo ? <p>{indirizzo}</p> : null}
              </div> : null}
            </div>
            {f && <div role="group" aria-label={t("Azioni della fattura")} className="ricevuta-azioni">
              {haXml && <>
                <Button variant="outline" size="sm" title={t("Versione completa e stampa")} aria-label={t("Versione completa e stampa")} onClick={apriCompleta}><FileText />{t("Versione completa")}</Button>
                <Button variant="outline" size="sm" title={t("Scarica il file originale")} aria-label={t("Scarica il file originale")} onClick={() => void scaricaOriginale()}><Download />{t("Originale")}</Button>
              </>}
              {puoCollegareRicezioni && <Button variant="outline" size="sm" title={t("Collega una riga a merce già ricevuta senza DDT")} aria-label={t("Collega ricezione senza DDT")} aria-expanded={ricezioniAperte} onClick={() => setRicezioniAperte(v => !v)}><PackageCheck />{t("Ricezione senza DDT")}</Button>}
              <NuovaAttivitaCollegata kind="fatture_ricevute" id={fatturaId} />
              {permessi.canViewCosts && <Button variant="outline" size="sm" title={t("Confronta con DDT e ordini")} aria-label={t("Confronta con DDT e ordini")} onClick={() => { if (!fermoSulleQuote()) setConfronto(true); }}><ArrowLeftRight />{t("DDT e ordini")}</Button>}
            </div>}
          </div>
          <SheetDescription className="text-sm">
            {f ? <>{nomeTipoDocumento(String(f.tipo_documento ?? ""))} n. {String(f.numero_fattura ?? "—")} · {t("emessa il {data}", { data: formatDateShort(String(f.data_fattura ?? "")) })}
              {f.data_ricezione_sdi ? ` · ${t("arrivata dallo SDI il {data}", { data: formatDateShort(String(f.data_ricezione_sdi)) })}` : ""}</> : t("Caricamento del documento")}
          </SheetDescription>
          {apertaDaChi.length > 0 && <p className="text-xs text-muted-foreground">
            {t("Letta da")} {apertaDaChi.map((l) => `${l.nome ?? t("Utente")} (${formatDateShort(l.il)})`).join(", ")}
          </p>}
          {f&&permessi.canViewBilling&&<OriginaleEstero azienda={companyId} ricevuta={fatturaId} scadenza/>}
          <StatoFatturaChip chip={chipStato} etichetta={t("Stato")} />
          {f && (f.ai_riassunto || f.categoria_ai) ? (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              {f.ai_riassunto ? <><Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden /><span>{String(f.ai_riassunto)}</span></> : null}
              {f.categoria_ai ? <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-normal">{String(f.categoria_ai)}{f.sottocategoria_ai ? ` · ${String(f.sottocategoria_ai)}` : ""}</Badge> : null}
            </p>
          ) : null}
        </SheetHeader>
        <div className="commessa-modal-body">
        {isLoading || !f ? (
          <div className="space-y-3 pt-6">
            {error ? (
              <p className="text-sm text-destructive">{t("Non riesco a leggere la fattura: {message}", { message: String((error as Error).message ?? "") })}</p>
            ) : (
              <>
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-40 w-full" />
              </>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {puoCollegareRicezioni && companyId && fatturaId && (
              <Dialog open={ricezioniAperte} onOpenChange={setRicezioniAperte}>
                <DialogContent ampiezza="modulo" className="max-h-[88dvh] overflow-y-auto" onOpenAutoFocus={(e) => e.preventDefault()}>
                  <DialogHeader>
                    <DialogTitle>{t("Ricezione senza DDT")}</DialogTitle>
                    <DialogDescription>{t("Collega una riga della fattura a merce già ricevuta. Non viene creato un altro carico.")}</DialogDescription>
                  </DialogHeader>
                  <CollegaRicezioneAutonomaFattura key={`${companyId}:${fatturaId}`} companyId={companyId} fatturaId={fatturaId} righe={f.righe} abilitato apertoDaFuori={ricezioniAperte} />
                </DialogContent>
              </Dialog>
            )}

            {anomalie.length > 0 && (
              <section className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-300">
                <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-4 w-4" /> {t("Da controllare")}</p>
                <ul className="mt-1 list-disc pl-5">{anomalie.map((a) => <li key={a}>{a}</li>)}</ul>
              </section>
            )}

            <div className="ricevuta-overview">
            {/* Collegamenti */}
            <section className="ricevuta-collegamenti rounded-lg border p-3 space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5"><Link2 className="h-4 w-4" /> {t("A cosa è collegata")}</h3>
              <dl className="grid grid-cols-[6.5rem_1fr] items-baseline gap-x-3 gap-y-2 text-sm sm:grid-cols-[8.5rem_1fr]">
                <dt className="text-muted-foreground">{t("Fornitore")}</dt>
                <dd>
                  {d.fornitore ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {d.fornitore.name}
                      {isTipoFornitore(d.fornitore.tipo) ? (
                        <Badge variant="secondary" className="text-[11px]">{INFO_TIPO_FORNITORE[d.fornitore.tipo].etichetta}</Badge>
                      ) : (
                        <Link to="/azienda/documenti/tipi-fornitori" className="text-xs text-primary underline-offset-2 hover:underline">{t("Dai un tipo")}</Link>
                      )}
                    </span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-muted-foreground">{t("Non in anagrafica")}</span>
                      {d.candidatiFornitore.length === 1 ? (
                        <Button variant="link" size="sm" className="h-auto min-h-0 min-w-0 p-0 text-xs" disabled={occupato}
                          onClick={() => collegaFornitore.mutate(d.candidatiFornitore[0].id)}>
                          {t("Collega a {nome}", { nome: String(d.candidatiFornitore[0].name ?? "") })}
                          {d.daCollegareStessoCedente.length > 1 ? ` ${t("(con le altre {n})", { n: d.daCollegareStessoCedente.length - 1 })}` : ""}
                        </Button>
                      ) : d.candidatiFornitore.length === 0 && d.schedeDiscordanti.length > 0 ? (
                        <span className="text-xs text-muted-foreground">{t("C'è già «{name}» con questa partita IVA ma un codice fiscale diverso: correggi la scheda in Anagrafiche", { name: String(d.schedeDiscordanti[0].name ?? "") })}</span>
                      ) : d.candidatiFornitore.length > 1 ? (
                        <span className="text-xs text-muted-foreground">{t("{n} schede con questa partita IVA: scegli in Anagrafiche", { n: d.candidatiFornitore.length })}</span>
                      ) : (
                        <Button variant="link" size="sm" className="h-auto min-h-0 min-w-0 p-0 text-xs" disabled={occupato}
                          onClick={() => aggiungiFornitore.mutate()}>
                          {t("Aggiungi ai fornitori")}
                          {d.daCollegareStessoCedente.length > 1 ? ` ${t("(e collega le sue {n} fatture)", { n: d.daCollegareStessoCedente.length })}` : ""}
                        </Button>
                      )}
                    </span>
                  )}
                </dd>

                <dt className="text-muted-foreground">{t("Ordini d'acquisto")}</dt>
                <dd className="flex flex-wrap items-center gap-1.5">
                  {d.ordini.length === 0 ? <span className="text-muted-foreground">{t("Nessuno")}</span> : d.ordini.map((o) => (
                    <Link key={o.id} to={percorsoDocumentoGenerale(`/azienda/ordini-acquisto/${o.id}`, aspettoGenerale?.generaleId)} className="min-w-0 max-w-full underline-offset-2 hover:underline">
                      <Badge variant="outline" className="max-w-full whitespace-normal text-left [overflow-wrap:anywhere]">{o.oda_number}{o.importo != null ? ` · ${formatCurrency(o.importo)}` : ""}</Badge>
                    </Link>
                  ))}
                  {azioni.onCollegaOrdine && f.stato !== "contabilizzata" ? (
                    <Button variant="link" size="sm" className="h-auto min-h-0 min-w-0 p-0 text-xs" onClick={() => { if (!fermoSulleQuote()) azioni.onCollegaOrdine?.(); }}>
                      {d.ordini.length ? t("Cambia") : t("Collega")}
                    </Button>
                  ) : null}
                  {/* `aggancio_oda_manuale`: una persona ha già deciso, non si ripropone. */}
                  {companyId && !d.ordini.length && !nota && f.stato !== "rifiutata" && !f.aggancio_oda_manuale && permessi.canViewCosts && !permessi.solaLettura && (
                    <OrdineCitatoProposta fattura={{ id: String(f.id), company_cost_id: f.company_cost_id as string | null, xml_raw: f.xml_raw as string | null }} companyId={companyId} onCollegata={aggiorna} />
                  )}
                </dd>

                {permessi.canViewCosts && <>
                  <dt className="text-muted-foreground">{t("Conto di costo")}</dt>
                  <dd><ContoDiCosto
                        companyId={companyId!}
                        fatturaId={String(f.id)}
                        costoId={d.costo?.id ?? null}
                        attuale={d.costo ? d.costo.category : (f.categoria_ai ? String(f.categoria_ai) : null)}
                        readOnly={f.stato === "rifiutata" || nota || permessi.solaLettura}
                        onCambiato={aggiorna}
                      /></dd>
                </>}
                <dt className="text-muted-foreground">{riparto.length > 1 ? t("Dove va") : t("Commessa")}</dt>
                <dd className="min-w-0 space-y-1">
                  {/* 26/11/2026: la ripartizione era una tabellina nuda in mezzo alle altre
                      righe e non si capiva che fosse la risposta a «dove è finita questa
                      fattura». Ora è un riquadro suo, con l'intestazione delle colonne e,
                      quando è divisa, quante destinazioni sono. */}
                  {permessi.canViewCosts && riparto.length > 0 ? (
                    <div className="overflow-hidden rounded-lg border bg-muted/20">
                      <p className="border-b bg-background/70 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                        {riparto.length === 1
                          ? t("Tutta la fattura su una destinazione")
                          : t("Divisa su {n} destinazioni", { n: riparto.length })}
                      </p>
                      <table aria-label={t("Quote per destinazione")} className="ricevuta-quote w-full text-sm">
                        <thead>
                          <tr className="text-[11px] text-muted-foreground">
                            <th scope="col" className="px-2 py-1 text-left font-normal">{t("Destinazione")}</th>
                            <th scope="col" className="px-2 py-1 text-right font-normal">{t("Quota")}</th>
                            <th scope="col" className="px-2 py-1 text-right font-normal">{t("Imponibile")}</th>
                          </tr>
                        </thead>
                        <tbody>{riparto.map(r => <tr key={r.id ?? r.nome}>
                        <td className="px-2 py-1">{r.id ? <Link title={r.nome} className="text-primary hover:underline" to={`/azienda/ordini/${r.id}`}>
                          {r.nome.split(" · ")[0]} · <span>{r.codice}</span>
                        </Link> : r.nome}</td>
                        <td className="px-2 py-1 text-right whitespace-nowrap tabular-nums text-muted-foreground">{r.percentuale == null ? "—" : r.percentuale.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) + "%"}</td>
                        <td className="px-2 py-1 text-right whitespace-nowrap tabular-nums">{formatCurrency(r.centesimi / 100)}</td>
                      </tr>)}</tbody>
                      </table>
                    </div>
                  ) : <span>{[...new Set([d.costo?.commessa?.order_code, ...d.ordini.map(o => o.commessa?.order_code)].filter(Boolean))].join(", ") || t("Nessuna")}</span>}
                  {senzaCommessaPerche ? <p className="text-xs text-muted-foreground">{senzaCommessaPerche}</p> : <>
                    {!modificaQuote && <Button variant="link" size="sm" className="h-auto min-h-0 p-0 text-xs" onClick={() => setModificaQuote(true)}>
                      {d.ordini.length ? (ordiniSenzaCommessa.length ? t("Collega a una commessa") : t("Cambia")) : riparto.some(r => r.id) ? t("Modifica ripartizione") : t("Collega a una o più commesse")}
                    </Button>}
                    {!modificaQuote && ordiniSenzaCommessa.length > 0 && <p className="text-xs text-muted-foreground">{t("L’ordine d’acquisto non ha ancora una commessa.")}</p>}
                    {!modificaQuote && !d.ordini.length && d.suggerita && !riparto.some(r => r.id) && !(isTipoFornitore(d.fornitore?.tipo) && INFO_TIPO_FORNITORE[d.fornitore!.tipo as keyof typeof INFO_TIPO_FORNITORE].commessa === "no") && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Sparkles className="h-3.5 w-3.5 text-primary" /><span>{f.order_suggerito_motivo ? t("Riferimento trovato") : t("L'AI suggerisce")}</span>
                        <Badge variant="outline">{d.suggerita.order_code}{d.suggerita.nome ? ` · ${d.suggerita.nome}` : ""}</Badge>
                        <Button variant="link" size="sm" className="h-auto min-h-0 p-0 text-xs" disabled={occupato} onClick={() => collegaCommessa.mutate(d.suggerita!.id)}>{t("Collega")}</Button>
                      </div>
                    )}
                  </>}
                  {permessi.canViewCosts && !d.ordini.length && !riparto.some(r => r.id) && f.order_suggerito_motivo ? <p className="text-xs text-muted-foreground">{String(f.order_suggerito_motivo)}</p> : null}
                </dd>
                {modificaQuote && !senzaCommessaPerche && companyId && <dd className="col-span-2 min-w-0">
                  <CollegaFatturaCommesseDialog incorporata suImponibile companyId={companyId} ordini={d.ordini} onModificata={setQuoteInSospeso}
                    fattura={{ id: String(f.id), numero: String(f.numero_fattura ?? ""), fornitore: String(f.cedente_ragione_sociale ?? ""),
                      imponibile: f.imponibile_totale == null && !aliquote.length ? null : imponibile, totale, companyCostId: d.costo?.id ?? null, suOrdini: !!d.ordini.length }}
                    onChiudi={() => setModificaQuote(false)} />
                </dd>}

                {permessi.canViewCosts && (
                  <CollegamentiFattura fatturaId={String(f.id)} companyId={companyId} puoModificare={!permessi.solaLettura} fornitoreId={d.fornitore?.id}
                    numeroContratto={d.subappalto?.numero_contratto} contrattoId={f.contratto_subappalto_id ? String(f.contratto_subappalto_id) : null}
                    salId={f.sal_subappaltatore_id ? String(f.sal_subappaltatore_id) : null} cedentePiva={f.cedente_piva ? String(f.cedente_piva) : null}
                    notaDiCredito={isNotaCreditoRicevuta(String(f.tipo_documento ?? ""))} onCollegaNota={f.stato !== "rifiutata" ? azioni.onCollegaNota : undefined}
                    targheXml={[...new Set(xmlFattura?.righeXml.flatMap(r => r.targhe ?? []) ?? [])]}
                    primaNotaId={f.prima_nota_id ? String(f.prima_nota_id) : null} costoId={f.company_cost_id ? String(f.company_cost_id) : null}
                    vaiPrimaNota={permessi.canViewPrimaNota} vaiTesoreria={permessi.canViewTesoreria} vaiEmail={permessi.canViewMarketingEmail} />
                )}
                <dt className="text-muted-foreground">{t("Verifica")}</dt>
                <dd>
                  <VerificaFatturaPill id={String(f.id)} numero={f.numero_fattura ? String(f.numero_fattura) : null} puoCambiare={!!permessi.canViewCosts && !permessi.solaLettura}
                    verificata={fatturaVerificata({ stato: String(f.stato ?? ""), verifica_manuale: f.verifica_manuale ? String(f.verifica_manuale) : null })}
                    daRettificare={f.verifica_manuale === "da_rettificare"} motivoRettifica={f.rettifica_motivo ? String(f.rettifica_motivo) : null} />
                  {f.verifica_manuale === "da_rettificare" && f.rettifica_motivo ? <p className="mt-1 text-xs text-muted-foreground">{String(f.rettifica_motivo)}</p> : null}
                </dd>

                <dt className="text-muted-foreground">{t("Nei costi")}</dt>
                <dd>
                  {d.costo ? (
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span>{t("Sì, contabilizzata")}{d.costo.amount != null ? ` (${formatCurrency(d.costo.amount)})` : ""}</span>
                      {/* Una registrazione fatta dal sistema dice che è stata lui e perché, e si disfa
                          come una fatta a mano (docs/automazioni-acquisti.md, lotto 7). */}
                      {d.costo.registrata_dal_sistema ? <Badge variant="outline" className="text-[10px]">{t("registrata dal sistema")}</Badge> : null}
                      {permessi.canViewCosts && !permessi.solaLettura
                        ? <DisfaRegistrazione fatturaId={String(f.id)} companyId={companyId ?? undefined} /> : null}
                      {d.costo.registrazione_motivo
                        ? <span className="basis-full text-xs text-muted-foreground">{d.costo.registrazione_motivo}</span> : null}
                    </span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">{t("Non ancora contabilizzata")}</span>
                      {azioni.onContabilizza && f.stato !== "rifiutata" ? (
                        <Button variant="link" size="sm" className="h-auto min-h-0 min-w-0 p-0 text-xs" onClick={azioni.onContabilizza}>{t("Contabilizza")}</Button>
                      ) : null}
                    </span>
                  )}
                </dd>

              </dl>
              {!nota && companyId && !saldata &&
                <VerificaPrimaDelPagamento companyId={companyId} fatturaId={String(f.id)} />}
              {!nota && permessi.canViewCosts && f.fornitore_id &&
                <PrezziListinoFattura dataFattura={String(f.data_fattura ?? "").slice(0, 10)} fornitoreId={String(f.fornitore_id)} righe={f.righe} xmlRaw={typeof f.xml_raw === "string" ? f.xml_raw : null} indiceCorpo={f.indice_corpo == null ? null : Number(f.indice_corpo)} puoModificare={!permessi.solaLettura} />}
              {azioni.extraCollegamenti?.(d)}
            </section>

            <section ref={sezionePagamenti} aria-label={t("Pagamenti della fattura")} className="ricevuta-pagamenti rounded-lg border p-3 space-y-3 scroll-mt-4">
              <h3 className="text-sm font-semibold">{t("Pagamenti e residuo")}</h3>
              <div role="group" aria-label={t("Vista pagamenti")} className="ricevuta-vista-pagamenti flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1">
                <Button type="button" size="sm" variant={!mostraFornitore ? "secondary" : "ghost"} className="h-8 flex-1 px-2 text-xs" aria-pressed={!mostraFornitore} onClick={() => setMostraFornitore(false)}>{t("Questa fattura")}</Button>
                <Button type="button" size="sm" variant={mostraFornitore ? "secondary" : "ghost"} className="h-8 flex-1 px-2 text-xs"
                  aria-pressed={mostraFornitore} onClick={() => { setContestoVisitato(true); setMostraFornitore(true); }}>{t("Totale fornitore")}</Button>
              </div>
              <div hidden={mostraFornitore} className="space-y-3">
              {!nonSiPaga(String(f.tipo_documento ?? "")) && (verificaPiano || totaleAssente) && (
                <div role="status" className="space-y-1 rounded-md border p-3 text-sm">
                  <strong>{t("Verifica il piano prima di registrare pagamenti")}</strong>
                  {totaleAssente && <p>{t("Totale non dichiarato o non disponibile. Confronta il riepilogo IVA e gli eventuali acconti.")}</p>}
                  {verificaPiano?.motivo === "incompleto" && <p>{t("Il piano contiene importi mancanti o non validi.")}</p>}
                  {verificaPiano?.motivo === "negativo" && <p>{t("Totale negativo su un documento diverso da una nota di credito. Verifica tipo e segno con il fornitore.")}</p>}
                  {verificaPiano?.motivo === "zero" && <p>{t("Il piano indica zero a fronte di un importo positivo. Controlla quietanze, anticipi e compensazioni.")}</p>}
                  {verificaPiano?.motivo === "differenza" && <p>{t("Differenza tra totale al netto delle trattenute e piano")}: {formatCurrency(verificaPiano.delta / 100)}. {t("Verifica arrotondamenti e accordi. La differenza non indica il saldo.")}</p>}
                </div>
              )}
              {saldoFattura && saldoFattura.dovuto != null && saldoFattura.pagato != null && saldoFattura.residuo != null && <ExpensePaymentSummary totale={Number(saldoFattura.dovuto)} pagato={Number(saldoFattura.pagato)} residuo={Number(saldoFattura.residuo)} />}
              {saldiFattura.isError && <p role="alert" className="text-xs text-destructive">{t("Pagamenti non disponibili.")} <Button variant="link" size="sm" onClick={() => void saldiFattura.refetch()}>{t("Riprova")}</Button></p>}
              {pagamentoCosto.isError && <p role="alert" className="text-xs text-destructive">{t("Pagamenti non disponibili.")} <Button variant="link" size="sm" onClick={() => void pagamentoCosto.refetch()}>{t("Riprova")}</Button></p>}
              {statoPagamento?.da_verificare && <p role="status" className="text-xs text-orange-700 dark:text-orange-300">{t("Ci sono registrazioni storiche da confrontare prima di aggiungere un pagamento.")}</p>}
              <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
                {!nonSiPaga(String(f.tipo_documento ?? "")) && <>
                  <dt className="text-muted-foreground">{scadenze.length > 1 && !saldata ? t("Prossima scadenza") : t("Scadenza pagamento")}</dt>
                  <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">{scadenza?.data ? <span>
                    <strong>{formatDateShort(scadenza.data)}</strong>
                    {scadenza.importo != null && ` · ${formatCurrency(scadenza.importo)}`}
                    {scadenza.metodo && ` · ${/^(riba|ri\.ba\.?)$/i.test(scadenza.metodo) ? "Ri.Ba." : scadenza.metodo}`}
                  </span> : <span className="text-orange-700 dark:text-orange-300">{t("Non indicata")}</span>}
                    {/* Il documento non sempre la dice: qui si mette a mano (30/11/2026). Con più rate
                        si cambia quella giusta dall'elenco delle rate, qui sotto. */}
                    {puoCambiareScadenza && scadenze.length <= 1 && !saldata &&
                      <ScadenzaAMano fatturaId={String(f.id)} scadenza={scadenza?.data ?? null} />}
                  </dd>
                </>}
                <dt className="text-muted-foreground">{t("Pagamento")}</dt>
                <dd>
                  {!(statoPagamentoTesto === "Pagata" && (saldoFattura?.data_saldo || saldoFattura?.pagata_il)) && <span>{t(statoPagamentoTesto)}</span>}
                  {conflittoSaldo && <span role="alert" className="block text-orange-700 dark:text-orange-300">{t("La data di saldo registrata non coincide con le rate o il residuo. Verifica le prove prima di pagare di nuovo.")}</span>}
                  {statoPagamentoTesto === "Pagata" && (saldoFattura?.data_saldo || saldoFattura?.pagata_il) && <span className="ml-2 text-xs text-muted-foreground">{t("Pagata il {data}", { data: formatDateShort(String(saldoFattura.data_saldo || saldoFattura.pagata_il)) })}</span>}
                  {puoTogliereSaldo && <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-orange-700 dark:text-orange-300">{t("Risulta pagata, ma nessun pagamento è registrato.")}</span>
                    {companyId && <AbbinaPagamentoSegnato companyId={companyId} fatturaId={String(f.id)} numero={String(f.numero_fattura ?? "")} />}
                    <TogliSaldoRicevuta id={String(f.id)} numero={String(f.numero_fattura ?? "")} tipo={String(f.tipo_documento ?? "")} />
                  </div>}
                  {!nonSiPaga(String(f.tipo_documento ?? "")) && rateRegistrate.length > 0 && <div className="space-y-1">
                    {!saldoFattura && <div className="font-medium">{t("Residuo fattura")} · {t("Da verificare")}</div>}
                    {!saldata && rateNonSaldate.map(r => <div key={r.id || r.numero} className="flex flex-wrap items-center gap-2 text-xs">
                      <span>{t("Rata {numero}", { numero: String(r.numero ?? "") })} · {r.scadenza ? formatDateShort(r.scadenza) : <span className="text-orange-700 dark:text-orange-300">{t("senza scadenza")}</span>}{r.importo != null && ` · ${formatCurrency(r.importo)}`}</span>
                      {puoCambiareScadenza && <ScadenzaAMano fatturaId={String(f.id)} rata={Number(r.numero)} scadenza={r.scadenza} />}
                      {r.stato === "da_bloccare" && <span className="text-muted-foreground">{t("Da bloccare")}</span>}
                      {r.stato === "richiamata" && <span className="text-muted-foreground">{t("Richiamata")}</span>}
                      {!d.costo && !siPagaNelPannello && permessi.canViewCosts && !permessi.solaLettura && r.id && r.importo != null && r.updated_at && statoConsentePagamentoRata(r.stato) &&
                        <Button size="sm" variant="link" className="h-auto min-h-0 p-0 text-xs" aria-label={t("Segna pagata la rata {numero}", { numero: String(r.numero ?? "") })}
                          onClick={() => !fermoSulleQuote() && setRataScelta({ id: r.id, stato: r.stato, importo: r.importo!, updated_at: r.updated_at,
                            titolo: `Rata ${r.numero} · ${f.numero_fattura ?? ""} · ${formatCurrency(r.importo!)}` })}>{t("Segna pagata")}</Button>}
                    </div>)}
                  </div>}
                  {rateRegistrate.filter(r => r.stato === "pagata" || r.pagata_il).map(r => <div key={r.numero} className="text-xs text-muted-foreground">{t("Rata {numero}", { numero: String(r.numero ?? "") })} · {r.id && statoPagamento?.rate_segnate_non_registrate?.includes(r.id) ? t("segnata pagata, nessun pagamento registrato") : Number(saldoFattura?.segnata_non_registrata) > 0.005 ? t("Da verificare") : r.pagata_il ? t("pagata il {data}", { data: formatDateShort(r.pagata_il) }) : t("pagata")}</div>)}
                </dd>


              </dl>
              {d.costo && permessi.canViewCosts && pagamenti === d.costo.id
                ? <ExpensePaymentDialog inline key={pagamenti} costId={pagamenti} onClose={() => { setPagamenti(null); aggiorna(); }} />
                : siPagaNelPannello && <div className="space-y-1">
                  <Button variant="outline" size="sm" disabled={perPagare.isPending} onClick={pagaFattura}>
                    {perPagare.isPending ? t("Preparo il pagamento…") : d.costo ? t("Vedi movimenti e registra pagamento") : t("Contabilizza e apri pagamenti")}</Button>
                  {!d.costo && <p className="text-xs text-muted-foreground">{t("Non ancora contabilizzata: aprendo i pagamenti la fattura viene contabilizzata.")}</p>}
                </div>}
            {/* Pagamento (01/11/2026): rate, metodo e quello che cambia quanto si paga al fornitore. */}
            {(() => {
              const p = nota ? null : pianoDocumento;
              if (!p) return null;
              const giorno = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "senza data");
              return (
                <details className="ricevuta-piano space-y-2 border-t pt-3 text-sm" open={!rateRegistrate.length}>
                  <summary className="cursor-pointer font-medium">{t("Scadenze indicate in fattura")}{p.condizioni ? <span className="font-normal text-muted-foreground"> · {p.condizioni}</span> : null}</summary>
                  <p className="text-xs text-muted-foreground">{t("Importi e date previsti nel documento. I versamenti effettivi si consultano dalla barra delle azioni.")}</p>
                  {p.rate.length > 0 && (
                    <ul className="divide-y">
                      {p.rate.map((r, i) => (
                        <li key={i} className="flex flex-wrap justify-between gap-x-3 py-1">
                          <span>{p.rate.length > 1 ? `${t("Rata {numero}", { numero: i + 1 })} · ` : ""}{giorno(r.scadenza)}{r.metodo === "RiBa" ? ` · ${t("Ri.Ba. (ricevuta bancaria)")}` : r.metodo ? ` · ${r.metodo}` : ""}{r.pagataIl ? <span className="text-emerald-700">{" · "}{t("pagata il {data}", { data: String(giorno(r.pagataIl) ?? "") })}</span> : null}</span>
                          <span className="tabular-nums">{r.importo != null ? formatCurrency(r.importo) : "—"}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.cassa ? <p className="flex justify-between text-muted-foreground"><span>{t("Cassa previdenziale (nell'imponibile)")}</span><span className="tabular-nums">{formatCurrency(p.cassa)}</span></p> : null}
                  {p.bollo ? <p className="flex justify-between text-muted-foreground"><span>{t("Bollo")}</span><span className="tabular-nums">{formatCurrency(p.bollo)}</span></p> : null}
                  {p.ritenuta ? (
                    <p className="flex justify-between text-orange-700 dark:text-orange-300">
                      <span>{p.ritenuta.aliquota
                        ? t("Ritenuta d'acconto {aliquota}%: la versi tu con F24 (1040) il 16 del mese dopo il pagamento", { aliquota: p.ritenuta.aliquota.toLocaleString(intlCampo()) })
                        : t("Ritenuta d'acconto: la versi tu con F24 (1040) il 16 del mese dopo il pagamento")}</span>
                      <span className="tabular-nums">− {formatCurrency(p.ritenuta.importo)}</span>
                    </p>
                  ) : null}
                  {p.garanzia ? (
                    <p className="flex justify-between text-orange-700 dark:text-orange-300"><span>{t("Trattenuta a garanzia: si paga allo svincolo")}</span><span className="tabular-nums">{formatCurrency(p.garanzia)}</span></p>
                  ) : null}
                  {p.netto != null && (p.ritenuta || p.rate.length > 1) ? (
                    <p className="flex justify-between border-t pt-1 font-semibold"><span>{t("Da pagare al fornitore")}</span><span className="tabular-nums">{formatCurrency(p.netto)}</span></p>
                  ) : null}
                </details>
              );
            })()}
              </div>
              {contestoVisitato && companyId && <div hidden={!mostraFornitore}><ContestoFornitoreRicevuta companyId={companyId} fatturaId={String(f.id)}
                supplierId={f.fornitore_id ? String(f.fornitore_id) : null} piva={f.cedente_piva ? String(f.cedente_piva) : null}
                cf={f.cedente_cf ? String(f.cedente_cf) : null} paese={f.cedente_paese ? String(f.cedente_paese) : null}
                onApriFattura={(id) => {
                  if (contiRighe.salvando || contiRighe.modificati) {
                    toast.info(t("Ci sono conti non salvati"), { description: t("Usa «Salva conti della fattura» oppure «Annulla modifiche ai conti» prima di chiudere.") });
                    return;
                  }
                  if (pagamenti) {
                    toast.info(t("Prima chiudi il pagamento aperto"), { description: t("Torna a questa fattura e chiudi il pannello dei pagamenti prima di aprirne un'altra.") });
                    return;
                  }
                  if (fermoSulleQuote()) return;
                  setMostraFornitore(false);
                  onApriAltraFattura(id);
                }} /></div>}
            </section>
            </div>
            <dl className="ricevuta-totali-documento grid grid-cols-3 gap-2" aria-label={t("Importi del documento")}>
              {[["Imponibile", imponibile], ["IVA", iva], ["Totale documento", totale]].map(([titolo, valore]) => <div key={String(titolo)} className="rounded-lg bg-muted/40 p-3"><dt className="text-xs text-muted-foreground">{titolo}</dt><dd className="font-semibold tabular-nums">{formatCurrency(Number(valore))}</dd></div>)}
            </dl>
            {xmlFattura && <RiferimentiXmlRicevuta fattura={xmlFattura} />}
            {f.errore_xml ? <p role="status" className="text-xs text-muted-foreground">{String(f.errore_xml)} <Button variant="link" size="sm" onClick={aggiorna}>{t("Riprova XML")}</Button></p> : null}
            {typeof f.xml_raw === "string" && f.xml_raw.trim() && !xmlFattura && <p role="status" className="text-xs text-muted-foreground">{t("I dettagli dell’XML non sono leggibili. Consulta il file originale.")}</p>}

            {/* Righe */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5"><Receipt className="h-4 w-4" /> {t("Cosa fattura")}</h3>
              {righe.length === 0 ? (
                <p className="text-sm text-muted-foreground">{righeXmlNonAssociate.length ? t("Il dettaglio è disponibile nelle righe dell’XML.") : t("Il dettaglio delle righe non è arrivato con questa fattura: ci sono solo i totali.")}</p>
              ) : (
                <>
                {contiPerRiga ? <ProposteContiRighe conti={contiRighe} /> : null}
                {/* Sul telefono un elenco: in tabella la descrizione finiva su una colonna di tre parole. */}
                <ul className="elenco-telefono divide-y rounded-lg border sm:hidden">
                  {righe.map((r, i) => (
                    <li key={i} className="px-3 py-2 text-sm">
                      <p className="whitespace-pre-line">{righeXmlPerChiave.get(r.chiave)?.descrizione || r.descrizione || "—"}</p>
                      <CampiXmlRicevuta campi={righeXmlPerChiave.get(r.chiave)?.dettagli ?? []} />
                      <p className="mt-0.5 flex justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {righeXmlPerChiave.get(r.chiave)
                            ? `${righeXmlPerChiave.get(r.chiave)!.quantita} ${righeXmlPerChiave.get(r.chiave)!.unitaMisura} × ${monetaXml(righeXmlPerChiave.get(r.chiave)!.prezzoUnitario)}`
                            : r.quantita != null && r.prezzoUnitario != null
                            ? `${r.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 3 })} × ${formatCurrency(r.prezzoUnitario)}`
                            : ""}
                          {righeXmlPerChiave.get(r.chiave) ? ` · IVA ${righeXmlPerChiave.get(r.chiave)!.iva}` : ` · ${r.aliquota ? `IVA ${String(r.aliquota).replace(".", ",")}%` : nomeNatura(r.natura) ?? "IVA 0%"}`}
                        </span>
                        <span className="font-medium text-foreground tabular-nums">{righeXmlPerChiave.get(r.chiave) ? monetaXml(righeXmlPerChiave.get(r.chiave)!.importo) : formatCurrency(r.imponibile)}</span>
                      </p>
                      {contiPerRiga && r.imponibile !== 0 ? <div className="mt-1.5"><ContoRigaMenu chiave={r.chiave} conti={contiRighe} /></div> : null}
                      {cespitiPerRiga && (rigaPuoEssereCespite(r.descrizione, r.imponibile) || cespitiFattura.data?.has(r.chiave)) ? (
                        <div className="mt-1"><CespiteDaRiga companyId={companyId!} fatturaId={String(f.id)} chiave={r.chiave} descrizione={r.descrizione ?? ""} gia={cespitiFattura.data?.get(r.chiave)} /></div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto rounded-lg border sm:block">
                  <table aria-label={t("Cosa fattura")} className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">{t("Descrizione")}</th>
                        <th className="px-2 py-1.5 text-right font-medium">{t("Q.tà")}</th>
                        <th className="px-2 py-1.5 text-right font-medium">{t("Prezzo")}</th>
                        <th className="px-2 py-1.5 text-right font-medium">{t("Importo")}</th>
                        <th className="px-2 py-1.5 text-right font-medium">IVA</th>
                        {contiPerRiga ? <th className="px-2 py-1.5 text-left font-medium">{t("Conto di costo")}</th> : null}
                        {cespitiPerRiga ? <th className="px-2 py-1.5" /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {righe.map((r, i) => (
                        <tr key={i} className="border-t align-top">
                          <td className="px-2 py-1.5 whitespace-pre-line">{righeXmlPerChiave.get(r.chiave)?.descrizione || r.descrizione || "—"}
                            <CampiXmlRicevuta campi={righeXmlPerChiave.get(r.chiave)?.dettagli ?? []} />
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{righeXmlPerChiave.get(r.chiave) ? `${righeXmlPerChiave.get(r.chiave)!.quantita} ${righeXmlPerChiave.get(r.chiave)!.unitaMisura}` : r.quantita != null ? r.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 3 }) : ""}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{righeXmlPerChiave.get(r.chiave) ? monetaXml(righeXmlPerChiave.get(r.chiave)!.prezzoUnitario) : r.prezzoUnitario != null ? formatCurrency(r.prezzoUnitario) : ""}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{righeXmlPerChiave.get(r.chiave) ? monetaXml(righeXmlPerChiave.get(r.chiave)!.importo) : formatCurrency(r.imponibile)}</td>
                          <td className="px-2 py-1.5 text-right text-muted-foreground" title={nomeNatura(r.natura) ?? undefined}>
                            {righeXmlPerChiave.get(r.chiave)?.iva || (r.aliquota ? `${String(r.aliquota).replace(".", ",")}%` : r.natura?.toUpperCase().startsWith("N6") ? "RC" : r.natura ? r.natura : "0%")}
                          </td>
                          {contiPerRiga ? <td className="px-2 py-1">{r.imponibile !== 0 ? <ContoRigaMenu chiave={r.chiave} conti={contiRighe} /> : null}</td> : null}
                          {cespitiPerRiga ? (
                            <td className="px-2 py-1 text-right">{rigaPuoEssereCespite(r.descrizione, r.imponibile) || cespitiFattura.data?.has(r.chiave) ? <CespiteDaRiga companyId={companyId!} fatturaId={String(f.id)} chiave={r.chiave} descrizione={r.descrizione ?? ""} gia={cespitiFattura.data?.get(r.chiave)} /> : null}</td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </section>

            {xmlFattura && <>
              <RigheXmlAggiuntiveRicevuta righe={righeXmlNonAssociate} valuta={xmlFattura.valuta} />
              <AltriDatiXmlRicevuta fattura={xmlFattura} />
            </>}

            {/* Totali */}
            <section className="ml-auto w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">{t("Imponibile")}</span><span className="tabular-nums">{formatCurrency(imponibile)}</span></div>
              {aliquote.map((a, i) => (
                <div key={i} className="flex justify-between text-muted-foreground">
                  <span>{t("{aliquota} su {imponibile}", { aliquota: String(etichettaAliquota(a) ?? ""), imponibile: formatCurrency(a.imponibile) })}</span>
                  <span className="tabular-nums">{formatCurrency(a.imposta)}</span>
                </div>
              ))}
              {aliquote.length === 0 ? (
                <div className="flex justify-between"><span className="text-muted-foreground">IVA</span><span className="tabular-nums">{formatCurrency(iva)}</span></div>
              ) : null}
              <div className="flex justify-between border-t pt-1 text-base font-semibold">
                <span>{nota ? t("Totale nota di credito") : t("Totale")}</span>
                <span className="tabular-nums">{formatCurrency(totale)}</span>
              </div>
            </section>

            {/* La contabile del bonifico, il DDT, il contratto: si ritrovano dalla fattura. */}
            <AllegatiFattura companyId={companyId} madre={{ fatturaRicevutaId: String(f.id) }} />

            {f.note ? <p className="text-sm"><span className="text-muted-foreground">{t("Note:")} </span>{String(f.note)}</p> : null}
            <NoteInterneFattura tabella="fatture_ricevute" id={String(f.id)} companyId={companyId} valore={typeof f.note_interne === "string" ? f.note_interne : null}
              puoModificare={!permessi.solaLettura} chiaviDaAggiornare={["fatture-ricevute", "fattura-ricevuta-riepilogo"]} />


          </div>
        )}
        </div>
        <DialogFooter>
          {d && fatturaId && <Button variant="outline" size="sm" disabled={lettura.isPending} onClick={() => lettura.mutate({ id: fatturaId, daLeggere: !ricevutaDaLeggere({ stato: String(d.fattura.stato ?? ''), da_leggere: d.fattura.da_leggere as boolean | null | undefined }) })}>
            {ricevutaDaLeggere({ stato: String(d.fattura.stato ?? ''), da_leggere: d.fattura.da_leggere as boolean | null | undefined }) ? t("Segna come letta") : t("Segna come non letta")}
          </Button>}

          <Button variant="outline" onClick={chiudiRiepilogo}>{t("Chiudi riepilogo")}</Button>
          {!isLoading && d && f && (siPagaNelPannello ? <Button className="max-sm:order-first max-sm:!basis-full" disabled={perPagare.isPending} onClick={pagaFattura}>{d.costo ? t("Pagamenti e residuo") : t("Contabilizza e apri il pannello")}</Button> : <PagamentoRicevutaCella forma="pulsante" id={String(f.id)} numero={String(f.numero_fattura??'')} tipo={String(f.tipo_documento??'')} pagataIl={f.pagata_il?String(f.pagata_il):null} />)}
        </DialogFooter>
      </Contenuto>
    </Radice>}
    </>
  );
}
