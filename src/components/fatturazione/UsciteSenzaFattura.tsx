import { raccogliALotti } from "@/lib/lottiDiId";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { colonneEssenziali, leggiColonneUscite } from "@/lib/costi/colonneUscite";
import { MarginiUscita, RevisioneUscita } from "./RevisioneUscita";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { usePianoUscite } from "@/hooks/usePianoUscite";
import { assegnaConto, nomeConto, risolviConto, type ContoUscita } from "@/lib/costi/contoUscita";
import { ProtocolloUscita } from "./ProtocolloUscita";
import { SelettoreContoPiano } from "./SelettoreContoPiano";
/**
 * Le uscite senza fattura: bollo, tassa, F24 di un cantiere. Stanno accanto alle fatture dei fornitori con
 * un'etichetta chiara, ma non sono fatture: fuori dal registro IVA e dai totali dei documenti.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, ChevronDown, Landmark, ChevronLeft, ChevronRight, Columns3, Download, Paperclip, Pencil, Search, SlidersHorizontal, Plus, Receipt, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { erroreUscita, formDaUscita, meseMostrato, partiUguali, quoteInEuro, quoteInPercentuale, rigaUscita, type FormUscita } from "@/lib/costi/usciteSenzaFattura";
import { scaricaCsv } from "@/lib/csv";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { leggiImportiUscite, confrontaDocumenti, totaliVista, type PerConfronto, FILTRI_VUOTI, csvUscite, usciteSimili, SENZA_COMMESSA, SOGLIA_PICCOLE, uscitaPiccola, filtraUscite, filtriAttivi, opzioniUscite, totaleUscite, type FiltriUscite, type OrdineUscite } from "@/lib/costi/filtriUscite";
import { verificaUscita, type Riscontro } from "@/lib/costi/riscontroUscite";
import { chiaveTipo, creaProposte } from "@/lib/costi/tipiUscita";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { totaleConIva, daClassificare, leggiNoteUscita } from "@/lib/costi/dettaglioUscita";
import { DettaglioUscitaSenzaFattura } from "@/components/fatturazione/DettaglioUscitaSenzaFattura";
import { caricaAllegati, dimensioneLeggibile } from "@/components/fatturazione/AllegatiFattura";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COLONNE_GERARCHIA, eGenerale, raggruppaPerGenerale, type RigaGerarchia } from "@/lib/orders/generali/gerarchiaScelta";
import { CATEGORIE_DI_BASE, contiDaCreare } from "@/lib/fatturazione/contoPerRiga";
import { ViaggioSelect } from "@/components/mezzi/ViaggioSelect";
import { SupplierSelect } from "@/components/orders/SupplierSelect";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/lib/queryKeys";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const NESSUNO = "__nessuno__";
const ChiudiSpeseBancarie = lazy(() => import("@/components/tesoreria/ChiudiSpeseBancarie").then(m => ({ default: m.ChiudiSpeseBancarie })));
class AggiornamentoParziale extends Error {}

const VOCE_NUOVO_CONTO = "__nuovo_conto__";

interface Uscita {
  payment_method: string | null; paid_date: string | null;
  updated_at: string;
  conto_generale_id?: string | null;
  category: string | null;
  id: string; name: string; amount: number; vat_rate: number | null; documento_data: string | null; due_date: string; documento_riferimento: string | null;
  mese_competenza: string | null; is_paid: boolean; notes: string | null; allocations: Array<{ order_id: string; pct: number }> | null;
  supplier_id: string | null; order_id: string | null; mezzo_id: string | null;
  suppliers: { name: string } | null; orders: { order_code: string | null } | null; mezzi: { nome: string } | null;
}

/**
 * `variante="pillola"` (16/11/2026): pulsante compatto accanto ai filtri delle ricevute, con
 * conteggio e totale; l'elenco e «Nuova uscita» si aprono in una finestra.
 */
