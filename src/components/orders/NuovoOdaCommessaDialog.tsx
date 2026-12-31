import { condizioniPagamentoFornitore } from "@/lib/documentiOperativi/fornitore";
/**
 * «Nuovo ordine»: un popup solo per fare l'ordine d'acquisto (30/10/2026).
 * Come si ordina, a chi, cosa (articoli della commessa ancora da comprare e
 * righe libere), quando arriva. Nasce in bozza: l'invio al fornitore resta un
 * gesto della pagina dell'ordine.
 * Dal 25/12/2026 è lo stesso anche dall'elenco degli acquisti
 * (`sceglieCommessa`): lì prima si creava solo la testata, con cinque riquadri
 * da scorrere, e le righe si aggiungevano dopo in un'altra pagina.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, FileText, Loader2, Package, Plus, ScanText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle,  } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CampoNumeroNuovoOda } from "./CampoNumeroNuovoOda";
import { CommessaCombobox } from "./CommessaCombobox";
import { FornitoreCombobox } from "./FornitoreCombobox";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { messaggioErroreNumeroOda, numeroManualeOda } from "@/lib/acquisti/numerazioneOda";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { cn } from "@/lib/utils";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { useMaterialProcurement } from "@/hooks/useMaterialProcurement";
import { CAMPI_MATERIALE_ODA, pendingMaterials, type ProcurementItem } from "@/lib/orders/materialProcurement";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { queryKeys } from "@/lib/queryKeys";
import { ODA_ORIGINI, ODA_ORIGINE_INFO, type OdaOrigine } from "@/lib/odaOrigine";
import { formatCurrency } from "@/lib/formatters";
import { leggiImporto } from "@/lib/fatturazione/quoteOrdini";
import { testoDelNumero } from "@/lib/parseDecimalIT";
import {
  chiaveVoce, erroreNuovoOda, rigaLibera, righeDaElenco, righeDagliArticoli, righeInOrdine, righePerDatabase, totaliNuovoOda,
} from "@/lib/orders/nuovoOdaCommessa";
import { ArticleCombobox, type ArticleTemplateData } from "./ArticleCombobox";
import { caricaArticoliCatalogo } from "@/lib/listino/catalogoArticoli";
import { caricaVociListino } from "@/lib/listino/vociListino";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { abbinaFornitore, normalizzaNome, normalizzaPiva, type FornitoreInRubrica } from "@/lib/ddt/abbinaFornitore";
import { valoriArticoloAcquisto } from "@/lib/orders/articoloAcquisto";
import {
  confrontoTotaleDocumento, fornitoreDaDocumento, leggiDocumentoOda, propostaDaLettura, type OrdineFornitoreLetto,
} from "@/lib/orders/letturaOdaDocumento";
import { invalidaFornitori } from "@/lib/suppliers/cacheFornitori";
import { mimeDocumento } from "@/lib/ddt/preparaDocumento";
import { ACCEPT_DOCUMENTI_ODA, erroreDocumentoOda } from "@/lib/orders/importaTabellaOda";
import { chiaveRichiestaOda, leggiRichiestaOda, conservaRichiestaOda, completaRichiestaOda, improntaFileOda, creaOdaDocumentoAtomica, caricaDocumentoOdaGenerico, type RichiestaOdaDocumento } from "@/lib/orders/creaOdaDocumentoAtomica";
import { caricaDocumentoOda } from "@/lib/orders/documentoOda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { MemoriaCorrezioniBolla } from "@/components/ddt/MemoriaCorrezioniBolla";
import { economiaOda } from "@/lib/orders/economiaOda";
import { originaleRigaOda, rigaPerMemoriaOda, campiDaMemoriaOda, type OriginaleRigaOda, type RigaImportazioneOda } from "@/lib/orders/memoriaCorrezioniOda";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { AnteprimaLocaleOda } from "@/components/orders/AnteprimaLocaleOda";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string | null;
  initialOrigine?: OdaOrigine;
  orderCode?: string | null;
  /** Gli articoli materiali della commessa. */
  items: ProcurementItem[];
  /** Dall'elenco degli acquisti: la commessa si sceglie qui, con magazzino e numero, e alla fine si apre l'ordine. */
  sceglieCommessa?: boolean;
}

const NESSUN_ARTICOLO: ProcurementItem[] = [];

/** Una riga aperta e mai toccata. Quelle lette dal documento restano sempre. */
const rigaVuota = (r: RigaImportazioneOda) => !r.key.startsWith("doc:") && !r.order_item_id && !r.description.trim() && !!r.price_pending && r.quantity === 1;

interface ColonneRighe { modello: string; codice: boolean; scontoPct: boolean; scontoFisso: boolean; tabella: boolean }
/** Un campo vuoto o che non si legge tiene `NaN`, che ferma la bozza: sullo schermo è un campo senza numero. */
const scritto = (v: number | undefined) => (Number.isFinite(v) ? v : null);
const numeroTesto = (v: number) => testoDelNumero(scritto(v));

