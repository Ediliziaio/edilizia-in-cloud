import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiColonneUscite } from "@/lib/costi/colonneUscite";
import { MarginiUscita, RevisioneUscita } from "./RevisioneUscita";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { usePianoUscite } from "@/hooks/usePianoUscite";
import { assegnaConto, nomeConto, risolviConto, type ContoUscita } from "@/lib/costi/contoUscita";
import { SelettoreContoPiano } from "./SelettoreContoPiano";
/**
 * Le uscite senza fattura: bollo, tassa, F24 di un cantiere. Stanno accanto alle fatture dei fornitori con
 * un'etichetta chiara, ma non sono fatture: fuori dal registro IVA e dai totali dei documenti.
 */
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Paperclip, SlidersHorizontal, Plus, Receipt, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { erroreUscita, formDaUscita, meseMostrato, partiUguali, quoteInEuro, quoteInPercentuale, rigaUscita, type FormUscita } from "@/lib/costi/usciteSenzaFattura";
import { scaricaCsv } from "@/lib/csv";
import { confrontaDocumenti, totaliVista, type PerConfronto, FILTRI_VUOTI, csvUscite, usciteSimili, suggerisciConto, suggerimentiPerConto, SENZA_COMMESSA, filtraUscite, filtriAttivi, opzioniUscite, totaleUscite, type FiltriUscite, type OrdineUscite } from "@/lib/costi/filtriUscite";
import { verificaUscita, type Riscontro } from "@/lib/costi/riscontroUscite";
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
  const piano = usePianoUscite(companyId, aperto || dialogo || !!dettaglio);
  // Il trigger accetta l’ID solo con la contabilità attiva. In modalità categorie
  // conserva codice e descrizione insieme, anche per conti con nomi uguali.
  const contiPiano = piano.isError || !piano.data ? undefined : piano.data.attiva ? piano.data.conti : null;
  const statoPiano = piano.isError ? <Button type="button" variant="outline" size="sm" onClick={() => void piano.refetch()}>{t("Piano dei conti non caricato")} · {t("Riprova")}</Button> : <span>{t("Caricamento…")}</span>;
  const chiudi = () => { scegli(undefined); setDialogo(false); setForm(vuoto); setFile([]); setInModifica(null); };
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
    mutationFn: async () => {
      const riga: Record<string, unknown> = { ...rigaUscita(form, companyId), ...(scelta ? assegnaConto(scelta) : {}) };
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
    onSuccess: ({ id, erroreFile, conFile, modificata }) => {
      const fatto = modificata ? t("Uscita aggiornata") : t("Uscita registrata");
      if (erroreFile) toast.warning(t("{fatto}, ma un documento non è stato caricato", { fatto }), { description: `${erroreFile} ${t("Riallegalo qui sotto.")}` });
      else toast.success(conFile ? t(conFile === 1 ? "{fatto} con il documento" : "{fatto} con {n} documenti", { fatto, n: conFile }) : fatto);
      chiudi(); setAperto(true); setDettaglio(id);
      aggiornaCosti();
      void qc.invalidateQueries({ queryKey: ["fattura-allegati"] });
      void qc.invalidateQueries({ queryKey: ["fattura-allegati-conteggi"] });
    },
    // Il messaggio tecnico («violates row-level security policy») non diceva cosa fare.
    onError: (e) => toast.error(t("Uscita non salvata"), { description: userErrorMessage(e, t("Non sono riuscito a salvarla. Riprova.")) }),
  });
  // Se poi arriva la fattura vera, l'uscita si toglie: prima la finestra lo diceva ma non si poteva.
  const [daEliminare, setDaEliminare] = useState<Uscita | null>(null);
  const elimina = useMutation({
    mutationFn: async (id: string) => {
      const { data: allegati } = await db.from("fattura_allegati").select("storage_path").eq("company_id", companyId).eq("company_cost_id", id);
      const { data, error } = await db.from("company_costs").delete().eq("id", id).eq("company_id", companyId).eq("senza_fattura", true).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("Non hai i permessi per questa operazione. Chiedi al titolare dell'azienda di darti l'accesso."));
      // Le righe degli allegati vanno via col costo; i file si tolgono dall'archivio.
      const percorsi = ((allegati ?? []) as Array<{ storage_path: string }>).map((a) => a.storage_path).filter(Boolean);
      if (percorsi.length) await supabase.storage.from("fatture-allegati").remove(percorsi);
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
    onSuccess: (nome) => { setNuovoConto(null); set("categoria", nome); },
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
  const contoForm = scelta ?? (contiPiano && risolviConto(contiPiano, form.categoria, uscite.find(u => u.id === inModifica)?.conto_generale_id));
  const controlli = useQuery({
    queryKey: ["uscite-senza-fattura", companyId, "riscontro", uscite.map(u => [u.id, u.updated_at])],
    enabled: (aperto || !!dettaglio) && !!uscite.length,
    retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const risultato = new Map<string, Riscontro>();
      for (let i = 0; i < uscite.length; i += 200) {
        const ids = uscite.slice(i, i + 200).map(u => u.id);
        const { data, error } = await db.rpc("riscontro_uscite", { p_company: companyId, p_ids: ids });
        if (error) throw error;
        for (const r of data as Riscontro[]) risultato.set(r.costo, r);
        if (ids.some(id => !risultato.has(id))) throw new Error("Riscontro incompleto");
      }
      return risultato;
    },
  });
  const riscontri = controlli.isError ? undefined : controlli.data;
  const classificate = useMemo(() => uscite.map(u => {
    const conto = contiPiano && risolviConto(contiPiano, u.category, u.conto_generale_id);
    return { ...u, category: conto ? nomeConto(conto) : u.category, riscontro: verificaUscita(u, riscontri?.get(u.id), piano.data?.attiva) };
  }), [uscite, contiPiano, riscontri, piano.data?.attiva]);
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
  const [filtri, setFiltri] = useState<FiltriUscite>(FILTRI_VUOTI);
  const imposta = <K extends keyof FiltriUscite>(k: K, v: FiltriUscite[K]) => setFiltri((f) => ({ ...f, [k]: v }));
  const nomeCommessaCorto = (id: string) => nomiCommesse.get(id) ?? "";
  const confronti = useMemo(() => confrontaDocumenti(uscite, fatture ?? []), [uscite, fatture]);
  const visibili = useMemo(() => filtraUscite(classificate, filtri, nomeCommessaCorto).filter(u => !filtri.doppioni || confronti.has(u.id)), [classificate, filtri, nomiCommesse, confronti]); // eslint-disable-line react-hooks/exhaustive-deps
  const opzioni = useMemo(() => opzioniUscite(classificate), [classificate]);
  const nFiltri = filtriAttivi(filtri);
  const [selezionate, setSelezionate] = useState<Set<string>>(new Set());
  const idVisibili = visibili.map((u) => u.id);
  const selezioneVisibile = idVisibili.filter(id => selezionate.has(id));
  const posizione = dettaglio ? idVisibili.indexOf(dettaglio) : -1;
  const tutteSelezionate = idVisibili.length > 0 && idVisibili.every((id) => selezionate.has(id));
  const attivaSelezione = (id: string) => setSelezionate((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [bloccoCommessa, setBloccoCommessa] = useState("");
  const [altriFiltri, setAltriFiltri] = useState(false);
  const filtriAltri = [filtri.fornitore, filtri.mezzo,filtri.anno, filtri.mese, filtri.origine, filtri.pagamento, filtri.ordine !== "data_desc" ? "x" : ""].filter(Boolean).length;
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
    mutationFn: async ({ patch, ids: idsScelti }: { patch: Record<string, unknown>; ids?: string[] }) => {
      if (typeof patch.category === "string" && contiPiano !== null) {
        const c = contiPiano && risolviConto(contiPiano, patch.category, typeof patch.conto_generale_id === "string" ? patch.conto_generale_id : null);
        if (!c) throw new Error(t("Nessun conto trovato."));
        patch = assegnaConto(c);
      }
      if (ripristina.isPending) throw new Error(t("Attendi il ripristino in corso."));
      const ids = idsScelti ?? selezioneVisibile;
      const prima = new Map(uscite.map(u => [u.id, u]));
      const ripristini: Ripristino[] = [];
      setUltime([]);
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
        for (const r of data ?? []) {
          const u = prima.get(r.id);
          if (!u?.updated_at || !r.updated_at || r.updated_at === u.updated_at) continue;
          ripristini.push({ id: u.id, versione: r.updated_at, prima: Object.fromEntries(
            Object.keys(patch).map(k => [k, u[k as keyof Uscita] ?? null])) });
        }
        setUltime([...ripristini]);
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
  // «Conti di solito»: le uscite ancora da classificare prendono il conto che le simili hanno già.
  const suggerimenti = useMemo(() => {
    const m = suggerimentiPerConto(classificate, visibili.filter(u => daClassificare(u.category)));
    if (contiPiano !== null) for (const nome of m.keys()) {
      if (!contiPiano || !risolviConto(contiPiano, nome)) m.delete(nome);
    }
    return m;
  }, [classificate, visibili, contiPiano]);
  const nSuggeriti = [...suggerimenti.values()].reduce((n, ids) => n + ids.length, 0);
  const applicaSuggerimenti = async () => {
    for (const [conto, ids] of suggerimenti) { try { await applicaInBlocco.mutateAsync({ patch: { category: conto }, ids }); } catch { return; } }
  };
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
  const colonne = "grid flex-1 items-center gap-x-3 text-xs";
  const larghezze = [13,9,9,8,6,7,8,8,6,7,8,9,7,6,6,6,7,8,7,7,7,5,8,4];
  const griglia = { gridTemplateColumns: attive.map(i => i === 0 ? "minmax(13rem,1fr)" : larghezze[i]+"rem").join(" ") };
  const barra = useRef<HTMLDivElement>(null);
  const tabella = useRef<HTMLDivElement>(null);
  const minimo = { minWidth: (attive.reduce((n,i) => n + larghezze[i] + 0.75, 0) + (puoModificare ? 7 : 1) + (permessi.canViewCosts ? 6 : 0)) + "rem" };
  const cella = (i: number) => ({ order: attive.indexOf(i), display: attive.includes(i) ? undefined : "none" });
  const elenco = erroreUscite ? (
    <div role="alert" className="flex items-center gap-2 text-sm">
      {t("Non riesco a caricare le uscite.")}
      <Button variant="outline" size="sm" onClick={() => void rileggiUscite()}>{t("Riprova")}</Button>
    </div>
  ) : caricaUscite ? <p role="status">{t("Caricamento…")}</p> : (
    <div className="mt-3 min-w-0 space-y-2">
      {uscite.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label={t("Cerca nelle uscite")} className="h-8 min-w-[14rem] flex-1 text-xs" placeholder={t("Protocollo interno") + " · " + t("Cerca descrizione, fornitore, commessa, mezzo…")} value={filtri.cerca} onChange={(e) => imposta("cerca", e.target.value)} />
            <select aria-label={t("Conto di costo")} className={campoSel + " max-w-[16rem]"} value={filtri.conto} onChange={(e) => imposta("conto", e.target.value)}>
              <option value="">{t("Tutti i conti")}</option>{opzioni.conti.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select aria-label={t("Commessa")} className={`${campoSel} max-w-[13rem]`} value={filtri.commessa} onChange={(e) => imposta("commessa", e.target.value)}>
              <option value="">{t("Tutte le commesse")}</option>
              <option value={SENZA_COMMESSA}>{t("Senza commessa")} ({opzioni.senzaCommessa})</option>
              {opzioni.commesse.map((id) => <option key={id} value={id}>{nomeCommessaCorto(id) || id}</option>)}
            </select>
            <Button type="button" size="sm" variant={filtri.soloDaClassificare ? "secondary" : "outline"} className="h-8 gap-1 px-2 text-xs" aria-pressed={filtri.soloDaClassificare} onClick={() => imposta("soloDaClassificare", !filtri.soloDaClassificare)}>
              {t("Da classificare")} · {t("Senza conto")} <span className="tabular-nums text-muted-foreground">{opzioni.daClassificare}</span>
            </Button>
            {puoModificare && nSuggeriti > 0 && <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" disabled={applicaInBlocco.isPending} title={t("Dà a ogni uscita il conto che hanno già le uscite simili.")} onClick={() => void applicaSuggerimenti()}>
              {t("Classifica come le simili")} <span className="tabular-nums text-muted-foreground">{nSuggeriti}</span>
            </Button>}
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs" aria-expanded={altriFiltri} onClick={() => setAltriFiltri((v) => !v)}>
              <SlidersHorizontal className="h-3.5 w-3.5" />{t("Altri filtri")}{filtriAltri > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{filtriAltri}</span>}
            </Button>
          </div>
          {altriFiltri && (
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t("Anno")} className={campoSel} value={filtri.anno} onChange={(e) => imposta("anno", e.target.value)}>
                <option value="">{t("Tutti gli anni")}</option>{opzioni.anni.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <select aria-label={t("Mese")} className={campoSel} value={filtri.mese} onChange={(e) => imposta("mese", e.target.value)}>
                <option value="">{t("Tutti i mesi")}</option>{MESI.map((m) => <option key={m} value={m}>{nomeMese(m)}</option>)}
              </select>
              <select aria-label={t("Origine")} className={campoSel} value={filtri.origine} onChange={(e) => imposta("origine", e.target.value as FiltriUscite["origine"])}>
                <option value="">{t("Ogni origine")}</option><option value="banca">{t("Da banca")}</option><option value="mano">{t("Inserite a mano")}</option>
              </select>
              <select aria-label={t("Pagamento")} className={campoSel} value={filtri.pagamento} onChange={(e) => imposta("pagamento", e.target.value as FiltriUscite["pagamento"])}>
                <option value="">{t("Pagate e da pagare")}</option><option value="pagate">{t("Pagata")}</option><option value="da_pagare">{t("Da pagare")}</option>
              </select>
              {(["fornitore","mezzo"] as const).map(k => <select key={k} className={campoSel + " max-w-[16rem]"} aria-label={t(k === "mezzo" ? "Filtra mezzo" : "Filtra fornitore")} value={filtri[k] ?? ""} onChange={e => imposta(k, e.target.value)}>
                <option value="">{t(k === "mezzo" ? "Tutti i mezzi" : "Tutti i fornitori")}</option>
                {[...new Set(uscite.map(u => k === "mezzo" ? u.mezzi?.nome : u.suppliers?.name))].sort().map(v => v && <option key={v}>{v}</option>)}
              </select>)}
              <select aria-label={t("Ordina per")} className={campoSel} value={filtri.ordine} onChange={(e) => imposta("ordine", e.target.value as OrdineUscite)}>
                <option value="protocollo">{t("Protocollo interno")}</option><option value="data_desc">{t("Più recenti")}</option><option value="data_asc">{t("Più vecchie")}</option>
                <option value="importo_desc">{t("Importo più alto")}</option><option value="importo_asc">{t("Importo più basso")}</option><option value="nome">{t("Nome")}</option>
              </select>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{t("Imponibile")}</span><span role="status">{t("{n} di {tot} uscite · {totale}", { n: visibili.length, tot: uscite.length, totale: formatCurrency(totaleUscite(visibili)) })}</span>
            <span>{t("IVA")} {formatCurrency(somme.iva)} · {t("Totale")} {formatCurrency(somme.totale)}</span>
            <span className="font-medium tabular-nums text-foreground">{t("Prima nota")} {sommaRiscontro("netto")} · {t("Pagato")} {sommaRiscontro("pagato")} · {t("Residuo")} {sommaRiscontro("residuo")}</span>
            {piano.data?.attiva === false && <span>{t("Contabilità generale")} · {t("Disattivata")}</span>}
            {(confronti.size > 0 || filtri.doppioni) && <button className="text-amber-800 underline" aria-pressed={!!filtri.doppioni} onClick={() => imposta("doppioni", !filtri.doppioni)}>{t("Possibili doppioni con fatture")} · {periodo} ({confronti.size})</button>}
            {controlli.isFetching ? <span aria-live="polite">{t("Caricamento…")}</span> : controlli.isError ?
              <span role="alert">{t("Controlli non disponibili")} <button className="underline" onClick={() => void controlli.refetch()}>{t("Riprova")}</button></span> :
              <button className="rounded border px-2 py-1 aria-pressed:bg-amber-100" aria-pressed={!!filtri.verifica} onClick={() => imposta("verifica", !filtri.verifica)}>{t("Da verificare")} ({daVerificare})</button>}
            <button type="button" className="text-primary" onClick={() => nascondi(ordine.filter(i => ![0,7,17,9,10,11,22,3].includes(i)))}>{t("Compatta")}</button>
            <details className="max-h-48 overflow-auto"><summary className="cursor-pointer text-primary">{t("Colonne")}</summary>
              <button type="button" onClick={() => nascondi([])} className="text-primary">{t("Seleziona tutto")}</button>
              {ordine.map((i, j) => <div key={i} className="flex items-center gap-2 p-1">
                <label><input disabled={i === 0} type="checkbox" checked={attive.includes(i)} onChange={() => nascondi(attive.includes(i) ? [...nascoste,i] : nascoste.filter(n => n !== i))} /> {t(titoli[i])}</label>
                {j > 0 && <button aria-label={t("Sposta a sinistra") + " " + t(titoli[i])} onClick={() => {
                  const copia = [...ordine]; copia.splice(j,1); copia.splice(j-1,0,i); cambiaOrdine(copia);
                }}>←</button>}
              </div>)}
            </details>
            {nFiltri > 0 && <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setFiltri(FILTRI_VUOTI)}>{t("Azzera i filtri")}</button>}
            {visibili.length > 0 && <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-foreground" onClick={() => scaricaCsv(`uscite-senza-fattura-${oggi}`, csvUscite(visibili, nomeCommessaCorto))}><Download className="h-3.5 w-3.5" />{t("Esporta CSV")}</button>}
          </div>
        </div>
      )}
      {puoModificare && ultime.length > 0 && <Button variant="outline" size="sm" disabled={applicaInBlocco.isPending || ripristina.isPending}
        onClick={() => ripristina.mutate()}>{t("Annulla ultima assegnazione")} ({ultime.length})</Button>}
      {puoModificare && selezioneVisibile.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border border-primary/40 bg-primary/5 p-2 text-xs shadow-sm backdrop-blur" role="region" aria-label={t("Azioni sulle uscite selezionate")}>
          <strong>{t("{n} selezionate", { n: selezioneVisibile.length })}</strong>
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
          <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={() => { setSelezionate(new Set()); setBloccoCommessa(""); }}>{t("Deseleziona")}</Button>
        </div>
      )}
      {filtri.soloDaClassificare && <p className="text-xs text-muted-foreground">{t("Uscite senza un conto di costo specifico. Apri una riga per assegnarlo.")}</p>}
      {visibili.length > 0 && <div ref={barra} className="overflow-x-auto" onScroll={e => { if (tabella.current) tabella.current.scrollLeft = e.currentTarget.scrollLeft; }}>
        <div style={minimo} className="h-px" />
      </div>}
      <div ref={tabella} onScroll={e => { if (barra.current) barra.current.scrollLeft = e.currentTarget.scrollLeft; }} className="max-h-[56vh] overflow-auto divide-y rounded-md border">
        {!uscite.length && <p className="p-3 text-sm text-muted-foreground">{t("Bollo, tasse, spese senza fattura: registrale qui, con i documenti. Non entrano nel registro IVA.")}</p>}
        {uscite.length > 0 && !visibili.length && <p className="p-3 text-sm text-muted-foreground">{t("Nessuna uscita con questi filtri.")}</p>}
        {puoModificare && visibili.length > 0 && (
          <label className="flex items-center gap-2 bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
            <Checkbox checked={tutteSelezionate} onCheckedChange={(v) => setSelezionate(v === true ? new Set(idVisibili) : new Set())} aria-label={t("Seleziona tutte le uscite filtrate")} />
            {t("Seleziona tutte ({n})", { n: visibili.length })}
          </label>
        )}
        {visibili.length > 0 && <div style={minimo} className="sticky top-0 z-10 flex items-center gap-2 bg-muted p-2 text-xs font-medium">
          {puoModificare && <span className="w-4" />}
          <div className={colonne} style={griglia}>
            {titoli.map((label, i) =>
              <span style={cella(i)} key={label} className={i === 0 ? "sm:sticky left-0 bg-muted" : [5,8,9,18,19].includes(i) ? "text-right" : ""}>{t(label)}</span>)}
          </div>
          {permessi.canViewCosts && <span className="w-20 shrink-0">{t("Pagamenti")}</span>}
          {puoModificare && <span className="w-16" />}
        </div>}
        {visibili.map((u) => (
          <div key={u.id} style={minimo} className="flex items-center gap-2 p-2 text-sm hover:bg-muted/40">
            {puoModificare && <Checkbox checked={selezionate.has(u.id)} onCheckedChange={() => attivaSelezione(u.id)} aria-label={t("Seleziona {name}", { name: u.name })} />}
            <button type="button" style={griglia} className={colonne + " text-left hover:bg-muted/50"} aria-haspopup="dialog" onClick={() => void apriUscita(u.id)}>
              <span style={cella(0)} className="sm:sticky left-0 z-[1] min-w-0 break-words bg-background py-1 font-medium">{u.name}
                {u.riscontro.verifica && <span className="block text-xs font-medium text-amber-800">{t("Da verificare")} · {t(u.riscontro.prima === "Registrata" ? u.riscontro.contabile : u.riscontro.prima)}</span>}
                {confronti.has(u.id) && <span className="block text-xs text-amber-800">{t("Verifica fattura")} {confronti.get(u.id)?.join(", ")} · {t("Stesso fornitore, data e importo")}</span>}
                <span className="block text-xs font-normal text-muted-foreground">{[leggiNoteUscita(u.notes).movimentoBancaId ? t("Da banca") : t("Inserita a mano"), attive.includes(16) ? null : u.mezzi?.nome, attive.includes(15) ? null : u.documento_riferimento].filter(Boolean).join(" · ")}</span>
              </span>
              <span style={cella(1)} className="break-words">{u.suppliers?.name || "—"}</span>
              <span style={cella(2)} className="break-words text-xs">{daClassificare(u.category) ? t("Conto da scegliere") : u.category}</span>
              <span style={cella(3)} className="break-words text-xs">{u.allocations?.length ? t("{n} commesse", { n: u.allocations.length }) : u.orders?.order_code || (u.order_id ? "—" : t("Spese generali"))}</span>
              <span style={cella(4)} className="text-xs">{formatDateShort(u.documento_data ?? u.due_date)}</span>
              <span style={cella(5)} className="text-right font-medium tabular-nums">{formatCurrency(u.amount)}</span>
              <span style={cella(6)} className={`text-xs ${u.is_paid && !u.riscontro.verifica ? "text-emerald-600" : "text-amber-700"}`}>{u.is_paid ? <>{t("Pagata")} {u.paid_date && formatDateShort(u.paid_date)}</> : t("Da pagare")}</span>
              <span style={cella(7)} className="font-mono">{u.riscontro.protocollo ?? (riscontri ? t("Da verificare") : "—")}</span>
              <span style={cella(8)} className="text-right tabular-nums">{formatCurrency(totaleConIva(u.amount,u.vat_rate).iva)}</span>
              <span style={cella(9)} className="text-right font-semibold tabular-nums">{formatCurrency(totaleConIva(u.amount,u.vat_rate).totale)}</span>
              <span style={cella(10)} className={u.riscontro.verifica ? "text-amber-800" : ""}>{t(u.riscontro.prima)}
                {u.riscontro.netto != null && <span className="block tabular-nums">{formatCurrency(u.riscontro.netto)}</span>}</span>
              <span style={cella(11)} title={t("Contabilità generale")}><span className={u.riscontro.stato === "Contabilizzata" ? "rounded-full bg-primary px-2 py-1 text-primary-foreground" : "text-muted-foreground"}>{t(u.riscontro.stato)}</span><span className="block truncate text-muted-foreground">{u.riscontro.scritture}</span></span>
              <span style={cella(12)}>{u.is_paid ? "—" : formatDateShort(u.due_date)}</span>
              <span style={cella(13)}>{u.paid_date ? formatDateShort(u.paid_date) : "—"}</span>
              <span style={cella(14)}>{u.mese_competenza || "—"}</span>
              <span style={cella(15)} className="break-words">{u.documento_riferimento || "—"}</span>
              <span style={cella(16)} className="break-words">{u.mezzi?.nome || "—"}</span>
              <span style={cella(17)} className="break-words font-mono">{u.riscontro.cantiere || "—"}</span>
              <span style={cella(18)} className="text-right tabular-nums">{u.riscontro.pagato == null ? "—" : formatCurrency(u.riscontro.pagato)}</span>
              <span style={cella(19)} className="text-right tabular-nums">{u.riscontro.residuo == null ? "—" : formatCurrency(u.riscontro.residuo)}</span>
              <span style={cella(20)} className="break-words capitalize">{u.payment_method?.replaceAll("_"," ") || "—"}</span>
              <span style={cella(21)}>{u.riscontro.letta == null ? "—" : u.riscontro.letta ? t("Letta") : t("Non letta")}</span>
              <span style={cella(22)} className={u.riscontro.verifica ? "w-fit rounded-full bg-amber-100 px-2 py-1 text-amber-900" : ["Approvata","Verificata"].includes(u.riscontro.esito) ? "w-fit rounded-full bg-emerald-100 px-2 py-1 text-emerald-900" : ""}>{t(u.riscontro.esito)}</span>
              <span style={cella(23)} className="flex items-center gap-1"><Paperclip className="size-3" />{u.riscontro.allegati ?? "—"}</span>
            </button>
            {permessi.canViewCosts && <button className="sticky right-0 w-20 shrink-0 rounded border bg-background py-1 text-xs text-primary"
              type="button" onClick={() => setPagamento(u.id)}>{t("Movimenti")}</button>}
            {puoModificare && <button className="w-16 shrink-0 text-xs text-primary" type="button" aria-label={t("Modifica uscita")} aria-description={u.name}
              onClick={() => apriModifica(uscite.find(r => r.id === u.id) ?? u)}>{t("Modifica")}</button>}
          </div>
        ))}
      </div>
    </div>
  );

  const dialoghi = (
    <>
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
            <strong>{t("Protocollo interno")} {controllo.protocollo || "—"}</strong> · {t("Prot. cantiere")} {controllo.cantiere || "—"} · {t("Prima nota")} {t(controllo.prima)} {controllo.netto != null && formatCurrency(controllo.netto)} · {t("Contabilità generale")} {t(controllo.contabile)} {controllo.scritture}
            <p className="mt-1">{t("Mese di competenza")} · {(costo.mese_competenza || costo.documento_data || costo.due_date)?.slice(0,7) || "—"} · {t("Imponibile")} {formatCurrency(costo.amount)} · {t(controllo.esito)}</p>
            {permessi.canViewCosts && permessi.canViewMargins && <MarginiUscita companyId={companyId} costo={costo} />}
            {riscontri?.get(costo.id) && <RevisioneUscita companyId={companyId} versione={costo.updated_at} r={riscontri.get(costo.id)!}
              coerente={!controllo.verifica && controllo.esito !== "Non disponibile"} aggiorna={aggiornaCosti} />}
            {controllo.verifica && <p className="text-amber-800">{t("Verifica movimenti, acconti e storni prima di registrare altri pagamenti.")}</p>}
          </div>}
          <DettaglioUscitaSenzaFattura key={costo.id} piano={contiPiano} statoPiano={statoPiano} costo={costo} companyId={companyId} puoModificare={puoModificare} conti={conti} opzioniCommesse={opzioniCommesse} nomiCommesse={nomiCommesse}
            mezzi={(scelte?.mezzi ?? []).map((x) => ({ value: x.id, label: x.targa ? `${x.nome} · ${x.targa}` : x.nome }))}
            onModifica={() => apriModifica(costo)} onElimina={() => setDaEliminare(costo)} onChiudi={() => setDettaglio(null)} aggiorna={aggiornaCosti}
            simili={usciteSimili(uscite, costo)} suggerimento={suggerisciConto(classificate, costo)} onApplicaASimili={(ids, conto) => applicaInBlocco.mutate({ patch: { category: conto }, ids })} />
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
            <div className="space-y-1"><Label htmlFor="us-imp">{t("Importo €")}</Label><Input id="us-imp" inputMode="decimal" value={form.imponibile} onChange={(e) => set("imponibile", e.target.value)} /></div>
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
                  scegli={scegli} /> : nuovoConto !== null ? (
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
                  value={form.categoria ?? ""} onValueChange={v => v === VOCE_NUOVO_CONTO ? setNuovoConto("") : set("categoria", v)}
                  options={[...conti.map(c => ({ value: c, label: c })), { value: VOCE_NUOVO_CONTO, label: t("+ Nuovo conto di costo…") }]}
                  emptyMessage={t("Nessun conto trovato.")} />
              )}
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
            <Button disabled={!!errore || salva.isPending || contiPiano === undefined} onClick={() => salva.mutate()}>{inModifica ? t("Salva modifiche") : t("Salva")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
          <DialogContent className="max-h-[94vh] min-w-0 grid-cols-[minmax(0,1fr)] overflow-auto w-[97vw] sm:max-w-[min(97vw,118rem)]">
            <DialogHeader>
              <DialogTitle>{t("Uscite senza fattura · {n}", { n: uscite.length })}{uscite.length > 0 ? ` · ${formatCurrency(totale)}` : ""}</DialogTitle>
              <DialogDescription>{t("Bollo, tasse, spese senza fattura, con i loro documenti. Non entrano nel registro IVA.")}</DialogDescription>
            </DialogHeader>
            {puoModificare && (
              <div><Button size="sm" variant="outline" onClick={() => setDialogo(true)}><Plus className="mr-1.5 h-3.5 w-3.5" />{t("Nuova uscita")}</Button></div>
            )}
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