export function UsciteSenzaFattura(props: PropsUscite) {
  const {user} = useAuth();
  const chiave = "uscite-colonne-v1:" + props.companyId + ":" + (user?.id ?? "");
  return <UsciteAzienda key={chiave} chiave={chiave} {...props} />;
}
type PropsUscite = { fatture?: PerConfronto[]; periodo?: string; moduloAperto?: boolean; onModuloChange?: (open: boolean) => void; companyId: string; puoModificare: boolean; variante?: "fascia" | "pillola" };
function UsciteAzienda({ chiave, fatture, periodo, companyId, puoModificare, variante = "fascia", moduloAperto, onModuloChange }: PropsUscite & {chiave:string}) {
  const t = useT();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const [pagamento, setPagamento] = useState<string | null>(null);
  const [protocollo, setProtocollo] = useState<{ id: string; name: string; etichetta: string | null } | null>(null);
  const [aperto, setAperto] = useState(false);
  const [dialogoLocale, setDialogoLocale] = useState(false);
  const dialogo = moduloAperto ?? dialogoLocale;
  const setDialogo = onModuloChange ?? setDialogoLocale;
  const [dettaglio, setDettaglio] = useState<string | null>(null);
  const oggi = useMemo(() => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }), []);
  const vuoto: FormUscita = { categoria: "altro", descrizione: "", imponibile: "", aliquota: "0", data: oggi, mese: "", riferimento: "", fornitoreId: "", commesse: [{ id: "", pct: "100" }], mezzoId: "", dataPagamento: "", pagata: false, note: "" };
  const [form, setForm] = useState<FormUscita>(vuoto);
  const set = <K extends keyof FormUscita>(k: K, v: FormUscita[K]) => setForm((f) => ({ ...f, [k]: v }));
  // I documenti si scelgono subito, con il resto; si caricano appena l'uscita è salvata.
  const [file, setFile] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  // Un'uscita già registrata si riapre nella stessa finestra e si corregge (12/11/2026).
  const [inModifica, setInModifica] = useState<string | null>(null);
  const [scelta, scegli] = useState<ContoUscita>();
  // Finché nessuno sceglie il conto, vale quello proposto dalla descrizione.
  const [contoDeciso, setContoDeciso] = useState(false);
  const campoImporto = useRef<HTMLInputElement>(null);
  const [daBanca, setDaBanca] = useState(false);
  const piano = usePianoUscite(companyId, aperto || dialogo || !!dettaglio);
  // Il trigger accetta l’ID solo con la contabilità attiva. In modalità categorie
  // conserva codice e descrizione insieme, anche per conti con nomi uguali.
  const contiPiano = piano.isError || !piano.data ? undefined : piano.data.attiva ? piano.data.conti : null;
  const statoPiano = piano.isError ? <Button type="button" variant="outline" size="sm" onClick={() => void piano.refetch()}>{t("Piano dei conti non caricato")} · {t("Riprova")}</Button> : <span>{t("Caricamento…")}</span>;
  const chiudi = () => { scegli(undefined); setContoDeciso(false); setDialogo(false); setForm(vuoto); setFile([]); setInModifica(null); };
  const apriModifica = (u: Uscita) => { scegli(undefined); setForm(formDaUscita(u)); setFile([]); setInModifica(u.id); setDialogo(true); };
  const cambiaCommessa = (i: number, id: string) => set("commesse", form.commesse.map((c, j) => (j === i ? { ...c, id } : c)));
  const inEuro = form.modoQuota === "euro";
  const cambiaModoQuota = (euro: boolean) => {
    if (euro === inEuro) return;
    setForm(f => ({ ...f, modoQuota: euro ? "euro" : "percentuale", commesse: (euro ? quoteInEuro : quoteInPercentuale)(f.commesse, f.imponibile) }));
  };
  const cambiaQuota = (i: number, pct: string) => set("commesse", form.commesse.map((c, j) => (j === i ? { ...c, [inEuro ? "euro" : "pct"]: pct } : c)));
  // Aggiungere o togliere una commessa rifà le parti uguali: poi si correggono a mano.
  const ridividi = (commesse: FormUscita["commesse"]) => { const parti = partiUguali(commesse.length); const quote = commesse.map((c, i) => ({ ...c, pct: parti[i] })); return inEuro ? quoteInEuro(quote, form.imponibile) : quote; };
  const aggiungiCommessa = () => set("commesse", ridividi([...form.commesse, { id: "", pct: "" }]));
  const togliCommessa = (i: number) => set("commesse", ridividi(form.commesse.filter((_, j) => j !== i)));
  const { data: uscite = [], isLoading: caricaUscite, isError: erroreUscite, refetch: rileggiUscite } = useQuery({
    queryKey: ["uscite-senza-fattura", companyId],
    queryFn: () => tutteLePagine<Uscita>((from, to) => db.from("company_costs")
      .select("id, updated_at, name, category, conto_generale_id, amount, vat_rate, documento_data, due_date, paid_date, payment_method, documento_riferimento, mese_competenza, is_paid, notes, allocations, supplier_id, order_id, mezzo_id, suppliers(name), orders(order_code), mezzi(nome)")
      .eq("company_id", companyId).eq("senza_fattura", true).is("annullato_il", null).order("due_date", { ascending: false }).order("id").range(from, to)),
  });
  const { data: scelte } = useQuery({
    queryKey: ["uscite-senza-fattura-scelte", companyId],
    enabled: aperto || dialogo || !!dettaglio,
    queryFn: async () => {
      // I fornitori li carica SupplierSelect, che li cerca e ne crea di nuovi.
      const [o, m] = await Promise.all([
        tutteLePagine<RigaGerarchia & { description: string | null }>((from, to) => db.from("orders").select(`id, order_code, description, ${COLONNE_GERARCHIA}`).eq("company_id", companyId).is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to)),
        db.from("mezzi").select("id, nome, targa").eq("company_id", companyId).is("deleted_at", null).order("nome").limit(1000),
      ]);
      return { commesse: o, mezzi: (m.data ?? []) as Array<{ id: string; nome: string; targa: string | null }> };
    },
  });
  const aggiornaCosti = () => {
    for (const key of [queryKeys.costs.all, queryKeys.companyCosts.all, queryKeys.scadenzario.all, queryKeys.cashflow.companyCosts(companyId), queryKeys.cashflow.scadenze(companyId), queryKeys.cashflow.summary(companyId), ["uscite-senza-fattura"]]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
  const salva = useMutation({
    mutationFn: async (_altra: boolean) => {
      const proposto = contoProposto && contiPiano ? risolviConto(contiPiano, contoProposto.conto) : undefined;
      const conto = scelta ?? proposto;
      const riga: Record<string, unknown> = { ...rigaUscita(form, companyId), ...(conto ? assegnaConto(conto) : contoProposto ? { category: contoProposto.conto } : {}) };
      if (inModifica && contiPiano && !scelta) delete riga.category;
      const { data, error } = inModifica
        ? await db.from("company_costs").update(riga).eq("id", inModifica).eq("company_id", companyId).eq("senza_fattura", true).select("id").single()
        : await db.from("company_costs").insert(riga).select("id").single();
      if (error) throw error;
      const id = data.id as string;
      // L'uscita è salvata comunque: se un file non passa, lo si riallega dal dettaglio.
      let erroreFile: string | null = null;
      if (file.length) {
        try { await caricaAllegati({ companyId, madre: { costoId: id }, tipo: "altro", files: file }); }
        catch (e) { erroreFile = messaggioErrore(e); }
      }
      return { id, erroreFile, conFile: file.length, modificata: !!inModifica };
    },
    onSuccess: ({ id, erroreFile, conFile, modificata }, altra) => {
      const fatto = modificata ? t("Uscita aggiornata") : t("Uscita registrata");
      if (erroreFile) toast.warning(t("{fatto}, ma un documento non è stato caricato", { fatto }), { description: `${erroreFile} ${t("Riallegalo qui sotto.")}` });
      else toast.success(conFile ? t(conFile === 1 ? "{fatto} con il documento" : "{fatto} con {n} documenti", { fatto, n: conFile }) : fatto);
      // «Salva e aggiungi un'altra»: resta tutto tranne l'importo, che è la sola cosa che cambia tra
      // due commissioni dello stesso tipo. Con un documento non caricato si va invece a riallegarlo.
      if (altra && !erroreFile) {
        setForm(f => ({ ...f, imponibile: "", riferimento: "", note: "", commesse: f.commesse.map(c => ({ id: c.id, pct: c.pct })) }));
        setFile([]); campoImporto.current?.focus();
      } else { chiudi(); setAperto(true); setDettaglio(id); }
      aggiornaCosti();
      void qc.invalidateQueries({ queryKey: ["fattura-allegati"] });
      void qc.invalidateQueries({ queryKey: ["fattura-allegati-conteggi"] });
    },
    // Il messaggio tecnico («violates row-level security policy») non diceva cosa fare.
    onError: (e) => toast.error(t("Uscita non salvata"), { description: userErrorMessage(e, t("Non sono riuscito a salvarla. Riprova.")) }),
  });
  // Se poi arriva la fattura vera, l'uscita si toglie: prima la finestra lo diceva ma non si poteva.
  const [daEliminare, setDaEliminare] = useState<Uscita | null>(null);
  /** Toglie le uscite e poi i loro file. Restituisce quelle tolte davvero. */
  const togli = async (ids: string[]): Promise<string[]> => {
    const { data: allegati } = await db.from("fattura_allegati").select("storage_path, company_cost_id").eq("company_id", companyId).in("company_cost_id", ids);
    const { data, error } = await db.from("company_costs").delete().in("id", ids).eq("company_id", companyId).eq("senza_fattura", true).select("id");
    if (error) throw error;
    const tolte = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
    // Le righe degli allegati vanno via col costo; i file si tolgono dall'archivio, ma solo di ciò che è stato tolto.
    const percorsi = ((allegati ?? []) as Array<{ storage_path: string; company_cost_id: string }>).filter((x) => tolte.includes(x.company_cost_id)).map((x) => x.storage_path).filter(Boolean);
    if (percorsi.length) await supabase.storage.from("fatture-allegati").remove(percorsi);
    return tolte;
  };
  const elimina = useMutation({
    mutationFn: async (id: string) => {
      if (!(await togli([id])).length) throw new Error(t("Non hai i permessi per questa operazione. Chiedi al titolare dell'azienda di darti l'accesso."));
    },
    onSuccess: () => { toast.success(t("Uscita eliminata")); setDaEliminare(null); setDettaglio(null); aggiornaCosti(); },
    onError: (e) => toast.error(t("Uscita non eliminata"), { description: userErrorMessage(e, t("Non sono riuscito a eliminarla. Riprova.")) }),
  });
  const errore = erroreUscita(form);
  const { data: categorie = [] } = useQuery({
    queryKey: queryKeys.costCategories.list(companyId),
    enabled: contiPiano === null && (aperto || dialogo || !!dettaglio),
    queryFn: async () => {
      const { data, error } = await supabase.from("cost_categories").select("*").eq("company_id", companyId).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const costoAperto = uscite.find(u => u.id === dettaglio);
  // Il conto del costo aperto nel dettaglio entra sempre tra le opzioni, anche se è un valore
  // storico/libero che non coincide con nessun conto censito (altrimenti il selettore in cima
  // al dettaglio lo mostra vuoto mentre «Cosa comprende», che stampa il valore grezzo, è corretto).
  const conti = [...new Set([...(piano.data?.conti.map(nomeConto) ?? []), ...(categorie.length ? categorie.map(c => c.name) : CATEGORIE_DI_BASE), ...(form.categoria ? [form.categoria] : []), ...(costoAperto?.category ? [costoAperto.category] : [])])];
  // Un conto che non c'è, creato qui senza passare dalle impostazioni, come nella scheda della fattura.
  const [nuovoConto, setNuovoConto] = useState<string | null>(null);
  const aggiungiConto = useMutation({
    mutationFn: async (nome: string) => {
      const righe = contiDaCreare(nome, categorie.length ? categorie.map((c: { name: string }) => c.name) : []);
      const gia = conti.find((c) => c.trim().toLowerCase() === nome.trim().toLowerCase());
      if (righe.length > 0) {
        const { error } = await supabase.from("cost_categories").insert(righe.map((name) => ({ company_id: companyId, name })));
        if (error) throw error;
        await qc.invalidateQueries({ queryKey: queryKeys.costCategories.list(companyId) });
      }
      return gia ?? nome.trim();
    },
    onSuccess: (nome) => { setNuovoConto(null); set("categoria", nome); setContoDeciso(true); },
    onError: (e) => toast.error(t("Conto non aggiunto"), {
      description: e instanceof Error && /permission|policy|row-level/i.test(e.message)
        ? t("Per creare un conto di costo serve il permesso Costi o Gestione acquisti.")
        : messaggioErrore(e),
    }),
  });
  const opzioniCommesse = useMemo(() => {
    const righe = [...(scelte?.commesse ?? [])].sort((a,b) => Number(eGenerale(b)) - Number(eGenerale(a)));
    const nomi = new Map(righe.map(r => [r.id, r.order_code || r.description]));
    return raggruppaPerGenerale(righe).map(({ riga }) => ({
      value: riga.id,
      label: [eGenerale(riga) ? "Macrocommessa" : "", riga.order_code, riga.description,
        riga.commessa_generale_id ? `in ${nomi.get(riga.commessa_generale_id) || "macrocommessa"}` : ""].filter(Boolean).join(" · "),
    }));
  }, [scelte]);
  const costo = costoAperto;
  const controlli = useQuery({
    queryKey: ["uscite-senza-fattura", companyId, "riscontro", uscite.map(u => [u.id, u.updated_at])],
    enabled: (aperto || !!dettaglio) && !!uscite.length,
    retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      // Il saldo di ogni uscita costa 20-40 ms: duecento insieme superavano gli 8 secondi concessi e tornava un errore.
      const righe = await raccogliALotti(uscite.map(u => u.id), async (ids) => {
        const { data, error } = await db.rpc("riscontro_uscite", { p_company: companyId, p_ids: ids });
        if (error) throw error;
        const lette = data as Riscontro[];
        if (ids.some(id => !lette.some(r => r.costo === id))) throw new Error("Riscontro incompleto");
        return lette;
      }, 40, 3);
      return new Map(righe.map(r => [r.costo, r]));
    },
  });
  const riscontri = controlli.isError ? undefined : controlli.data;
  const classificate = useMemo(() => uscite.map(u => {
    const conto = contiPiano && risolviConto(contiPiano, u.category, u.conto_generale_id);
    return { ...u, category: conto ? nomeConto(conto) : u.category, riscontro: verificaUscita(u, riscontri?.get(u.id), piano.data?.attiva) };
  }), [uscite, contiPiano, riscontri, piano.data?.attiva]);
  const nomiConti = conti.join("\n");
  const proponi = useMemo(() => creaProposte(classificate, contiPiano, nomiConti.split("\n")), [classificate, contiPiano, nomiConti]);
  const contoProposto = !inModifica && !contoDeciso && !scelta && daClassificare(form.categoria) && form.descrizione.trim() ? proponi({ name: form.descrizione, notes: null }) : null;
  const contoForm = scelta ?? (contiPiano && contoProposto && risolviConto(contiPiano, contoProposto.conto)) ?? (contiPiano && risolviConto(contiPiano, form.categoria, uscite.find(u => u.id === inModifica)?.conto_generale_id));
  const controllo = classificate.find(u => u.id === dettaglio)?.riscontro;
  const apriUscita = async (id: string) => {
    setDettaglio(id);
    if (!puoModificare || riscontri?.get(id)?.letta !== false) return;
    const { error } = await db.from("uscite_lette").insert({company_id: companyId, costo: id});
    if (error && error.code !== "23505") toast.error(t("Controlli non disponibili"));
    else await qc.invalidateQueries({ queryKey: ["uscite-senza-fattura", companyId, "riscontro"] });
  };
  const daVerificare = classificate.filter(u => u.riscontro.verifica).length;
  const nomiCommesse = useMemo(() => new Map((scelte?.commesse ?? []).map((r) => [r.id, [eGenerale(r) ? "Macrocommessa" : "Commessa", r.order_code, r.description].filter(Boolean).join(" · ")])), [scelte]);
  const totale = totaliVista(uscite).totale;
  // Filtri, ricerca e ordinamento (11/12/2026): sulle righe già caricate.
  const chiaveImporti = chiave.replace("uscite-colonne-v1:", "uscite-importi-v1:");
  const [filtri, setFiltri] = useState<FiltriUscite>(() => ({ ...FILTRI_VUOTI, ...leggiImportiUscite(chiaveImporti) }));
  useEffect(() => {
    try { localStorage.setItem(chiaveImporti, JSON.stringify({ importoDa: filtri.importoDa ?? "", importoA: filtri.importoA ?? "" })); } catch { /* Solo sessione */ }
  }, [chiaveImporti, filtri.importoDa, filtri.importoA]);
  const impostaImporto = (campo: "importoDa" | "importoA", testo: string) => setFiltri((f) => ({ ...f, [campo]: testo, piccole: "" }));
  const imposta = <K extends keyof FiltriUscite>(k: K, v: FiltriUscite[K]) => setFiltri((f) => ({ ...f, [k]: v }));
  const nomeCommessaCorto = (id: string) => nomiCommesse.get(id) ?? "";
  const confronti = useMemo(() => confrontaDocumenti(uscite, fatture ?? []), [uscite, fatture]);
  const visibili = useMemo(() => filtraUscite(classificate, filtri, nomeCommessaCorto).filter(u => !filtri.doppioni || confronti.has(u.id)), [classificate, filtri, nomiCommesse, confronti]); // eslint-disable-line react-hooks/exhaustive-deps
  // Quelle che mancano SOLO per l'importo: si dicono sempre, perché il filtro resta anche al giro dopo.
  const perImporto = useMemo(() => {
    const viste = new Set(visibili.map(u => u.id));
    return filtraUscite(classificate, { ...filtri, importoDa: "", importoA: "" }, nomeCommessaCorto).filter(u => !viste.has(u.id) && (!filtri.doppioni || confronti.has(u.id)));
  }, [classificate, filtri, nomiCommesse, confronti, visibili]); // eslint-disable-line react-hooks/exhaustive-deps
  const opzioni = useMemo(() => opzioniUscite(classificate), [classificate]);
  const nFiltri = filtriAttivi(filtri);
  const [selezionate, setSelezionate] = useState<Set<string>>(new Set());
  const idVisibili = visibili.map((u) => u.id);
  const selezioneVisibile = idVisibili.filter(id => selezionate.has(id));
  const posizione = dettaglio ? idVisibili.indexOf(dettaglio) : -1;
  const tutteSelezionate = idVisibili.length > 0 && idVisibili.every((id) => selezionate.has(id));
  const attivaSelezione = (id: string) => setSelezionate((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [bloccoCommessa, setBloccoCommessa] = useState("");
  // In blocco: a lotti da 100, sempre dentro l'azienda e solo uscite senza fattura.
  type Ripristino = { id: string; versione: string; prima: Record<string, unknown> };
  const [ultime, setUltime] = useState<Ripristino[]>([]);
  const ripristina = useMutation({
    mutationFn: async () => {
      let n = 0;
      for (const r of ultime) {
        const { data, error } = await db.from("company_costs").update(r.prima).eq("company_id", companyId)
          .eq("senza_fattura", true).eq("id", r.id).eq("updated_at", r.versione).is("annullato_il", null).select("id");
        if (error) throw error;
        n += data?.length ?? 0;
      }
      return n;
    },
    onSuccess: n => {
      if (n === ultime.length) toast.success(t("Ultima assegnazione annullata"));
      else toast.warning(t("Ripristinate {n} su {tot}. Verifica le uscite cambiate nel frattempo.", { n, tot: ultime.length }));
    },
    onError: () => toast.error(t("Ripristino incompleto. Verifica le uscite prima di riprovare.")),
    onSettled: () => { setUltime([]); aggiornaCosti(); },
  });
  const applicaInBlocco = useMutation({
    mutationFn: async ({ patch, ids: idsScelti, accoda }: { patch: Record<string, unknown>; ids?: string[]; accoda?: boolean }) => {
      if (typeof patch.category === "string" && contiPiano !== null) {
        const c = contiPiano && risolviConto(contiPiano, patch.category, typeof patch.conto_generale_id === "string" ? patch.conto_generale_id : null);
        if (!c) throw new Error(t("Nessun conto trovato."));
        patch = assegnaConto(c);
      }
      if (ripristina.isPending) throw new Error(t("Attendi il ripristino in corso."));
      const ids = idsScelti ?? selezioneVisibile;
      const prima = new Map(uscite.map(u => [u.id, u]));
      // Più conti in un colpo solo sono UNA assegnazione: «Annulla» le riporta indietro tutte.
      if (!accoda) setUltime([]);
      let fatte = 0;
      const passo = 30;
      for (let i = 0; i < ids.length; i += passo) {
        const lotto = ids.slice(i, i + passo);
        let query = db.from("company_costs").update(patch).in("id", lotto).eq("company_id", companyId).eq("senza_fattura", true);
        const condizioni = lotto.filter(id => prima.get(id)?.updated_at).map(id => "and(id.eq." + id + ",updated_at.eq." + prima.get(id)!.updated_at + ")");
        if (!condizioni.length) continue;
        query = query.is("annullato_il", null).or(condizioni.join(","));
        const { data, error } = await query.select("id,updated_at");
        if (error) {
          if (!i) throw error;
          throw new AggiornamentoParziale(t("Uscite aggiornate {n} su {tot}. Controlla l’elenco prima di riprovare.", { n: fatte, tot: ids.length }));
        }
        const ripristini: Ripristino[] = [];
        for (const r of data ?? []) {
          const u = prima.get(r.id);
          if (!u?.updated_at || !r.updated_at || r.updated_at === u.updated_at) continue;
          ripristini.push({ id: u.id, versione: r.updated_at, prima: Object.fromEntries(
            Object.keys(patch).map(k => [k, u[k as keyof Uscita] ?? null])) });
        }
        setUltime(p => [...p, ...ripristini]);
        fatte += data?.length ?? 0;
      }
      if (fatte === 0) throw new Error(t("Uscite cambiate o non modificabili. Rileggi prima di riprovare."));
      if (fatte !== ids.length) throw new AggiornamentoParziale(t("Uscite aggiornate {n} su {tot}. Controlla l’elenco prima di riprovare.", { n: fatte, tot: ids.length }));
      return fatte;
    },
    onSuccess: (n) => { toast.success(t("{n} uscite aggiornate", { n })); setSelezionate(new Set()); setBloccoCommessa(""); aggiornaCosti(); },
    onError: (e) => {
      aggiornaCosti();
      setSelezionate(new Set());
      setBloccoCommessa("");
      toast.error(t("Aggiornamento incompleto"), { description: e instanceof AggiornamentoParziale ? e.message : userErrorMessage(e, t("Controlla le uscite e riprova.")) });
    },
  });
  // Eliminazione in blocco. Il server rifiuta le uscite già in prima nota o in contabilità, e ne basta una per
  // fermare il lotto: allora si va una per una, così le altre passano e si dice quante sono rimaste.
  const [confermaElimina, setConfermaElimina] = useState(false);
  const [altreAzioni, setAltreAzioni] = useState(false);
  const [bloccoMese, setBloccoMese] = useState("");
  const eliminaScelte = useMutation({
    mutationFn: async (ids: string[]) => {
      let tolte = 0;
      let motivo: unknown = null;
      for (let i = 0; i < ids.length; i += 30) {
        const lotto = ids.slice(i, i + 30);
        try { tolte += (await togli(lotto)).length; }
        catch {
          for (const id of lotto) { try { tolte += (await togli([id])).length; } catch (e) { motivo = e; } }
        }
      }
      return { tolte, chieste: ids.length, motivo };
    },
    onSuccess: ({ tolte, chieste, motivo }) => {
      if (tolte === chieste) toast.success(t("{n} uscite eliminate", { n: tolte }));
      else toast.warning(t("Eliminate {n} uscite su {tot}", { n: tolte, tot: chieste }), { description: motivo ? userErrorMessage(motivo, t("Le altre sono già registrate o non modificabili.")) : t("Le altre sono già registrate o non modificabili.") });
    },
    onError: (e) => toast.error(t("Uscita non eliminata"), { description: userErrorMessage(e, t("Non sono riuscito a eliminarla. Riprova.")) }),
    onSettled: () => { setConfermaElimina(false); setSelezionate(new Set()); setUltime([]); aggiornaCosti(); },
  });
  const righeScelte = visibili.filter((u) => selezionate.has(u.id));
  // Con una sola scelta si prendono in un colpo quelle dello stesso tipo, anche se la banca scrive un codice diverso in ognuna.
  const tipoScelto = righeScelte.length === 1 ? chiaveTipo(righeScelte[0]) : "";
  const stessoTipo = tipoScelto ? visibili.filter((u) => chiaveTipo(u) === tipoScelto) : [];
  // Le uscite senza conto prendono quello delle simili o, per le spese di banca, quello che dice il nome.
  const suggerimenti = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const u of visibili) {
      const conto = daClassificare(u.category) && proponi(u)?.conto;
      if (conto) m.set(conto, [...(m.get(conto) ?? []), u.id]);
    }
    return m;
  }, [visibili, proponi]);
  const nSuggeriti = [...suggerimenti.values()].reduce((n, ids) => n + ids.length, 0);
  const applicaSuggerimenti = async () => {
    let accoda = false;
    for (const [conto, ids] of suggerimenti) { try { await applicaInBlocco.mutateAsync({ patch: { category: conto }, ids, accoda }); accoda = true; } catch { return; } }
  };
  const contiBanca = useQuery({
    queryKey: ["uscite-senza-fattura-conti-banca", companyId],
    enabled: daBanca,
    queryFn: async () => {
      const { data, error } = await db.rpc("tesoreria_conti", { p_company: companyId });
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; nome: string; attivo: boolean }>;
    },
  });
  const campoSel = "h-8 rounded-md border bg-background px-2 text-xs";
  const MESI = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
  const nomeMese = (m: string) => new Date(2000, Number(m) - 1, 1).toLocaleDateString(intlCampo(), { month: "long" });
  const somme = totaliVista(visibili);
  const sommaRiscontro = (campo: "netto" | "pagato" | "residuo") => {
    if (!visibili.length || visibili.some(u => u.riscontro[campo] == null)) return "—";
    return formatCurrency(visibili.reduce((acc,u) => acc + Math.round(100 * u.riscontro[campo]!), 0) / 100);
  };
  const titoli = ["Descrizione", "Fornitore o ente", "Conto di costo", "Collegata a", "Emessa il", "Imponibile", "Pagamento", "Protocollo interno", "IVA", "Totale", "Prima nota", "Stato", "Prossima scadenza", "Pagata il", "Competenza", "Numero", "Mezzo", "Prot. cantiere", "Pagato", "Residuo", "Modalità", "Lettura", "Verifica", "Allegati"];
  const [{ordine, nascoste}, setColonne] = useState(() => leggiColonneUscite(chiave));
  const salvaColonne = (prossimo: {ordine:number[]; nascoste:number[]}) => {
    setColonne(prossimo);
    try { localStorage.setItem(chiave, JSON.stringify(prossimo)); } catch { /* Solo sessione */ }
  };
  const nascondi = (v:number[]) => salvaColonne({ordine,nascoste:v});
  const cambiaOrdine = (v:number[]) => salvaColonne({ordine:v,nascoste});
  const attive = ordine.filter(i => !nascoste.includes(i));
  // Una riga sola per uscita: quello che non ci sta si taglia coi puntini, e per intero sta nel dettaglio.
  const colonne = "grid min-w-0 flex-1 items-center gap-x-2 whitespace-nowrap bg-inherit text-xs [&>span]:truncate";
  // Casella e azioni restano ferme mentre le colonne scorrono: fondo pieno, o ci si legge sotto.
  const fermaSinistra = "flex w-8 shrink-0 items-center self-stretch bg-inherit pl-2 sm:sticky sm:left-0 sm:z-[2]";
  // Con le colonne di base entra tutto e non si ferma niente; accendendone altre si scorre, e la descrizione resta.
  const larga = attive.some(i => !colonneEssenziali.includes(i));
  const primaColonna = "min-w-0 self-stretch bg-inherit" + (larga ? ` border-r pr-2 sm:sticky sm:z-[1] ${puoModificare ? "sm:left-8" : "sm:left-0"}` : "");
  const fermaDestra = "flex shrink-0 items-center justify-end gap-1 self-stretch bg-inherit px-2 sm:sticky sm:right-0 sm:z-[2]" + (larga ? " border-l" : "");
  const larghezzaAzioni = (permessi.canViewCosts ? 1.75 : 0) + (puoModificare ? 1.75 : 0) + 1;
  const conAzioni = permessi.canViewCosts || puoModificare;
  // Minimo in rem e quota dello spazio che avanza: sul grande i nomi si allungano, sul piccolo non si taglia una colonna.
  const larghezze: Array<[number, number]> = [[larga ? 16 : 9.5,8],[4.5,2],[7,1],[5.5,1],[5.25,0],[6,0],[6.5,0],[8,0],[5,0],[5.5,0],[10,0],[9,0],[8,0],[6,0],[6,0],[6,0],[7,0],[9,0],[7,0],[7,0],[7,0],[5,0],[8,0],[4,0]];
  const griglia = { gridTemplateColumns: attive.map(i => larghezze[i][1] ? `minmax(${larghezze[i][0]}rem,${larghezze[i][1]}fr)` : larghezze[i][0] + "rem").join(" ") };
  const minimo = { minWidth: (attive.reduce((n,i) => n + larghezze[i][0] + 0.5, 0) + (puoModificare ? 2 : 0) + larghezzaAzioni) + "rem" };
  // Le intestazioni che ordinano: un clic il verso naturale, il secondo quello opposto.
  const ordinaPer: Record<number, [OrdineUscite, OrdineUscite?]> = { 0: ["nome"], 4: ["data_desc", "data_asc"], 5: ["importo_desc", "importo_asc"], 7: ["protocollo"], 9: ["importo_desc", "importo_asc"] };
  const cella = (i: number) => ({ order: attive.indexOf(i), display: attive.includes(i) ? undefined : "none" });
  const rigaElenco = (u: (typeof visibili)[number]) => (
      <div key={u.id} style={minimo} className="flex h-9 items-center bg-background text-sm hover:bg-muted">
        {puoModificare && <span className={fermaSinistra}><Checkbox checked={selezionate.has(u.id)} onCheckedChange={() => attivaSelezione(u.id)} aria-label={t("Seleziona {name}", { name: u.name })} /></span>}
        <button type="button" style={griglia} className={colonne + " h-full text-left"} aria-haspopup="dialog" onClick={() => void apriUscita(u.id)}>
          <span style={cella(0)} className={primaColonna + " flex items-center gap-2"}>
            {leggiNoteUscita(u.notes).movimentoBancaId ? <Landmark role="img" aria-label={t("Da banca")} className="size-3.5 shrink-0 text-muted-foreground"><title>{t("Da banca")}</title></Landmark>
              : <Pencil role="img" aria-label={t("Inserita a mano")} className="size-3.5 shrink-0 text-muted-foreground"><title>{t("Inserita a mano")}</title></Pencil>}
            <span className="truncate font-medium" title={u.name}>{u.name}</span>
            {u.riscontro.verifica && <span className="min-w-0 shrink-[4] truncate text-amber-800">{t("Da verificare")} · {t(u.riscontro.prima === "Registrata" ? u.riscontro.contabile : u.riscontro.prima)}</span>}
            {confronti.has(u.id) && <span className="min-w-0 shrink-[4] truncate text-amber-800" title={t("Stesso fornitore, data e importo")}>{t("Verifica fattura")} {confronti.get(u.id)?.join(", ")}</span>}
            <span className="ml-auto min-w-0 shrink-[4] truncate text-muted-foreground">{[attive.includes(16) ? null : u.mezzi?.nome, attive.includes(15) ? null : u.documento_riferimento].filter(Boolean).join(" · ")}</span>
          </span>
          <span style={cella(1)} title={u.suppliers?.name}>{u.suppliers?.name || "—"}</span>
          <span style={cella(2)} title={u.category ?? undefined} className={daClassificare(u.category) ? "text-amber-800" : ""}>{daClassificare(u.category) ? t("Conto da scegliere") : u.category}</span>
          <span style={cella(3)} className="text-xs">{u.allocations?.length ? t("{n} commesse", { n: u.allocations.length }) : u.orders?.order_code || (u.order_id ? "—" : t("Spese generali"))}</span>
          <span style={cella(4)} className="text-xs">{formatDateShort(u.documento_data ?? u.due_date)}</span>
          <span style={cella(5)} className="text-right font-medium tabular-nums">{formatCurrency(u.amount)}</span>
          <span style={cella(6)} className={`text-xs ${u.is_paid && !u.riscontro.verifica ? "text-emerald-600" : "text-amber-700"}`}>{!u.is_paid ? t("Da pagare") : u.paid_date ? <><Check role="img" aria-label={t("Pagata")} className="mr-1 inline size-3" />{formatDateShort(u.paid_date)}</> : t("Pagata")}</span>
          <span style={cella(7)} className="font-mono">{u.riscontro.protocollo ?? (riscontri ? t("Da verificare") : "—")}</span>
          <span style={cella(8)} className="text-right tabular-nums">{formatCurrency(totaleConIva(u.amount,u.vat_rate).iva)}</span>
          <span style={cella(9)} className="text-right font-semibold tabular-nums">{formatCurrency(totaleConIva(u.amount,u.vat_rate).totale)}</span>
          <span style={cella(10)} className={u.riscontro.verifica ? "text-amber-800" : ""}>{t(u.riscontro.prima)}
            {u.riscontro.netto != null && <span className="tabular-nums"> · {formatCurrency(u.riscontro.netto)}</span>}</span>
          <span style={cella(11)} title={t("Contabilità generale")}><span className={u.riscontro.stato === "Contabilizzata" ? "rounded-full bg-primary px-2 py-0.5 text-primary-foreground" : "text-muted-foreground"}>{t(u.riscontro.stato)}</span>{u.riscontro.scritture && <span className="text-muted-foreground"> {u.riscontro.scritture}</span>}</span>
          <span style={cella(12)}>{u.is_paid ? "—" : formatDateShort(u.due_date)}</span>
          <span style={cella(13)}>{u.paid_date ? formatDateShort(u.paid_date) : "—"}</span>
          <span style={cella(14)}>{u.mese_competenza || "—"}</span>
          <span style={cella(15)}>{u.documento_riferimento || "—"}</span>
          <span style={cella(16)}>{u.mezzi?.nome || "—"}</span>
          <span style={cella(17)} className="font-mono">{puoModificare && riscontri?.get(u.id)?.autorizzato
            // La riga intera è già un pulsante: qui si ferma il clic, che altrimenti aprirebbe l'uscita.
            ? <span role="button" tabIndex={0} title={t("Cambia protocollo")} aria-label={`${t("Cambia protocollo")} ${u.riscontro.cantiere ?? ""}`} className="underline-offset-2 hover:underline"
                onClick={e => { e.stopPropagation(); setProtocollo({ id: u.id, name: u.name, etichetta: u.riscontro.cantiere ?? null }); }}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setProtocollo({ id: u.id, name: u.name, etichetta: u.riscontro.cantiere ?? null }); } }}>
                {u.riscontro.cantiere || t("Assegna")}</span>
            : u.riscontro.cantiere || "—"}</span>
          <span style={cella(18)} className="text-right tabular-nums">{u.riscontro.pagato == null ? "—" : formatCurrency(u.riscontro.pagato)}</span>
          <span style={cella(19)} className="text-right tabular-nums">{u.riscontro.residuo == null ? "—" : formatCurrency(u.riscontro.residuo)}</span>
          <span style={cella(20)} className="capitalize">{u.payment_method?.replaceAll("_"," ") || "—"}</span>
          <span style={cella(21)}>{u.riscontro.letta == null ? "—" : u.riscontro.letta ? t("Letta") : t("Non letta")}</span>
          <span style={cella(22)} className={u.riscontro.verifica ? "w-fit rounded-full bg-amber-100 px-2 py-0.5 text-amber-900" : ["Approvata","Verificata"].includes(u.riscontro.esito) ? "w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900" : ""}>{t(u.riscontro.esito)}</span>
          <span style={cella(23)} className="flex items-center gap-1"><Paperclip className="size-3" />{u.riscontro.allegati ?? "—"}</span>
        </button>
        {conAzioni && <span className={fermaDestra} style={{ width: `${larghezzaAzioni}rem` }}>
          {permessi.canViewCosts && <button className="grid size-7 place-items-center rounded text-primary hover:bg-background" type="button" title={t("Movimenti")} aria-label={t("Movimenti")} aria-description={u.name}
            onClick={() => setPagamento(u.id)}><ArrowLeftRight className="size-3.5" aria-hidden="true" /></button>}
          {puoModificare && <button className="grid size-7 place-items-center rounded text-primary hover:bg-background" type="button" title={t("Modifica")} aria-label={t("Modifica uscita")} aria-description={u.name}
            onClick={() => apriModifica(uscite.find(r => r.id === u.id) ?? u)}><Pencil className="size-3.5" aria-hidden="true" /></button>}
        </span>}
      </div>
  );
  const rapido = (acceso: boolean) => `h-8 shrink-0 gap-1 px-2.5 text-xs font-medium ${acceso ? "border-primary bg-primary/10 text-primary hover:bg-primary/20 hover:text-primary" : ""}`;
  const nomiUnici = (v: Array<string | null | undefined>) => [...new Set(v.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "it")).map((x): [string, string] => [x, x]);
  const campiFiltro: Array<{ campo: "conto" | "commessa" | "fornitore" | "mezzo" | "anno" | "mese" | "pagamento" | "origine"; nome: string; tutti: string; voci: Array<[string, string]> }> = [
    { campo: "conto", nome: "Conto di costo", tutti: "Tutti i conti", voci: opzioni.conti.map(c => [c, c]) },
    { campo: "commessa", nome: "Commessa", tutti: "Tutte le commesse", voci: [[SENZA_COMMESSA, `${t("Senza commessa")} (${opzioni.senzaCommessa})`], ...opzioni.commesse.map((id): [string, string] => [id, nomeCommessaCorto(id) || id])] },
    { campo: "fornitore", nome: "Fornitore", tutti: "Tutti i fornitori", voci: nomiUnici(uscite.map(u => u.suppliers?.name)) },
    { campo: "mezzo", nome: "Mezzo", tutti: "Tutti i mezzi", voci: nomiUnici(uscite.map(u => u.mezzi?.nome)) },
    { campo: "anno", nome: "Anno", tutti: "Tutti gli anni", voci: opzioni.anni.map(a => [a, a]) },
    { campo: "mese", nome: "Mese", tutti: "Tutti i mesi", voci: MESI.map(m => [m, nomeMese(m)]) },
    { campo: "pagamento", nome: "Pagamento", tutti: "Pagate e da pagare", voci: [["pagate", t("Pagata")], ["da_pagare", t("Da pagare")]] },
    { campo: "origine", nome: "Origine", tutti: "Ogni origine", voci: [["banca", t("Da banca")], ["mano", t("Inserite a mano")]] },
  ];
  const accesi = campiFiltro.filter(c => filtri[c.campo]);
  const elenco = erroreUscite ? (
    <div role="alert" className="flex items-center gap-2 text-sm">
      {t("Non riesco a caricare le uscite.")}
      <Button variant="outline" size="sm" onClick={() => void rileggiUscite()}>{t("Riprova")}</Button>
    </div>
  ) : caricaUscite ? <p role="status">{t("Caricamento…")}</p> : (
    <div className="min-w-0 space-y-2">
      {uscite.length > 0 && (
        <div className="space-y-2">
          {/* Sempre a vista quello che si usa ogni giorno; il resto sta in «Filtri», e se è acceso si vede qui sotto. */}
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <div className="relative min-w-0 grow basis-full sm:basis-40">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
              <Input aria-label={t("Cerca nelle uscite")} title={t("Protocollo interno") + " · " + t("Cerca descrizione, fornitore, commessa, mezzo…")} className="h-8 pl-8 text-xs" placeholder={t("Cerca descrizione, fornitore, commessa, mezzo…")} value={filtri.cerca} onChange={(e) => imposta("cerca", e.target.value)} />
            </div>
            {opzioni.tipi.length > 0 && <select aria-label={t("Tipo di spesa")} className={`${campoSel} w-48 min-w-0 shrink ${filtri.tipo ? "border-primary bg-primary/5 font-medium text-primary" : ""}`} value={filtri.tipo ?? ""} onChange={(e) => imposta("tipo", e.target.value)}>
              <option value="">{t("Tutti i tipi di spesa")}</option>{opzioni.tipi.map((x) => <option key={x.chiave} value={x.chiave}>{t(x.etichetta)} ({x.n})</option>)}
            </select>}
            <Button type="button" size="sm" variant="outline" className={rapido(filtri.soloDaClassificare)} title={t("Senza conto")} aria-pressed={filtri.soloDaClassificare} onClick={() => imposta("soloDaClassificare", !filtri.soloDaClassificare)}>
              {t("Da classificare")} <span className="tabular-nums opacity-70">{opzioni.daClassificare}</span>
            </Button>
            {(opzioni.piccole > 0 || filtri.piccole) && <select aria-label={t("Spese piccole")} className={`${campoSel} w-44 min-w-0 shrink-0 ${filtri.piccole ? "border-primary bg-primary/10 font-medium text-primary" : ""}`} value={filtri.piccole ?? ""} onChange={(e) => { const piccole = e.target.value as FiltriUscite["piccole"]; setFiltri(f => ({ ...f, piccole, importoDa: "", importoA: "" })); }}>
              <option value="">{t("Tutti gli importi")}</option>
              <option value="nascondi">{t("Nascondi fino a {soglia} €", { soglia: SOGLIA_PICCOLE })} ({opzioni.piccole})</option>
              <option value="solo">{t("Solo fino a {soglia} €", { soglia: SOGLIA_PICCOLE })} ({opzioni.piccole})</option>
            </select>}
            <div role="group" aria-label={t("Importo")} title={t("Totale")} className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              {([["importoDa", "Da €", "Importo minimo"], ["importoA", "A €", "Importo massimo"]] as const).map(([campo, testo, nome]) => <label key={campo} className="flex items-center gap-1 whitespace-nowrap">
                {t(testo)}<Input aria-label={t(nome)} inputMode="decimal" className={`h-8 w-16 px-2 text-xs tabular-nums ${filtri[campo] ? "border-primary bg-primary/5 font-medium text-primary" : ""}`}
                  aria-invalid={Number.isNaN(numeroScritto(filtri[campo] ?? "")) || undefined} value={filtri[campo] ?? ""} onChange={e => impostaImporto(campo, e.target.value)} />
              </label>)}
            </div>
            <Popover>
              <PopoverTrigger asChild><Button type="button" size="sm" variant="outline" className={rapido(accesi.length > 0)}>
                <SlidersHorizontal className="h-3.5 w-3.5" />{t("Filtri")}{accesi.length > 0 && <span className="tabular-nums">{accesi.length}</span>}
              </Button></PopoverTrigger>
              <PopoverContent align="end" className="max-h-[70vh] w-[min(92vw,32rem)] overflow-auto p-3" onWheel={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                  {campiFiltro.map(c => <label key={c.campo} className="min-w-0 space-y-1 text-xs text-muted-foreground"><span>{t(c.nome)}</span>
                    <select className={campoSel + " w-full text-foreground"} value={filtri[c.campo] ?? ""} onChange={e => imposta(c.campo, e.target.value as never)}>
                      <option value="">{t(c.tutti)}</option>{c.voci.map(([v, testo]) => <option key={v} value={v}>{testo}</option>)}
                    </select></label>)}
                  <label className="min-w-0 space-y-1 text-xs text-muted-foreground"><span>{t("Ordina per")}</span>
                    <select className={campoSel + " w-full text-foreground"} value={filtri.ordine} onChange={(e) => imposta("ordine", e.target.value as OrdineUscite)}>
                      <option value="data_desc">{t("Più recenti")}</option><option value="data_asc">{t("Più vecchie")}</option>
                      <option value="importo_desc">{t("Importo più alto")}</option><option value="importo_asc">{t("Importo più basso")}</option>
                      <option value="nome">{t("Nome")}</option><option value="protocollo">{t("Protocollo interno")}</option>
                    </select></label>
                </div>
              </PopoverContent>
            </Popover>
          </div>
          {accesi.length > 0 && <div className="flex flex-wrap gap-1.5">
            {accesi.map(c => <button key={c.campo} type="button" aria-label={t("Togli {nome}", { nome: t(c.nome) })} onClick={() => imposta(c.campo, "" as never)}
              className="inline-flex h-6 max-w-[18rem] items-center gap-1 rounded-full bg-primary/10 px-2.5 text-xs text-primary hover:bg-primary/20">
              <span className="truncate">{t(c.nome)}: {c.voci.find(([v]) => v === filtri[c.campo])?.[1] ?? filtri[c.campo]}</span><X className="size-3 shrink-0" aria-hidden="true" />
            </button>)}
          </div>}
          {/* Una riga sola: compare solo ciò che ha un numero da dire. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span role="status" title={t("Imponibile")}>{t("{n} di {tot} uscite · {totale}", { n: visibili.length, tot: uscite.length, totale: formatCurrency(totaleUscite(visibili)) })}</span>
            {perImporto.length > 0 && <span className="inline-flex items-center gap-2 rounded bg-amber-100 px-2 py-0.5 text-amber-900">
              {t("{n} nascoste per importo · {totale}", { n: perImporto.length, totale: formatCurrency(totaliVista(perImporto).totale) })}
              <button type="button" className="font-medium underline" onClick={() => setFiltri(f => ({ ...f, importoDa: "", importoA: "" }))}>{t("Mostra tutte")}</button>
            </span>}
            {somme.iva !== 0 && <span className="tabular-nums">{t("IVA")} {formatCurrency(somme.iva)} · {t("Totale")} {formatCurrency(somme.totale)}</span>}
            {(["netto", "pagato", "residuo"] as const).map(c => sommaRiscontro(c) !== "—" && <span key={c} className="tabular-nums">{t(c === "netto" ? "Prima nota" : c === "pagato" ? "Pagato" : "Residuo")} <b className="font-medium text-foreground">{sommaRiscontro(c)}</b></span>)}
            {(confronti.size > 0 || filtri.doppioni) && <button className="text-amber-800 underline" aria-pressed={!!filtri.doppioni} onClick={() => imposta("doppioni", !filtri.doppioni)}>{t("Possibili doppioni con fatture")} · {periodo} ({confronti.size})</button>}
            {controlli.isLoading ? <span aria-live="polite">{t("Caricamento…")}</span> : controlli.isError ?
              <span role="alert">{t("Controlli non disponibili")} <button className="underline" onClick={() => void controlli.refetch()}>{t("Riprova")}</button></span> :
              <button className="rounded border px-2 py-1 aria-pressed:bg-amber-100" aria-pressed={!!filtri.verifica} onClick={() => imposta("verifica", !filtri.verifica)}>{t("Da verificare")} ({daVerificare})</button>}
            {nFiltri > 0 && <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setFiltri(FILTRI_VUOTI)}>{t("Azzera i filtri")}</button>}
            <div className="ml-auto flex flex-wrap items-center gap-1">
              {puoModificare && nSuggeriti > 0 && <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={applicaInBlocco.isPending} title={[...suggerimenti].map(([c, ids]) => `${c}: ${ids.length}`).join("\n")} onClick={() => void applicaSuggerimenti()}>
                {t("Assegna i conti proposti")} <span className="tabular-nums text-muted-foreground">{nSuggeriti}</span>
              </Button>}
              {puoModificare && ultime.length > 0 && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={applicaInBlocco.isPending || ripristina.isPending}
                onClick={() => ripristina.mutate()}>{t("Annulla ultima assegnazione")} ({ultime.length})</Button>}
              <Popover>
                <PopoverTrigger asChild><Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs"><Columns3 className="h-3.5 w-3.5" />{t("Colonne")}</Button></PopoverTrigger>
                {/* La finestra blocca rotella e dito fuori da sé, e questo menu è fuori: senza fermare l'evento la lista non scorre. */}
                <PopoverContent align="end" className="max-h-80 w-60 overflow-auto p-2 text-xs" onWheel={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}>
                  <div className="mb-1 flex gap-3 border-b pb-1">
                    <button type="button" onClick={() => nascondi([])} className="text-primary">{t("Seleziona tutto")}</button>
                    <button type="button" className="text-primary" onClick={() => nascondi(ordine.filter(i => !colonneEssenziali.includes(i)))}>{t("Compatta")}</button>
                  </div>
                  {ordine.map((i, j) => <div key={i} className="flex items-center justify-between gap-2 p-1">
                    <label className="flex items-center gap-2"><input disabled={i === 0} type="checkbox" checked={attive.includes(i)} onChange={() => nascondi(attive.includes(i) ? [...nascoste,i] : nascoste.filter(n => n !== i))} />{t(titoli[i])}</label>
                    {j > 0 && <button type="button" aria-label={t("Sposta a sinistra") + " " + t(titoli[i])} onClick={() => {
                      const copia = [...ordine]; copia.splice(j,1); copia.splice(j-1,0,i); cambiaOrdine(copia);
                    }}>←</button>}
                  </div>)}
                </PopoverContent>
              </Popover>
              {visibili.length > 0 && <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => scaricaCsv(`uscite-senza-fattura-${oggi}`, csvUscite(visibili, nomeCommessaCorto))}><Download className="h-3.5 w-3.5" />{t("Esporta CSV")}</Button>}
            </div>
          </div>
        </div>
      )}
      {puoModificare && selezioneVisibile.length > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-2 overflow-x-auto [&>*]:shrink-0 sm:flex-wrap sm:overflow-visible rounded-md border border-primary/40 bg-primary/5 p-2 text-xs shadow-sm backdrop-blur" role="region" aria-label={t("Azioni sulle uscite selezionate")}>
          <strong>{t("{n} selezionate", { n: selezioneVisibile.length })}</strong>
          <span className="tabular-nums text-muted-foreground" title={t("Totale")}>{formatCurrency(totaliVista(righeScelte).totale)}</span>
          {selezioneVisibile.length < selezionate.size && <span>{t("Le uscite nascoste dai filtri sono escluse.")}</span>}
          {contiPiano === undefined ? statoPiano : contiPiano ?
            <SelettoreContoPiano conti={contiPiano} etichetta={t("Assegna conto…")} disabled={applicaInBlocco.isPending} scegli={c => applicaInBlocco.mutate({ patch: assegnaConto(c) })} /> :
          <select aria-label={t("Assegna conto di costo")} className={campoSel} value="" disabled={applicaInBlocco.isPending} onChange={(e) => e.target.value && applicaInBlocco.mutate({ patch: { category: e.target.value } })}>
            <option value="">{t("Assegna conto…")}</option>{conti.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>}
          <select aria-label={t("Assegna mezzo")} className={campoSel} value="" disabled={applicaInBlocco.isPending} onChange={(e) => e.target.value && applicaInBlocco.mutate({ patch: { mezzo_id: e.target.value } })}>
            <option value="">{t("Assegna mezzo…")}</option>{(scelte?.mezzi ?? []).map((m) => <option key={m.id} value={m.id}>{m.targa ? `${m.nome} · ${m.targa}` : m.nome}</option>)}
          </select>
          <select aria-label={t("Assegna commessa")} className={`${campoSel} max-w-[13rem]`} value={bloccoCommessa} onChange={(e) => setBloccoCommessa(e.target.value)}>
            <option value="">{t("Assegna commessa…")}</option><option value={SENZA_COMMESSA}>{t("Costo generale (nessuna commessa)")}</option>
            {opzioniCommesse.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {bloccoCommessa && <Button size="sm" className="h-8" disabled={applicaInBlocco.isPending} title={t("La commessa scelta sostituisce eventuali ripartizioni già inserite.")} onClick={() => applicaInBlocco.mutate({ patch: { order_id: bloccoCommessa === SENZA_COMMESSA ? null : bloccoCommessa, allocations: null } })}>{t("Applica commessa")}</Button>}
          <Button size="sm" variant="outline" className="h-8 px-2 text-xs" disabled={applicaInBlocco.isPending || righeScelte.every(u => !u.order_id && !u.allocations?.length)} title={t("Costo generale (nessuna commessa)")}
            onClick={() => applicaInBlocco.mutate({ patch: { order_id: null, allocations: null } })}>{t("Spese generali")}</Button>
          {stessoTipo.length > 1 && <Button size="sm" variant="outline" className="h-8 px-2 text-xs" title={t("Le uscite in elenco dello stesso tipo di quella scelta")}
            onClick={() => setSelezionate(new Set(stessoTipo.map(u => u.id)))}>{t("Seleziona le simili ({n})", { n: stessoTipo.length })}</Button>}
          <Button size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" onClick={() => scaricaCsv(`uscite-senza-fattura-${oggi}`, csvUscite(righeScelte, nomeCommessaCorto))}><Download className="size-3.5" aria-hidden="true" />{t("Esporta selezionate")}</Button>
          <Popover open={altreAzioni} onOpenChange={setAltreAzioni}>
            <PopoverTrigger asChild><Button size="sm" variant="outline" className="h-8 px-2 text-xs" disabled={applicaInBlocco.isPending}>{t("Altre azioni")}</Button></PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3 p-3">
              <div className="space-y-1"><Label>{t("Assegna fornitore")}</Label>
                <SupplierSelect value="" placeholder={t("Assegna fornitore…")} fallbackCompanyId={companyId} searchable allowCreate={false}
                  onValueChange={(v) => { if (!v) return; setAltreAzioni(false); applicaInBlocco.mutate({ patch: { supplier_id: v } }); }} /></div>
              <div className="space-y-1"><Label htmlFor="us-blocco-mese">{t("Mese di competenza")}</Label>
                <div className="flex gap-2"><Input id="us-blocco-mese" type="month" className="h-9" value={bloccoMese} onChange={(e) => setBloccoMese(e.target.value)} />
                  <Button size="sm" className="h-9" disabled={!/^\d{4}-\d{2}$/.test(bloccoMese)} onClick={() => { setAltreAzioni(false); setBloccoMese(""); applicaInBlocco.mutate({ patch: { mese_competenza: `${bloccoMese}-01` } }); }}>{t("Applica")}</Button></div></div>
            </PopoverContent>
          </Popover>
          <Button size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs text-destructive hover:text-destructive" disabled={applicaInBlocco.isPending || eliminaScelte.isPending} onClick={() => righeScelte.length === 1 ? setDaEliminare(righeScelte[0]) : setConfermaElimina(true)}><Trash2 className="size-3.5" aria-hidden="true" />{t("Elimina")}</Button>
          <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={() => { setSelezionate(new Set()); setBloccoCommessa(""); }}>{t("Deseleziona")}</Button>
        </div>
      )}
      {filtri.soloDaClassificare && <p className="text-xs text-muted-foreground">{t("Uscite senza un conto di costo specifico. Apri una riga per assegnarlo.")}</p>}
      <div className={`max-h-[56vh] divide-y overflow-auto rounded-md border ${puoModificare && selezioneVisibile.length > 0 ? "sm:max-h-[calc(94vh-15.5rem)]" : "sm:max-h-[calc(94vh-12rem)]"}`}>
        {!uscite.length && <p className="p-3 text-sm text-muted-foreground">{permessi.canReconcileBankTransactions ? t("Ancora nessuna uscita. Scrivine una a mano, oppure prendi commissioni, canoni e bolli dai movimenti della banca.") : t("Ancora nessuna uscita.")}</p>}
        {uscite.length > 0 && !visibili.length && <p className="p-3 text-sm text-muted-foreground">{t("Nessuna uscita con questi filtri.")}</p>}
        {visibili.length > 0 && <div style={minimo} className="sticky top-0 z-10 flex h-8 items-center bg-muted text-xs font-medium">
          {puoModificare && <span className={fermaSinistra} title={t("Seleziona tutte ({n})", { n: visibili.length })}>
            <Checkbox checked={tutteSelezionate} onCheckedChange={(v) => setSelezionate(v === true ? new Set(idVisibili) : new Set())} aria-label={t("Seleziona tutte le uscite filtrate")} />
          </span>}
          <div className={colonne + " h-full"} style={griglia}>
            {titoli.map((label, i) => {
              const versi = ordinaPer[i], attivo = !!versi?.includes(filtri.ordine);
              const Freccia = filtri.ordine.endsWith("_asc") || filtri.ordine === "nome" ? ArrowUp : ArrowDown;
              return <span style={cella(i)} key={label} title={t(label)} className={i === 0 ? primaColonna + " flex items-center" : [5,8,9,18,19].includes(i) ? "text-right" : ""}>
                {versi ? <button type="button" aria-label={t("Ordina per") + " " + t(label)} aria-pressed={attivo} className="inline-flex items-center gap-0.5 hover:text-primary"
                  onClick={() => imposta("ordine", versi[1] && filtri.ordine === versi[0] ? versi[1] : versi[0])}>{t(label)}{attivo && <Freccia className="size-3" aria-hidden="true" />}</button> : t(label)}
              </span>;
            })}
          </div>
          {conAzioni && <span className={fermaDestra} style={{ width: `${larghezzaAzioni}rem` }} />}
        </div>}
        {visibili.map(rigaElenco)}
      </div>
    </div>
  );

  const dialoghi = (
    <>
      {daBanca && <Suspense fallback={null}><ChiudiSpeseBancarie companyId={companyId} accounts={contiBanca.data ?? []} open onOpenChange={setDaBanca}
        onFatto={() => { aggiornaCosti(); refreshFinancialQueries(qc); }} /></Suspense>}
      {protocollo && <ProtocolloUscita key={protocollo.id} companyId={companyId} costo={protocollo} etichetta={protocollo.etichetta} onChiudi={() => setProtocollo(null)} aggiorna={aggiornaCosti} />}
      {pagamento && permessi.canViewCosts && <ExpensePaymentDialog costId={pagamento} onClose={() => {
        setPagamento(null); aggiornaCosti();
      }} />}
      {costo && <Dialog open={!dialogo} onOpenChange={open => { if (!open) setDettaglio(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[96vw] sm:max-w-[min(96vw,94rem)]">
          <DialogHeader>
            <div className="flex items-start justify-between gap-2 pr-6">
              <div className="min-w-0"><DialogTitle>{costo.name}</DialogTitle><DialogDescription>{t("Costo senza fattura · {data}", { data: formatDateShort(costo.documento_data ?? costo.due_date) })}</DialogDescription></div>
              {puoModificare && <Button variant="outline" size="sm" disabled={contiPiano === undefined} onClick={() => {
                const conto = contiPiano ? risolviConto(contiPiano, costo.category, costo.conto_generale_id) : undefined;
                scegli(conto); setInModifica(null); setFile([]);
                setForm({ ...formDaUscita(costo), categoria: conto ? nomeConto(conto) : costo.category ?? "altro", data: oggi, scadenza: oggi, riferimento: "", mese: "", pagata: false, dataPagamento: "", note: "" });
                setDettaglio(null); setDialogo(true);
              }}>{t("Duplica come da pagare")}</Button>}
              {posizione >= 0 && visibili.length > 1 && <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("Uscita precedente")} disabled={posizione === 0} onClick={() => setDettaglio(visibili[posizione - 1].id)}><ChevronLeft className="h-4 w-4" /></Button>
                <span className="tabular-nums">{posizione + 1}/{visibili.length}</span>
                <Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("Uscita successiva")} disabled={posizione === visibili.length - 1} onClick={() => setDettaglio(visibili[posizione + 1].id)}><ChevronRight className="h-4 w-4" /></Button>
              </div>}
            </div>
          </DialogHeader>
          {puoModificare && <a className="text-xs text-primary underline" target="_blank" rel="noopener noreferrer"
            href={"/azienda/costi?tab=spese-fisse&costo=" + encodeURIComponent(costo.id)}>{t("Gestisci ricorrenza in Costi")}</a>}
          {controllo && <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <strong>{t("Protocollo interno")} {controllo.protocollo || "—"}</strong> · {t("Prot. cantiere")} {puoModificare && riscontri?.get(costo.id)?.autorizzato
              ? <button type="button" className="font-medium text-primary underline underline-offset-2" title={t("Cambia protocollo")} onClick={() => setProtocollo({ id: costo.id, name: costo.name, etichetta: controllo.cantiere ?? null })}>{controllo.cantiere || t("Assegna")}</button>
              : controllo.cantiere || "—"} · {t("Prima nota")} {t(controllo.prima)} {controllo.netto != null && formatCurrency(controllo.netto)} · {t("Contabilità generale")} {t(controllo.contabile)} {controllo.scritture}
            <p className="mt-1">{t("Mese di competenza")} · {(costo.mese_competenza || costo.documento_data || costo.due_date)?.slice(0,7) || "—"} · {t("Imponibile")} {formatCurrency(costo.amount)} · {t(controllo.esito)}</p>
            {permessi.canViewCosts && permessi.canViewMargins && <MarginiUscita companyId={companyId} costo={costo} />}
            {riscontri?.get(costo.id) && <RevisioneUscita companyId={companyId} versione={costo.updated_at} r={riscontri.get(costo.id)!}
              coerente={!controllo.verifica && controllo.esito !== "Non disponibile"} aggiorna={aggiornaCosti} />}
            {controllo.verifica && <p className="text-amber-800">{t("Verifica movimenti, acconti e storni prima di registrare altri pagamenti.")}</p>}
          </div>}
          <DettaglioUscitaSenzaFattura key={costo.id} piano={contiPiano} statoPiano={statoPiano} costo={costo} companyId={companyId} puoModificare={puoModificare} conti={conti} opzioniCommesse={opzioniCommesse} nomiCommesse={nomiCommesse}
            mezzi={(scelte?.mezzi ?? []).map((x) => ({ value: x.id, label: x.targa ? `${x.nome} · ${x.targa}` : x.nome }))}
            onModifica={() => apriModifica(costo)} onElimina={() => setDaEliminare(costo)} onChiudi={() => setDettaglio(null)} aggiorna={aggiornaCosti}
            simili={usciteSimili(uscite, costo)} suggerimento={proponi(costo)} onApplicaASimili={(ids, conto) => applicaInBlocco.mutate({ patch: { category: conto }, ids })} />
        </DialogContent>
      </Dialog>}
      <Dialog open={dialogo} onOpenChange={(v) => (v ? setDialogo(true) : chiudi())}>
        <DialogContent className="max-h-[90vh] overflow-auto w-[96vw] sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{inModifica ? t("Modifica uscita senza fattura") : t("Nuova uscita senza fattura")}</DialogTitle>
            <DialogDescription>{t("Non è una fattura: non entra nel registro IVA. Se poi arriva la fattura vera, questa va tolta per non contare il costo due volte.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="us-desc">{t("Cos'è")}</Label><Input id="us-desc" value={form.descrizione} maxLength={200} onChange={(e) => set("descrizione", e.target.value)} placeholder={t("Bollo, tassa comunale…")} /></div>
            <div className="space-y-1"><Label htmlFor="us-imp">{t("Importo €")}</Label><Input id="us-imp" ref={campoImporto} inputMode="decimal" value={form.imponibile} onChange={(e) => set("imponibile", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="us-iva">{t("IVA %")}</Label><Input id="us-iva" inputMode="decimal" value={form.aliquota} onChange={(e) => set("aliquota", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="us-data">{t("Data")}</Label><Input id="us-data" type="date" value={form.data} onChange={(e) => set("data", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="us-mese">{t("Mese di competenza")}</Label><Input id="us-mese" type="month" value={meseMostrato(form)} onChange={(e) => set("mese", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="us-scadenza">{t("Scadenza pagamento")}</Label><Input id="us-scadenza" type="date" required value={form.scadenza ?? form.data} onChange={e => set("scadenza", e.target.value)} /></div>
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.pagata} onCheckedChange={v => set("pagata", v === true)} />{t("Già pagata")}</label>
              {form.pagata && <p className="text-xs text-muted-foreground">{t("La spunta non crea un movimento di prima nota.")}</p>}
              <Label htmlFor="us-pagamento" className="sr-only">{t("Pagata il")}</Label>
              <Input id="us-pagamento" type="date" disabled={!form.pagata} required={form.pagata} value={form.pagata ? (form.dataPagamento ?? "") : ""} onChange={e => set("dataPagamento", e.target.value)} />
            </div>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="us-rif">{t("Riferimento del documento")}</Label><Input id="us-rif" value={form.riferimento} maxLength={100} onChange={(e) => set("riferimento", e.target.value)} placeholder={t("Numero ricevuta, avviso…")} /></div>
            {/* Fornitore con la ricerca e il «+» per crearlo (12/11/2026): era una tendina con
                tutti i fornitori, senza ricerca, che non si scorreva bene con le frecce o col
                trackpad; e chi non c'era (il Comune, per una tassa) non si poteva aggiungere. */}
            <div className="space-y-1 sm:col-span-2">
              <Label>{t("Fornitore o ente")}</Label>
              <SupplierSelect value={form.fornitoreId} onValueChange={(v) => set("fornitoreId", v ?? "")} fallbackCompanyId={companyId} searchable allowCreate />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2"><Label>{form.commesse.length > 1 ? t("Commesse, macrocommesse e quote") : t("Commessa o macrocommessa")}</Label>
                {form.commesse.length > 1 && <div role="group" aria-label={t("Unità delle quote")} className="flex gap-1">
                  <Button type="button" size="sm" className="h-7" variant={inEuro ? "ghost" : "secondary"} aria-pressed={!inEuro} onClick={() => cambiaModoQuota(false)}>{t("Percentuale")}</Button>
                  <Button type="button" size="sm" className="h-7" variant={inEuro ? "secondary" : "ghost"} aria-pressed={inEuro} onClick={() => cambiaModoQuota(true)}>{t("Importo €")}</Button>
                </div>}
              </div>
              {form.commesse.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <ViaggioSelect
                      label={t("Commessa {i}", { i: i + 1 })}
                      value={c.id || NESSUNO}
                      onValueChange={(v) => cambiaCommessa(i, v === NESSUNO ? "" : v)}
                      emptyMessage={t("Nessuna corrispondenza.")}
                      options={[{ value: NESSUNO, label: form.commesse.length === 1 ? "Spese generali · senza commessa" : "Nessuna" }, ...opzioniCommesse]}
                    />
                  </div>
                  {form.commesse.length > 1 && (
                    <>
                      <Input aria-label={`Quota commessa ${i + 1} ${inEuro ? "€" : "%"}`} inputMode="decimal" className="w-20" value={inEuro ? c.euro ?? "" : c.pct} onChange={(e) => cambiaQuota(i, e.target.value)} />
                      <span className="text-xs text-muted-foreground">{inEuro ? "€" : "%"}</span>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Togli commessa {i}", { i: i + 1 })} onClick={() => togliCommessa(i)}><X className="h-4 w-4" /></Button>
                    </>
                  )}
                </div>
              ))}
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={aggiungiCommessa}><Plus className="mr-1 h-3 w-3" />{t("Dividi su un'altra commessa")}</Button>
            </div>
            <div className="space-y-1">
              <Label>{t("Conto di costo")}</Label>
              {contiPiano === undefined ? statoPiano : contiPiano ?
                <SelettoreContoPiano conti={contiPiano} corrente={contoForm?.id}
                  etichetta={contoForm ? nomeConto(contoForm) : inModifica && form.categoria ? form.categoria : t("Da scegliere")}
                  scegli={c => { scegli(c); setContoDeciso(true); }} /> : nuovoConto !== null ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input autoFocus value={nuovoConto} onChange={(e) => setNuovoConto(e.target.value)} placeholder={t("Nome del conto, per esempio Leasing")}
                    aria-label={t("Nome del conto di costo nuovo")}
                    onKeyDown={(e) => { if (e.key === "Enter" && nuovoConto.trim()) aggiungiConto.mutate(nuovoConto); if (e.key === "Escape") setNuovoConto(null); }} />
                  <Button type="button" size="sm" disabled={!nuovoConto.trim() || aggiungiConto.isPending} onClick={() => aggiungiConto.mutate(nuovoConto)}>
                    {aggiungiConto.isPending ? t("Aggiungo…") : t("Aggiungi")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setNuovoConto(null)}>{t("Annulla")}</Button>
                </div>
              ) : (
                <ViaggioSelect label={t("Conto di costo")}
                  value={contoProposto?.conto ?? form.categoria ?? ""} onValueChange={v => { if (v === VOCE_NUOVO_CONTO) setNuovoConto(""); else { set("categoria", v); setContoDeciso(true); } }}
                  options={[...conti.map(c => ({ value: c, label: c })), { value: VOCE_NUOVO_CONTO, label: t("+ Nuovo conto di costo…") }]}
                  emptyMessage={t("Nessun conto trovato.")} />
              )}
              {contoProposto && <p className="text-xs text-muted-foreground">{t("Proposto dalla descrizione: puoi cambiarlo.")}</p>}
            </div>
            <Scelta etichetta={t("Mezzo")} valore={form.mezzoId} cambia={(v) => set("mezzoId", v)} opzioni={(scelte?.mezzi ?? []).map((x) => [x.id, x.targa ? `${x.nome} · ${x.targa}` : x.nome])} />
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="us-note">{t("Note")}</Label><Textarea id="us-note" rows={2} maxLength={2000} value={form.note} onChange={(e) => set("note", e.target.value)} placeholder={t("A cosa si riferisce, chi l'ha pagata…")} /></div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{t("Documenti")}</Label>
              <input ref={fileInput} type="file" multiple className="hidden" aria-label={t("Scegli i documenti")} onChange={(e) => { const nuovi = Array.from(e.target.files ?? []); setFile((f) => [...f, ...nuovi]); e.target.value = ""; }} />
              {file.map((f, i) => (
                <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded border px-2 py-1 text-sm">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-xs text-muted-foreground">{dimensioneLeggibile(f.size)}</span>
                  <Button type="button" size="icon" variant="ghost" className="h-6 w-6" aria-label={t("Togli {name}", { name: String(f.name ?? "") })} onClick={() => setFile((l) => l.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}><Paperclip className="mr-1.5 h-3.5 w-3.5" />{t("Allega ricevuta, F24, foto…")}</Button>
            </div>
          </div>
          {errore && form.descrizione && <p className="text-xs text-muted-foreground">{errore}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={chiudi}>{t("Annulla")}</Button>
            {!inModifica && <Button variant="outline" disabled={!!errore || salva.isPending || contiPiano === undefined} title={t("Resta tutto com'è tranne l'importo.")} onClick={() => salva.mutate(true)}>{t("Salva e aggiungi un'altra")}</Button>}
            <Button disabled={!!errore || salva.isPending || contiPiano === undefined} onClick={() => salva.mutate(false)}>{inModifica ? t("Salva modifiche") : t("Salva")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confermaElimina} onOpenChange={(v) => { if (!v && !eliminaScelte.isPending) setConfermaElimina(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare le uscite selezionate?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("{n} uscite · {totale}", { n: righeScelte.length, totale: formatCurrency(totaleUscite(righeScelte)) })}. {t("I costi escono dai conti, insieme ai documenti allegati. Non si recuperano.")}
              {righeScelte.some(u => leggiNoteUscita(u.notes).movimentoBancaId) && <><br />{t("Alcune vengono dalla banca: sono spese vere, e il loro movimento resterebbe senza uscita.")}</>}
              {righeScelte.some(uscitaPiccola) && <><br />{t("Per toglierle solo dalla vista scegli «Nascondi fino a {soglia} €».", { soglia: SOGLIA_PICCOLE })}</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={eliminaScelte.isPending}>{t("Annulla")}</AlertDialogCancel>
            {/* La finestra resta aperta finché non ha finito: con molte uscite ci vuole qualche secondo. */}
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={eliminaScelte.isPending || !righeScelte.length} onClick={(e) => { e.preventDefault(); eliminaScelte.mutate(righeScelte.map(u => u.id)); }}>{eliminaScelte.isPending ? t("Eliminazione…") : t("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!daEliminare} onOpenChange={(v) => { if (!v) setDaEliminare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{name}»?", { name: String(daEliminare?.name ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Il costo esce dai conti, insieme ai documenti allegati. Non si recupera.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={elimina.isPending} onClick={() => daEliminare && elimina.mutate(daEliminare.id)}>{t("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (variante === "pillola") {
    return (
      <>
        <button
          type="button"
          onClick={() => setAperto(true)}
          title={uscite.length ? t("{n} uscite senza fattura · {totale}", { n: uscite.length, totale: formatCurrency(totale) }) : t("Bollo, tasse, spese senza fattura")}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted max-md:hidden"
        >
          <Receipt className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          {t("Uscite senza fattura")}
          <span className="tabular-nums text-muted-foreground">{uscite.length}</span>
        </button>
        <Dialog open={aperto} onOpenChange={open => { setAperto(open); if (!open) { setSelezionate(new Set()); setBloccoCommessa(""); } }}>
          <DialogContent className="max-h-[94vh] min-w-0 grid-cols-[minmax(0,1fr)] gap-3 overflow-auto w-[97vw] sm:max-w-[min(97vw,118rem)] sm:p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pr-8">
              <DialogTitle className="text-base">{t("Uscite senza fattura · {n}", { n: uscite.length })}{uscite.length > 0 ? ` · ${formatCurrency(totale)}` : ""}</DialogTitle>
              <DialogDescription className="min-w-0 flex-1 basis-40 truncate text-xs" title={t("Bollo, tasse, spese senza fattura, con i loro documenti. Non entrano nel registro IVA.")}>{t("Bollo, tasse, spese senza fattura, con i loro documenti. Non entrano nel registro IVA.")}</DialogDescription>
              {puoModificare && <div className="flex flex-wrap gap-2">
                {permessi.canReconcileBankTransactions && <Button size="sm" variant="outline" className="h-8 text-xs" title={t("Commissioni, canoni e bolli già nei movimenti: si registrano tutti insieme, già pagati.")} onClick={() => setDaBanca(true)}><Landmark className="mr-1.5 h-3.5 w-3.5" />{t("Prendi dalla banca")}</Button>}
                <Button size="sm" className="h-8 text-xs" onClick={() => setDialogo(true)}><Plus className="mr-1.5 h-3.5 w-3.5" />{t("Nuova uscita")}</Button>
              </div>}
            </div>
            {elenco}
          </DialogContent>
        </Dialog>
        {dialoghi}
      </>
    );
  }

  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="flex flex-1 items-center gap-2 text-left text-sm font-medium" aria-expanded={aperto} onClick={() => setAperto((v) => !v)}>
            <ChevronDown className={`h-4 w-4 transition-transform ${aperto ? "rotate-180" : ""}`} />
            {t("Uscite senza fattura · {n}", { n: uscite.length })}{uscite.length > 0 ? ` · ${formatCurrency(totale)}` : ""}
          </button>
          {puoModificare && <Button size="sm" variant="outline" onClick={() => setDialogo(true)}><Plus className="mr-1.5 h-3.5 w-3.5" />{t("Nuova uscita")}</Button>}
        </div>
        {aperto && elenco}
      </CardContent>
      {dialoghi}
    </Card>
  );
}

function Scelta({ etichetta, valore, cambia, opzioni }: { etichetta: string; valore: string; cambia: (v: string) => void; opzioni: Array<[string, string]> }) {
  const t = useT();
  // Con la ricerca, come il fornitore: frecce, Invio e scorrimento funzionano anche dentro la finestra.
  return (
    <div className="space-y-1">
      <Label>{etichetta}</Label>
      <ViaggioSelect
        label={etichetta}
        value={valore || NESSUNO}
        onValueChange={(v) => cambia(v === NESSUNO ? "" : v)}
        emptyMessage={t("Nessuna corrispondenza.")}
        options={[{ value: NESSUNO, label: "Nessuno" }, ...opzioni.map(([value, label]) => ({ value, label }))]}
      />
    </div>
  );
}