export function NuovoOdaCommessaDialog({ open, onOpenChange, orderId: orderIdFisso, orderCode: codiceFisso, items: itemsFissi, initialOrigine, sceglieCommessa = false }: Props) {
  const tr = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const { suppliers, isLoading: fornitoriInLettura, isError: fornitoriNonLetti, refetch: rileggiFornitori } = useOperationalSuppliers();
  const [commessa, setCommessa] = useState<{ id: string; codice: string | null } | null>(null);
  const [magazzino, setMagazzino] = useState<string | null>(null);
  const [numero, setNumero] = useState<{ scritto: string | null; anteprima: string | null }>({ scritto: null, anteprima: null });
  const orderId = sceglieCommessa ? commessa?.id ?? null : orderIdFisso;
  const orderCode = sceglieCommessa ? commessa?.codice ?? null : codiceFisso;
  // Gli articoli della commessa scelta qui: solo i materiali, le lavorazioni non si comprano.
  const articoliCommessa = useQuery({
    queryKey: ["nuovo-oda-articoli", companyId, orderId],
    queryFn: async () => (await readAllOrderRows((da, a) => supabase.from("order_items").select(CAMPI_MATERIALE_ODA)
      .eq("order_id", orderId!).eq("orders.company_id", companyId!).or("natura_riga.is.null,natura_riga.eq.materiale")
      .order("position").order("id").range(da, a))) as unknown as ProcurementItem[],
    enabled: sceglieCommessa && open && !!companyId && !!orderId,
    staleTime: 0,
  });
  const items = sceglieCommessa ? (orderId && articoliCommessa.data) || NESSUN_ARTICOLO : itemsFissi;
  const coverage = useMaterialProcurement(items);
  const daComprare = useMemo(() => pendingMaterials(items, coverage.data ?? []), [items, coverage.data]);

  const [origine, setOrigine] = useState<OdaOrigine | null>(initialOrigine ?? null);
  const [fornitore, setFornitore] = useState<string | null>(null);
  // Le righe degli articoli si ricavano da cosa resta da comprare; qui solo
  // quello che la persona ha cambiato (spunta, quantità, prezzo).
  const [modifiche, setModifiche] = useState<Record<string, Partial<RigaImportazioneOda>>>({});
  const [libere, setLibere] = useState<RigaImportazioneOda[]>(() => sceglieCommessa ? [rigaLibera("libera:0")] : []);
  const [consegna, setConsegna] = useState("");
  const [riferimento, setRiferimento] = useState("");
  const [note, setNote] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [contatore, setContatore] = useState(1);
  // «Incolla un elenco»: una cosa per riga, diventano righe dell'ordine.
  const [elencoAperto, setElencoAperto] = useState(false);
  const [elenco, setElenco] = useState("");
  // «Su documento» (24/11/2026): il modulo del fornitore o l'ordine firmato. Si legge e
  // precompila il popup; alla creazione diventa l'allegato dell'ordine e della commessa.
  const [documento, setDocumento] = useState<File | null>(null);
  const [lettura, setLettura] = useState<"no" | "leggo" | "letto" | "errore">("no");
  const [esitoLettura, setEsitoLettura] = useState<{ righe: number; abbinate: number; fornitoreLetto: string | null; fornitoreTrovato: boolean; avvisi: string[]; errore?: string } | null>(null);
  // Cambia a ogni lettura: le righe ripartono dai valori letti (i campi tengono il testo scritto).
  const [versione, setVersione] = useState(0);
  // La lettura intera: serve al confronto dei totali e a creare il fornitore che non c'è.
  const [documentoLetto, setDocumentoLetto] = useState<OrdineFornitoreLetto | null>(null);
  const [originali, setOriginali] = useState<Record<string, OriginaleRigaOda>>({});
  const [creoFornitore, setCreoFornitore] = useState(false);
  const creazioneFornitore = useRef<{ identita: string; id: string } | null>(null);
  const creazioneFornitoreInCorso = useRef(false);
  const inputDocumento = useRef<HTMLInputElement>(null);
  // Una lettura che arriva dopo «Togli», un altro file o la chiusura non tocca più il popup.
  const letturaInCorso = useRef(0);
  const abortLettura = useRef<AbortController | null>(null);
  const inInvio = useRef(false);
  const [richiestaPend, setRichiestaPend] = useState<RichiestaOdaDocumento | null>(null);
  const [erroreRecupero, setErroreRecupero] = useState<string | null>(null);
  const [revisione, setRevisione] = useState<string | null>(null);
  const storageKey = companyId && user?.id ? chiaveRichiestaOda(companyId, user.id, orderId) : null;
  useEffect(() => {
    if (!open || !storageKey) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try { setRichiestaPend(leggiRichiestaOda(sessionStorage, storageKey)); setErroreRecupero(null); }
      catch (e) { setErroreRecupero(messaggioErrore(e)); }
    });
    return () => { active = false; };
  }, [open, storageKey]);
  useEffect(() => () => { abortLettura.current?.abort(); letturaInCorso.current++; }, [open, companyId, user?.id, orderId]);

  // Catalogo e listino prodotti, con le stesse chiavi di cache del menu delle righe:
  // servono a riconoscere le voci dell'elenco incollato.
  const catalogo = useQuery({
    queryKey: ["article-templates", companyId],
    queryFn: () => caricaArticoliCatalogo(companyId!),
    enabled: open && !!companyId,
  });
  const listino = useQuery({
    queryKey: ["article-combobox-listino", companyId, "acquisto"],
    queryFn: () => caricaVociListino(companyId!, { uso: "acquisto" }),
    enabled: open && !!companyId,
  });
  const perNome = useMemo(() => {
    const m = new Map<string, ArticleTemplateData>();
    for (const t of [...(listino.data ?? []), ...(catalogo.data ?? [])]) m.set(chiaveVoce(t.name), t);
    return m;
  }, [catalogo.data, listino.data]);
  const daElenco = useMemo(() => righeDaElenco(elenco), [elenco]);
  const aggiungiElenco = () => {
    const nuove = daElenco.map((r, i) => {
      const t = perNome.get(chiaveVoce(r.description));
      const base = rigaLibera(`libera:${contatore + i}`);
      if (!t) return { ...base, ...r };
      const v = valoriArticoloAcquisto(t);
      return { ...base, ...r, description: t.name, unit_of_measure: r.unit_of_measure !== "pz" ? r.unit_of_measure : v.unit_of_measure,
        unit_price: v.unit_price, price_pending: !(v.unit_price > 0), vat_rate: v.vat_rate };
    });
    setLibere((rr) => [...rr.filter((r) => !rigaVuota(r)), ...nuove]);
    setContatore((c) => c + nuove.length);
    setElenco("");
    setElencoAperto(false);
  };

  const attivi = useMemo(() => suppliers.filter((s) => s.is_active), [suppliers]);
  const nomeFornitore = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  // Spuntati in partenza gli articoli del fornitore scelto.
  const articoli = useMemo(
    () => righeDagliArticoli(daComprare, fornitore).map((r) => ({ ...r, ...modifiche[r.key] })),
    [daComprare, fornitore, modifiche],
  );
  // Una riga aperta e mai toccata non è un errore: semplicemente non entra nell'ordine.
  const righe = useMemo(() => [...articoli, ...libere.filter((r) => !rigaVuota(r))], [articoli, libere]);

  const chiudi = (v: boolean) => {
    if (salvando) return;
    if (!v) {
      setCommessa(null); setMagazzino(null); setNumero({ scritto: null, anteprima: null });
      setOrigine(null); setFornitore(null); setModifiche({}); setLibere(sceglieCommessa ? [rigaLibera("libera:0")] : []); setConsegna(""); setRiferimento(""); setNote("");
      setElenco(""); setElencoAperto(false);
      abortLettura.current?.abort(); setRevisione(null); setDocumento(null); setLettura("no"); setEsitoLettura(null); setDocumentoLetto(null); letturaInCorso.current++;
    }
    onOpenChange(v);
  };

  const cambia = (key: string, patch: Partial<RigaImportazioneOda>) => {
    if (key.startsWith("art:")) setModifiche((m) => ({ ...m, [key]: { ...m[key], ...patch } }));
    else setLibere((rr) => rr.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const leggi = async (file: File) => {
    if (!companyId) return;
    abortLettura.current?.abort();
    const controller = new AbortController(); abortLettura.current = controller;
    const turno = ++letturaInCorso.current;
    setRevisione(null); setOriginali({}); setFornitore(null); setConsegna(""); setRiferimento(""); setNote(""); setModifiche({});
    setLibere(rr => rr.filter(r => !r.key.startsWith("doc:")));
    setLettura("leggo");
    setEsitoLettura(null);
    setDocumentoLetto(null);
    try {
      const letto = await leggiDocumentoOda(file, companyId, controller.signal);
      if (turno !== letturaInCorso.current) return;
      const p = propostaDaLettura(letto, attivi, righeDagliArticoli(daComprare, null));
      if (p.fornitore) setFornitore(p.fornitore.id);
      if (p.consegna) setConsegna(p.consegna);
      if (p.riferimento) setRiferimento(p.riferimento);
      if (letto.note) setNote(letto.note);
      setModifiche(p.modificheArticoli);
      // Una seconda lettura sostituisce le righe della prima, non le raddoppia.
      const nuove = p.libere.map((r, i) => ({ ...r, key: `doc:${contatore + i}` }));
      setLibere((rr) => [...rr.filter((r) => !r.key.startsWith("doc:") && !rigaVuota(r)), ...nuove]);
      setContatore((c) => c + nuove.length);
      const originaliLetti: Record<string, OriginaleRigaOda> = {};
      for (const r of righeDagliArticoli(daComprare, null)) {
        const patch = p.modificheArticoli[r.key];
        if (patch?.scelta) originaliLetti[r.key] = originaleRigaOda({ ...r, ...patch });
      }
      for (const r of nuove) originaliLetti[r.key] = originaleRigaOda(r);
      setOriginali(originaliLetti);
      setVersione((v) => v + 1);
      setDocumentoLetto(letto);
      setEsitoLettura({ righe: letto.righe.length, abbinate: p.abbinate, fornitoreLetto: p.fornitoreLetto, fornitoreTrovato: !!p.fornitore, avvisi: p.avvisi });
      setLettura("letto");
    } catch (e) {
      if (turno !== letturaInCorso.current) return;
      setEsitoLettura({ righe: 0, abbinate: 0, fornitoreLetto: null, fornitoreTrovato: false, avvisi: [], errore: messaggioErrore(e) });
      setLettura("errore");
    }
  };

  const scegliDocumento = (file: File | undefined) => {
    if (inputDocumento.current) inputDocumento.current.value = "";
    if (!file) return;
    const problema = erroreDocumentoOda(file);
    if (problema) { toast.error(tr("Documento non caricato"), { description: problema }); return; }
    setDocumento(file);
    void leggi(file);
  };

  const aggiungiFornitore = async () => {
    const nuovo = documentoLetto && companyId ? fornitoreDaDocumento(documentoLetto, companyId) : null;
    if (!nuovo || creoFornitore || creazioneFornitoreInCorso.current) return;
    const identita = JSON.stringify([user?.id, nuovo]);
    if (creazioneFornitore.current?.identita !== identita) creazioneFornitore.current = { identita, id: crypto.randomUUID() };
    const id = creazioneFornitore.current.id;
    creazioneFornitoreInCorso.current = true;
    setCreoFornitore(true);
    try {
      const rileggi = async () => {
        let rubrica: FornitoreInRubrica[];
        try {
          rubrica = await loadCatalogPages<FornitoreInRubrica>((da, a) => supabase.from("suppliers")
            .select("id,name,vat_number,fiscal_code").eq("company_id", nuovo.company_id).order("id").range(da, a));
        } catch { throw new Error(tr("Verifica dei fornitori non disponibile. Riprova: nessuna nuova anagrafica verrà creata senza verifica.")); }
        const trovato = abbinaFornitore({ fornitoreNome: nuovo.name, fornitorePiva: nuovo.vat_number, fornitoreCodiceFiscale: nuovo.fiscal_code }, rubrica);
        if (trovato) return trovato.id;
        const piva = normalizzaPiva(nuovo.vat_number);
        const cf = nuovo.fiscal_code?.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (rubrica.some(f => f.id === id || normalizzaNome(f.name) === normalizzaNome(nuovo.name)
          || (piva && normalizzaPiva(f.vat_number) === piva)
          || (cf && f.fiscal_code?.toUpperCase().replace(/[^A-Z0-9]/g, "") === cf))) {
          throw new Error(tr("Fornitori omonimi o dati fiscali in conflitto. Seleziona l'anagrafica corretta dalla rubrica."));
        }
        return null;
      };
      let scelto = await rileggi();
      let creato = false;
      if (!scelto) {
        // Il PK resta uguale nel retry: una risposta persa non crea una seconda
        // anagrafica. Prima si recupera sempre l'esito con una lettura fresca.
        try {
          const { data, error } = await supabase.from("suppliers").insert({ ...nuovo, id } as never).select("id").single();
          if (error) throw error;
          if (!data || typeof (data as { id?: unknown }).id !== "string") throw new Error("Esito creazione non confermato");
          scelto = (data as { id: string }).id;
          creato = true;
        } catch (e) {
          if ((e as { code?: string })?.code === "42501") throw new Error(tr("Non hai il permesso di aggiungere fornitori: chiedi all'amministratore."), { cause: e });
          scelto = await rileggi();
          if (!scelto) throw new Error(tr("Esito della creazione non confermato. Riprova per recuperare la stessa anagrafica."), { cause: e });
        }
      }
      await invalidaFornitori(qc);
      setFornitore(scelto);
      setEsitoLettura((e) => (e ? { ...e, fornitoreTrovato: true } : e));
      toast.success(creato ? tr("{nome} aggiunto ai fornitori", { nome: nuovo.name }) : tr("Fornitore già presente: selezionata l'anagrafica esistente."), { description: tr("Completa la scheda (indirizzo, pagamento) dalla rubrica quando serve.") });
    } catch (e) {
      toast.error(tr("Fornitore non aggiunto"), { description: messaggioErrore(e) });
    } finally {
      creazioneFornitoreInCorso.current = false;
      setCreoFornitore(false);
    }
  };

  let errore = erroreNuovoOda({ fornitore, origine, righe });
  const fuoriPrecisione = righeInOrdine(righe).some(row => {
    const r = row as RigaImportazioneOda;
    const esatto = (n: number, scale: number) => Number.isFinite(n) && Math.abs(n * scale - Math.round(n * scale)) < 0.000001;
    return !esatto(r.unit_price,10000) || !esatto(r.vat_rate,100) || !esatto(r.discount_percent ?? 0,100) || !esatto(r.discount_fixed ?? 0,100)
      || (r.discount_percent ?? 0) < 0 || (r.discount_percent ?? 0) > 100 || (r.discount_fixed ?? 0) < 0;
  });
  if (fuoriPrecisione) errore = errore || tr("Controlla le righe: prezzi fino a 4 decimali; IVA, sconti percentuali e sconti in euro fino a 2 decimali. Gli sconti devono essere validi e non negativi.");
  let totali = totaliNuovoOda(righe);
  try { totali = economiaOda(righeInOrdine(righe)); }
  catch (e) { errore = errore || messaggioErrore(e); }
  const confronto = documentoLetto ? confrontoTotaleDocumento(documentoLetto, totali) : null;
  const quante = righeInOrdine(righe).length;
  const perMemoria = righe.filter(r => r.scelta && originali[r.key]);

  // L'approvazione vale per i dati attualmente visibili, non per una lettura precedente.
  const revisioneKey = JSON.stringify({ fornitore, consegna, riferimento, note, righe: righeInOrdine(righe), documento: documento?.name });
  const richiedeRevisione = !!documento;
  const revisioneConfermata = !richiedeRevisione || revisione === revisioneKey;
  const invia = async (request: RichiestaOdaDocumento, key: string) => {
    const nuovo = await creaOdaDocumentoAtomica(request);
    completaRichiestaOda(sessionStorage, key, request.p_request_id);
    setRichiestaPend(null);
    // Magazzino e numero scritti a mano non passano dalla funzione che crea l'ordine: si mettono sulla bozza appena nata.
    const scelti = {
      ...(request.p_testata.delivery_warehouse_id ? { delivery_warehouse_id: request.p_testata.delivery_warehouse_id as string } : {}),
      ...(request.p_testata.oda_number ? { oda_number: request.p_testata.oda_number as string } : {}),
    };
    if (Object.keys(scelti).length) {
      if (nuovo.riutilizzata) toast.warning(tr("Controlla magazzino e numero nella pagina dell'ordine."));
      else {
        const { error } = await supabase.from("purchase_orders").update(scelti).eq("id", nuovo.poId).eq("company_id", request.p_company_id).select("id").single();
        if (error) toast.error(tr("Ordine creato, ma magazzino o numero non sono stati salvati"), {
          description: scelti.oda_number ? messaggioErroreNumeroOda(error, scelti.oda_number) : messaggioErrore(error) });
      }
    }
    setCommessa(null); setMagazzino(null); setNumero({ scritto: null, anteprima: null });
    setOrigine(null); setFornitore(null); setModifiche({}); setLibere(sceglieCommessa ? [rigaLibera("libera:0")] : []); setConsegna(""); setRiferimento(""); setNote("");
    setElenco(""); setElencoAperto(false); setDocumento(null); setDocumentoLetto(null); setEsitoLettura(null); setLettura("no"); setRevisione(null);
    toast.success(nuovo.riutilizzata ? tr("Documento già importato: apri l'ordine esistente") : tr("Bozza d'ordine creata"), {
      action: { label: tr("Apri"), onClick: () => navigate(`/azienda/ordini-acquisto/${nuovo.poId}`) },
    });
    refreshMaterialQueries(qc);
    qc.invalidateQueries({ queryKey: ["linked-purchase-orders", request.p_order_id] });
    qc.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
    if (sceglieCommessa) navigate(`/azienda/ordini-acquisto/${nuovo.poId}`);
    return nuovo;
  };
  const recupera = async () => {
    if (!richiestaPend || !storageKey || inInvio.current || richiestaPend.p_company_id !== companyId || richiestaPend.p_order_id !== orderId) return;
    inInvio.current = true; setSalvando(true);
    try { await invia(richiestaPend, storageKey); onOpenChange(false); }
    catch (e) { toast.error(tr("Esito ancora da verificare"), { description: messaggioErrore(e) }); }
    finally { inInvio.current = false; setSalvando(false); }
  };
  const crea = async () => {
    if (errore || !companyId || !user?.id || !fornitore || !origine || inInvio.current || !storageKey || richiestaPend || erroreRecupero || !revisioneConfermata || lettura === "leggo") return;
    inInvio.current = true; setSalvando(true);
    let persisted: RichiestaOdaDocumento | null = null;
    try {
      if (leggiRichiestaOda(sessionStorage, storageKey)) throw new Error("Recupera l'esito del tentativo precedente prima di creare un nuovo ordine.");
      // Upload fallito: non creare una bozza senza il documento che si sta importando.
      const hash = documento ? await improntaFileOda(documento) : null;
      const requestId = crypto.randomUUID();
      const caricato = documento ? (orderId ? await caricaDocumentoOda(orderId, documento) : await caricaDocumentoOdaGenerico(companyId, requestId, documento)) : null;
      const numeroScelto = numeroManualeOda(numero.scritto, numero.anteprima);
      const datiFornitore = suppliers.find(s => s.id === fornitore);
      const condizioni = documentoLetto?.pagamento || condizioniPagamentoFornitore(datiFornitore || {});
      const request: RichiestaOdaDocumento = {
        p_company_id: companyId, p_order_id: orderId, p_supplier_id: fornitore, p_request_id: requestId, p_source_sha256: hash,
        p_testata: { origine, ...(magazzino ? { delivery_warehouse_id: magazzino } : {}), ...(numeroScelto ? { oda_number: numeroScelto } : {}), payment_terms: condizioni === "Da definire con il fornitore" ? null : condizioni,
          payment_method: datiFornitore?.payment_method || null, expected_delivery_date: (origine !== "negozio" && consegna) || null,
          supplier_reference: riferimento.trim() || null, attachment_url: caricato,
          notes: [note.trim(), orderId ? `Generato da commessa ${orderCode || ""}`.trim() : ""].filter(Boolean).join(" · "),
          ...(documento ? { file_name: documento.name, file_size: documento.size, file_type: mimeDocumento(documento) || documento.type || "application/octet-stream" } : {}) },
        p_righe: righePerDatabase(righe, companyId, "").map(({ company_id: _company, purchase_order_id: _po, ...r }, i) => ({...r, sku: (righeInOrdine(righe)[i] as RigaImportazioneOda).sku ?? null,
          discount_percent:(righeInOrdine(righe)[i] as RigaImportazioneOda).discount_percent ?? 0,
          discount_fixed:(righeInOrdine(righe)[i] as RigaImportazioneOda).discount_fixed ?? 0,
          discount_excluded:(righeInOrdine(righe)[i] as RigaImportazioneOda).discount_excluded ?? false})),
      };
      conservaRichiestaOda(sessionStorage, storageKey, request);
      persisted = request; setRichiestaPend(request);
      await invia(request, storageKey);
      onOpenChange(false);
    } catch (e) {
      // Errori SQL espliciti implicano rollback; rete, timeout e risposte malformate restano recuperabili.
      const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
      if (persisted && /^(22|23|42|PT)/.test(code)) {
        completaRichiestaOda(sessionStorage, storageKey, persisted.p_request_id); setRichiestaPend(null);
      }
      toast.error(tr(persisted ? "Creazione da verificare" : "Ordine non creato"), { description: messaggioErrore(e) });
    } finally { inInvio.current = false; setSalvando(false); }
  };

  const presente = (campo: "sku" | "discount_percent" | "discount_fixed") => libere.some((r) => r[campo] !== undefined);
  const colonne: ColonneRighe = {
    codice: presente("sku"), scontoPct: presente("discount_percent"), scontoFisso: presente("discount_fixed"), tabella: !documento, modello: "",
  };
  colonne.modello = ["1.25rem", "minmax(12rem,1fr)", colonne.codice && "7rem", "5.5rem", "4.5rem", "7rem",
    colonne.scontoPct && "4.5rem", colonne.scontoFisso && "5rem", "4rem", "8rem", "2rem"].filter(Boolean).join(" ");
  const chiediDocumento = origine ? ODA_ORIGINE_INFO[origine].vuoleDocumento : false;
  const leggoArticoli = !!orderId && (coverage.isPending || (sceglieCommessa && articoliCommessa.isPending));
  const articoliNonLetti = !!orderId && (coverage.isError || (sceglieCommessa && articoliCommessa.isError));
  const parziale = righeInOrdine(righe).some((r) => r.price_pending && r.unit_price === 0);
  const togliDocumento = () => { abortLettura.current?.abort(); setRevisione(null); setDocumento(null); setLettura("no"); setEsitoLettura(null); setDocumentoLetto(null); letturaInCorso.current++; };

  return (
    <Dialog open={open} onOpenChange={chiudi}>
      <DialogContent struttura="scorrevole" ampiezza={documento ? undefined : "spazio"} className={cn("max-h-[92dvh] gap-3", documento && "sm:max-w-3xl lg:max-w-[min(96vw,1500px)]")}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-4 w-4 text-primary" />
            {tr("Nuovo ordine d'acquisto")}
          </DialogTitle>
          <DialogDescription>
            {sceglieCommessa ? tr("Nasce in bozza: lo controlli e lo mandi al fornitore dalla pagina dell'ordine.")
              : orderId ? tr("Per la commessa {codice}. Nasce in bozza: lo invii al fornitore dalla pagina dell'ordine.", { codice: orderCode || "selezionata" }) : tr("Acquisto generico. Controlla il documento e crea la bozza, poi imposta le destinazioni dalla pagina dell'ordine.")}
          </DialogDescription>
        </DialogHeader>

        {(richiestaPend || erroreRecupero) && <div role="alert" className="rounded-md border border-orange-200 bg-card p-3 text-sm">
          <p>{erroreRecupero || tr("Un tentativo precedente non ha un esito confermato. Recuperalo prima di creare un altro ordine.")}</p>
          {richiestaPend && <Button variant="outline" disabled={salvando} onClick={() => void recupera()}>{tr("Recupera esito")}</Button>}
        </div>}
        <div className={documento ? "grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" : "min-w-0"}>
        {documento && <AnteprimaLocaleOda file={documento} aperto={open} />}
        <div className="min-w-0" aria-label={documento ? tr("Revisione dei dati dell'ordine") : undefined}>
        <fieldset disabled={salvando || !!richiestaPend || !!erroreRecupero} className="min-w-0 space-y-4">
        <input ref={inputDocumento} type="file" accept={ACCEPT_DOCUMENTI_ODA} className="hidden" aria-label={tr("File del documento d'ordine")}
          onChange={(e) => scegliDocumento(e.target.files?.[0])} />
        <section className="space-y-1.5" aria-label={tr("A che punto è l'ordine?")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{tr("A che punto è l'ordine?")}</p>
            {!chiediDocumento && !documento && (
              <Button type="button" size="sm" variant="outline" onClick={() => { setOrigine("documento"); inputDocumento.current?.click(); }}>
                <ScanText className="h-3.5 w-3.5" /> {tr("Importa da PDF, foto o Excel / CSV")}
              </Button>
            )}
          </div>
          {/* Al computer ogni scelta porta sotto cosa succede; al telefono restano i titoli, e la spiegazione è quella della scelta fatta. */}
          <div className={cn("flex flex-wrap gap-1.5 md:grid", documento ? "md:grid-cols-2" : "md:grid-cols-3 xl:grid-cols-5")}>
            {ODA_ORIGINI.map((o) => {
              const info = ODA_ORIGINE_INFO[o];
              const Icona = info.icona;
              const scelto = origine === o;
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={scelto}
                  onClick={() => setOrigine(o)}
                  className={cn("flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:items-start md:py-2",
                    scelto ? "border-primary bg-orange-50 dark:bg-orange-500/15" : "hover:bg-muted")}
                >
                  <Icona className={cn("h-4 w-4 shrink-0 md:mt-0.5", scelto ? "text-primary" : "text-muted-foreground")} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium leading-5">{tr(info.titoloBreve)}</span>
                    <span className="hidden text-xs leading-4 text-muted-foreground md:block">{tr(info.cosaSuccede)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {origine && <p className="text-xs text-muted-foreground md:hidden">{tr(ODA_ORIGINE_INFO[origine].cosaSuccede)}</p>}
        </section>

        {origine && chiediDocumento && (
          <section className="space-y-1.5 rounded-xl border-2 border-dashed border-primary/30 bg-primary/[0.04] px-3 py-2" aria-label={tr("Documento dell'ordine")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>{tr(ODA_ORIGINE_INFO[origine].documentoLabel ?? "Documento")}</Label>
              <div className="flex gap-2">
                {documento && lettura !== "leggo" && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => void leggi(documento)}>
                    <ScanText className="h-3.5 w-3.5" /> {tr("Rileggi")}
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" disabled={lettura === "leggo" || salvando} onClick={() => inputDocumento.current?.click()}>
                  <Upload className="h-3.5 w-3.5" /> {documento ? tr("Cambia file") : tr("Carica PDF, foto o Excel / CSV")}
                </Button>
              </div>
            </div>
            {!documento ? (
              <p className="text-xs text-muted-foreground">
                {tr("Lo leggiamo e compiliamo fornitore, righe, prezzi, IVA e consegna: controlli tutto prima di creare la bozza. Se non ce l'hai, compila a mano.")}
              </p>
            ) : (
              <div className="space-y-1 text-sm">
                <p className="flex min-w-0 items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{documento.name}</span>
                  <button type="button" className="ml-auto text-xs text-muted-foreground underline" onClick={togliDocumento}>{tr("Togli")}</button>
                </p>
                {lettura === "leggo" && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Leggo il documento…")}</p>}
                {lettura === "errore" && esitoLettura?.errore && (
                  <p role="alert" className="text-xs text-red-600">{tr("Lettura non riuscita: {errore} Il file resta allegato: compila i campi a mano.", { errore: esitoLettura.errore })}</p>
                )}
                {lettura === "letto" && esitoLettura && (
                  <div className="space-y-0.5 text-xs text-muted-foreground" role="status">
                    <p>
                      {tr(esitoLettura.righe === 1 ? "Letto: {n} riga" : "Letto: {n} righe", { n: esitoLettura.righe })}
                      {esitoLettura.abbinate > 0 ? tr(", {n} abbinate agli articoli della commessa", { n: esitoLettura.abbinate }) : ""}{tr(". Controlla i campi qui sotto.")}
                    </p>
                    {esitoLettura.fornitoreLetto && !esitoLettura.fornitoreTrovato && (
                      <div className="flex flex-wrap items-center gap-2 text-orange-800">
                        <span>{tr("Fornitore sul documento: {nome}. Non l'ho trovato con certezza in rubrica: sceglilo dall'elenco.", { nome: esitoLettura.fornitoreLetto })}</span>
                        {documentoLetto?.fornitore.nome && (
                          <Button type="button" size="sm" variant="outline" className="h-7" disabled={creoFornitore} onClick={() => void aggiungiFornitore()}>
                            {creoFornitore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                            {tr("Aggiungi ai fornitori")}
                          </Button>
                        )}
                      </div>
                    )}
                    {esitoLettura.avvisi.map((a) => <p key={a} className="text-orange-800">{a}</p>)}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <section className={cn("grid gap-3 sm:grid-cols-2", !documento && (sceglieCommessa ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_10rem_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,1.4fr)_10rem_minmax(0,1.2fr)]"))}>
          <div className="space-y-1">
            <Label>{tr("Fornitore")}</Label>
            <FornitoreCombobox fornitori={attivi} value={fornitore ?? ""} onChange={setFornitore}
              isLoading={fornitoriInLettura} isError={fornitoriNonLetti} onRetry={() => void rileggiFornitori?.()} />
          </div>
          {sceglieCommessa && (
            <div className="space-y-1">
              <Label>{tr("Commessa")}</Label>
              <CommessaCombobox value={orderId} disabled={lettura === "leggo"}
                onChange={(id) => { setCommessa(id ? { id, codice: null } : null); setModifiche({}); }}
                onSelection={(c) => setCommessa(c ? { id: c.id, codice: c.order_code } : null)} />
            </div>
          )}
          {origine !== "negozio" && <div className="space-y-1">
            <Label htmlFor="nuovo-oda-consegna">{tr("Consegna prevista")}</Label>
            <Input id="nuovo-oda-consegna" type="date" value={consegna} onChange={(e) => setConsegna(e.target.value)} />
          </div>}
          {sceglieCommessa ? (
            <div className="space-y-1">
              <Label>{origine === "negozio" ? tr("Magazzino in cui scaricare") : tr("Consegna in magazzino")}</Label>
              <WarehouseSelect value={magazzino} onChange={setMagazzino} nullable placeholder={tr("Magazzino predefinito")} />
            </div>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="nuovo-oda-rif">{tr("Riferimento del fornitore")}</Label>
              <Input id="nuovo-oda-rif" placeholder={tr("N. ordine sul sito, preventivo, scontrino…")} value={riferimento} onChange={(e) => setRiferimento(e.target.value)} />
            </div>
          )}
        </section>

        <section className="space-y-2" aria-label={tr("Righe dell'ordine")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{tr("Cosa ordini")}
              {orderId && !articoliNonLetti && <span className="ml-2 text-xs font-normal text-muted-foreground">
                {leggoArticoli ? tr("Controllo cosa è già ordinato…") : tr("{n} da comprare", { n: articoli.length })}
              </span>}
            </p>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setElencoAperto((v) => !v)} aria-expanded={elencoAperto}>
                <ClipboardList className="h-3.5 w-3.5" /> {tr("Incolla un elenco")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => { setLibere((rr) => [...rr, rigaLibera(`libera:${contatore}`)]); setContatore((c) => c + 1); }}>
                <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi riga")}
              </Button>
            </div>
          </div>
          {elencoAperto && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
              <Label htmlFor="nuovo-oda-elenco" className="text-xs text-muted-foreground">
                {tr("Una cosa per riga, con la quantità davanti o in fondo: «10 sacchi cemento», «tubo 32 x 5», «2,5 mq rete». Le voci con lo stesso nome di un prodotto del listino prendono unità e prezzo da lì.")}
              </Label>
              <Textarea id="nuovo-oda-elenco" rows={5} value={elenco} onChange={(e) => setElenco(e.target.value)}
                placeholder={"10 sacchi cemento 32,5\n5 pz tubo pvc 32\nsilicone trasparente x 6"} />
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{tr(daElenco.length === 1 ? "{n} riga" : "{n} righe", { n: daElenco.length })}{daElenco.length > 0 ? ` · ${tr("{n} dal listino", { n: daElenco.filter((r) => perNome.has(chiaveVoce(r.description))).length })}` : ""}</span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="ghost" onClick={() => { setElenco(""); setElencoAperto(false); }}>{tr("Annulla")}</Button>
                  <Button type="button" size="sm" variant="outline" onClick={aggiungiElenco} disabled={daElenco.length === 0}>
                    {daElenco.length ? tr(daElenco.length === 1 ? "Aggiungi {n} riga" : "Aggiungi {n} righe", { n: daElenco.length }) : tr("Aggiungi righe")}
                  </Button>
                </div>
              </div>
            </div>
          )}
          {articoliNonLetti && (
            <p role="alert" className="text-sm text-orange-800">{tr("Non riesco a leggere gli articoli della commessa: chiudi e riprova prima di ordinare, così non compri due volte.")}</p>
          )}
          {articoli.length + libere.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
              {leggoArticoli ? tr("Controllo cosa è già ordinato…") : tr("Nessun articolo della commessa resta da comprare. Aggiungi una riga o incolla un elenco.")}
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              {colonne.tabella && (
                <div aria-hidden="true" style={{ gridTemplateColumns: colonne.modello }} className="hidden items-center gap-x-2 border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground lg:grid">
                  <span /><span>{tr("Articolo")}</span>
                  {colonne.codice && <span>{tr("Codice")}</span>}
                  <span className="text-right">{tr("Quantità")}</span><span>{tr("Unità")}</span><span className="text-right">{tr("Prezzo €")}</span>
                  {colonne.scontoPct && <span className="text-right">{tr("Sconto %")}</span>}
                  {colonne.scontoFisso && <span className="text-right">{tr("Sconto €")}</span>}
                  <span className="text-right">{tr("IVA %")}</span><span className="text-right">{tr("Totale senza IVA")}</span><span />
                </div>
              )}
              <div className="divide-y">
                {articoli.map((r) => (
                  <RigaModificabile
                    key={`${r.key}:${versione}`}
                    riga={r}
                    conSpunta
                    colonne={colonne}
                    nota={r.fornitore_articolo && r.fornitore_articolo !== fornitore ? tr("di solito da {fornitore}", { fornitore: nomeFornitore.get(r.fornitore_articolo) ?? tr("un altro fornitore") }) : null}
                    onCambia={(p) => cambia(r.key, p)}
                  />
                ))}
                {libere.map((r) => (
                  <RigaModificabile
                    key={r.key}
                    riga={r}
                    fornitore={fornitore}
                    colonne={colonne}
                    onCambia={(p) => cambia(r.key, p)}
                    onTogli={() => setLibere((rr) => rr.filter((x) => x.key !== r.key))}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        <section className={cn("grid gap-3", sceglieCommessa && "sm:grid-cols-2", sceglieCommessa && !documento && "lg:grid-cols-[14rem_minmax(0,1fr)_minmax(0,1.6fr)]")}>
          {sceglieCommessa && <>
            <CampoNumeroNuovoOda supplierId={fornitore} value={numero.scritto} onChange={(s, anteprima) => setNumero({ scritto: s, anteprima })} />
            <div className="space-y-1">
              <Label htmlFor="nuovo-oda-rif">{tr(origine === "negozio" ? "Numero scontrino" : "Riferimento del fornitore")}</Label>
              <Input id="nuovo-oda-rif" placeholder={tr("N. ordine sul sito, preventivo, scontrino…")} value={riferimento} onChange={(e) => setRiferimento(e.target.value)} />
            </div>
          </>}
          <div className={cn("space-y-1", sceglieCommessa && "sm:max-lg:col-span-2")}>
            <Label htmlFor="nuovo-oda-note">{tr("Note")}</Label>
            <Textarea id="nuovo-oda-note" rows={1} className="!min-h-10" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </section>

        {confronto && (
          <p role="status" className={`text-xs ${confronto.torna ? "text-emerald-700" : "text-orange-800"}`}>
            {confronto.torna
              ? tr(confronto.voce === "imponibile" ? "L'imponibile torna con il documento ({importo})." : "Il totale torna con il documento ({importo}).", { importo: formatCurrency(confronto.documento) })
              : tr(confronto.voce === "imponibile"
                ? "Sul documento l'imponibile è {documento}, le righe fanno {righe}: controlla quantità, prezzi o righe mancanti."
                : "Sul documento il totale è {documento}, le righe fanno {righe}: controlla quantità, prezzi o righe mancanti.",
                { documento: formatCurrency(confronto.documento), righe: formatCurrency(confronto.righe) })}
          </p>
        )}
        {documentoLetto && !!perMemoria.length && <MemoriaCorrezioniBolla documento="ordine" companyId={companyId} supplierId={fornitore}
          disabled={salvando || !!richiestaPend} righe={perMemoria.map((r,i) => rigaPerMemoriaOda(r, originali[r.key], i + 1))}
          onRigheChange={nuove => nuove.forEach((r,i) => { if(perMemoria[i]) cambia(perMemoria[i].key,campiDaMemoriaOda(r)); })} />}
        {documento && <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
          <Checkbox checked={revisioneConfermata} onCheckedChange={v => setRevisione(v === true ? revisioneKey : null)} />
          <span>{tr("Ho confrontato fornitore, quantità, prezzi, IVA e totale con il documento originale, comprese le differenze segnalate.")}</span>
        </label>}
        </fieldset>
        </div>
        </div>

        <DialogFooter className="items-center max-sm:flex-col max-sm:items-stretch max-sm:gap-2 sm:justify-between">
          {/* Il totale e il motivo per cui non si può ancora creare stanno accanto al pulsante: sempre in vista. */}
          <div role="group" aria-label={tr("Totale dell'ordine")} className="min-w-0 flex-1 text-sm max-sm:w-full">
            <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
              <strong className="text-lg">{formatCurrency(totali.totale)}</strong>
              <span className="text-xs text-muted-foreground">{tr(quante === 1 ? "{n} riga" : "{n} righe", { n: quante })} · {tr("{imponibile} + IVA {iva}", { imponibile: formatCurrency(totali.imponibile), iva: formatCurrency(totali.iva) })}</span>
              {parziale && <span className="text-xs text-orange-800">{tr("Totale parziale · prezzi da confermare")}</span>}
            </p>
            {errore
              ? <p role={fornitore || origine ? "alert" : "status"} className="text-xs text-muted-foreground">{tr(errore)}</p>
              : !revisioneConfermata && <p role="status" className="text-xs text-muted-foreground">{tr("Conferma il confronto con il documento per creare la bozza.")}</p>}
          </div>
          <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:flex-1 [&>button]:whitespace-nowrap">
            <Button variant="outline" onClick={() => chiudi(false)} disabled={salvando}>{tr("Annulla")}</Button>
            <Button onClick={() => void crea()} disabled={!!errore || salvando || lettura === "leggo" || !!richiestaPend || !!erroreRecupero || !revisioneConfermata || articoliNonLetti}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {tr("Crea la bozza")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RigaModificabile({
  riga, conSpunta, nota, fornitore, colonne, onCambia, onTogli,
}: {
  riga: RigaImportazioneOda;
  conSpunta?: boolean;
  /** Le colonne della tabella; null = scheda impilata (telefono, o finestra divisa col documento). */
  colonne: ColonneRighe;
  nota?: string | null;
  /** Per le righe libere: il fornitore scelto, i suoi articoli in cima al menu. */
  fornitore?: string | null;
  onCambia: (p: Partial<RigaImportazioneOda>) => void;
  onTogli?: () => void;
}) {
  const tr = useT();
  const [qta, setQta] = useState(numeroTesto(riga.quantity));
  const [prezzo, setPrezzo] = useState(riga.price_pending ? "" : numeroTesto(riga.unit_price));
  const spenta = conSpunta && !riga.scelta;
  // Riga libera: si cerca nel listino prodotti e nel catalogo, oppure si scrive la voce.
  const scegli = (nome: string, t?: ArticleTemplateData) => {
    if (!t) { onCambia({ description: nome }); return; }
    const v = valoriArticoloAcquisto(t);
    const attesa = !(v.unit_price > 0);
    setPrezzo(attesa ? "" : numeroTesto(v.unit_price));
    onCambia({ description: nome, unit_of_measure: v.unit_of_measure, unit_price: v.unit_price, price_pending: attesa, vat_rate: v.vat_rate });
  };
  const voce = riga.description || tr("riga");
  let netto: number | null = null;
  try { netto = economiaOda([riga]).imponibile; } catch { /* sconto non valido: lo dice il piede */ }
  const attesa = riga.price_pending && riga.unit_price === 0;
  // In tabella l'intestazione è una sola in cima; impilata, ogni campo porta il suo nome.
  const etichetta = cn("mb-0.5 block text-xs text-muted-foreground", colonne.tabella && "lg:hidden");
  const cella = (larga: string) => cn(larga, colonne.tabella && "lg:w-auto");
  return (
    <div
      style={{ gridTemplateColumns: colonne.modello }}
      className={cn("flex flex-wrap items-end gap-2 px-3 py-2 text-sm", colonne.tabella && "lg:grid lg:items-center lg:py-1.5", spenta && "text-muted-foreground")}
    >
      {conSpunta ? (
        <Checkbox
          checked={riga.scelta}
          className="self-center"
          aria-label={tr("Ordina {voce}", { voce: riga.description })}
          onCheckedChange={(v) => onCambia({ scelta: v === true })}
        />
      ) : <span className={cn("hidden", colonne.tabella && "lg:block")} />}
      <div className={cn("min-w-0", conSpunta ? "w-[calc(100%-2rem)] self-center" : "w-full", colonne.tabella && "lg:w-auto")}>
        {conSpunta ? <>
          <p className="break-words font-medium">{riga.description}</p>
          {(riga.dettaglio_fornitura || nota) && <p className="text-xs text-muted-foreground">
            {riga.dettaglio_fornitura}{riga.dettaglio_fornitura && nota ? " · " : ""}{nota && <span className="text-orange-800">{nota}</span>}
          </p>}
        </> : (
          <ArticleCombobox
            value={riga.description}
            modalita="acquisto"
            includeListino
            salvaNuoviNelCatalogo={false}
            preferredSupplierId={fornitore ?? undefined}
            onValueChange={scegli}
            placeholder={tr("Cerca nel listino prodotti o scrivi cosa ordini…")}
          />
        )}
      </div>
      {colonne.codice && (riga.sku !== undefined
        ? <label className={cella("w-28")}><span className={etichetta}>{tr("Codice")}</span><Input aria-label={tr("Codice fornitore di {voce}", { voce })} className="h-9 px-2" value={riga.sku ?? ""} onChange={(e) => onCambia({ sku: e.target.value || null })} /></label>
        : <span className="hidden lg:block" />)}
      <label className={cella("w-20")}>
        <span className={etichetta}>{tr("Quantità")}</span>
        <CampoNumeroIT
          aria-label={tr("Quantità di {voce}", { voce })}
          className="h-9 px-2 text-right tabular-nums"
          testo={qta}
          onTesto={(testo) => { setQta(testo); onCambia({ quantity: leggiImporto(testo) }); }}
        />
      </label>
      <label className={cella("w-16")}>
        <span className={etichetta}>{tr("Unità")}</span>
        <Input aria-label={tr("Unità di {voce}", { voce })} className="h-9 px-2" value={riga.unit_of_measure} onChange={(e) => onCambia({ unit_of_measure: e.target.value })} />
      </label>
      <label className={cella("w-28")}>
        <span className={etichetta}>{tr("Prezzo €")}</span>
        <CampoNumeroIT
          aria-label={tr("Prezzo di {voce}", { voce })}
          className="h-9 px-2 text-right tabular-nums"
          testo={prezzo}
          placeholder="0,00"
          onTesto={(testo) => { setPrezzo(testo); onCambia({ unit_price: leggiImporto(testo), price_pending: testo.trim() === "" }); }}
        />
      </label>
      {colonne.scontoPct && (riga.discount_percent !== undefined
        ? <label className={cella("w-20")}><span className={etichetta}>{tr("Sconto %")}</span><CampoDecimale aria-label={tr("Sconto percentuale di {voce}", { voce })} className="h-9 px-2 text-right" value={scritto(riga.discount_percent)} onCommit={(n) => onCambia({ discount_percent: n ?? NaN })} /></label>
        : <span className="hidden lg:block" />)}
      {colonne.scontoFisso && (riga.discount_fixed !== undefined
        ? <label className={cella("w-20")}><span className={etichetta}>{tr("Sconto €")}</span><CampoDecimale aria-label={tr("Sconto fisso di {voce}", { voce })} className="h-9 px-2 text-right" value={scritto(riga.discount_fixed)} onCommit={(n) => onCambia({ discount_fixed: n ?? NaN })} /></label>
        : <span className="hidden lg:block" />)}
      <label className={cella("w-16")}>
        <span className={etichetta}>{tr("IVA %")}</span>
        <CampoDecimale aria-label={tr("IVA di {voce}", { voce })} className="h-9 px-2 text-right" value={scritto(riga.vat_rate)} onCommit={(n) => onCambia({ vat_rate: n ?? NaN })} />
      </label>
      <p className={cn("ml-auto self-center whitespace-nowrap text-right font-medium tabular-nums", colonne.tabella && "lg:ml-0", (spenta || attesa) && "font-normal text-muted-foreground")}>
        {attesa ? tr("da definire") : netto == null || !Number.isFinite(netto) ? "—" : formatCurrency(netto)}
      </p>
      {onTogli ? (
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 self-center text-muted-foreground" aria-label={tr("Togli la riga")} onClick={onTogli}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      ) : <span className={cn("hidden", colonne.tabella && "lg:block")} />}
    </div>
  );
}
