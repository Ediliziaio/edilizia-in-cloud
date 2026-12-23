// /azienda/fabbisogno-materiali — l'ufficio acquisti: cosa manca da ordinare in
// tutte le commesse, e entro quando. Le fasi validate dal tecnico e, dal 17/11/2026, quelle
// che la validazione non la usano (si comprano subito anche nella commessa). Ci porta anche il promemoria del mattino (materiali_promemoria_acquisti).
// Da qui si cambia la data in cui il materiale serve (materiali_data_fabbisogno_imposta)
// e si creano le bozze d'ordine su più commesse insieme (ordinaDalFabbisogno).
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CalendarClock, CalendarOff, Search, Settings2, Warehouse, ListFilter, Check, Lightbulb, Loader2, PackageSearch, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFabbisognoMateriali, useImpostaDataFabbisogno, useOrdinaDalFabbisogno } from "@/hooks/useFabbisognoMateriali";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { ScortaCondivisa } from "@/components/acquisti/ScortaCondivisa";
import { usePermissions } from "@/hooks/usePermissions";
import { ODA_STATI_EMESSI } from "@/lib/odaStatus";
import { prezzoNetto } from "@/lib/procurement/spendAnalysis";
import { ETICHETTA_LIVELLO, proponiFornitori, type AnagraficaFornitore, type FornitoreProposto, type ProvaAcquisto, type ProvaListino } from "@/lib/acquisti/fornitoriSuggeriti";
import { gruppiDaOrdinare, ordinabile } from "@/lib/acquisti/ordinaDalFabbisogno";
import { materialeConcluso, motivoVerifica, manodoperaDaVerificare, apertaFabbisogno, avanzamentoFasi, differenze, nomeBreve, ETICHETTA_URGENZA, linkMateriali, raggruppaPerFase, raggruppaPerUrgenza, selezionabile, testoLimite, urgenza, type RigaFabbisogno, type Urgenza } from "@/lib/acquisti/fabbisogno";
import { ETICHETTA_STATO_MATERIALE, type StatoMateriale } from "@/lib/distinta/statoMateriale";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { VerificaDatiMaterialeDialog } from "@/components/orders/materiali/VerificaDatiMateriale";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { messaggioErrore } from "@/lib/messaggioErrore";

const COLORE: Record<Urgenza, string> = {
  ritardo: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200",
  settimana: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  mese: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
  dopo: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
  senza_data: "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300",
  da_verificare: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
};

const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
const data = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString(intlCampo(), { day: "2-digit", month: "short" }) : "—");

/**
 * Con `orderId` è il fabbisogno di una commessa sola, nella finestra «Fabbisogno» dei materiali della
 * commessa (17/11/2026): stesse righe e stesse azioni, senza titolo di pagina né filtro commesse.
 */
export default function FabbisognoMateriali({ orderId, inFinestra = false }: { orderId?: string; inFinestra?: boolean } = {}) {
  const t = useT();
  const { data: tutteLeRighe = [], isLoading, isError, refetch } = useFabbisognoMateriali(orderId);
  // Nella commessa arrivano anche le righe già coperte (per l'avanzamento delle fasi): qui le aperte.
  const righe = useMemo(() => tutteLeRighe.filter(apertaFabbisogno), [tutteLeRighe]);
  const [commessa, setCommessa] = useState("tutte");
  const [fornitore, setFornitore] = useState("tutti");
  // La data di oggi nel fuso dell'utente (en-CA = AAAA-MM-GG), non in UTC.
  const oggi = new Date().toLocaleDateString("en-CA");

  const commesse = useMemo(() => [...new Map(righe.map((r) => [r.order_id, r.commessa ?? "—"])).entries()], [righe]);
  const fornitori = useMemo(() => [...new Map(righe.map((r) => [r.supplier_id ?? "_nessuno", r.fornitore ?? "Senza fornitore"])).entries()], [righe]);
  const [ricerca, setRicerca] = useState("");
  const [vista, setVista] = useState<"tutte" | "ritardo" | "senza_data" | "da_verificare" | "acquisti">("tutte");
  const parole = ricerca.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const base = righe.filter((r) =>
    (commessa === "tutte" || r.order_id === commessa)
    && (fornitore === "tutti" || (r.supplier_id ?? "_nessuno") === fornitore)
    && parole.every(q => [r.name, r.commessa, r.fase, r.fornitore].some(v => v?.toLocaleLowerCase().includes(q))));
  const totali = raggruppaPerUrgenza(base, oggi);
  const [ambito, setAmbito] = useState<"aperte" | "concluse" | null>(null);
  const [motivo, setMotivo] = useState<ReturnType<typeof motivoVerifica> | null>(null);
  const verifiche = totali.find(g => g.urgenza === "da_verificare")?.righe ?? [];
  const concluse = verifiche.filter(materialeConcluso).length;
  const perStato = verifiche.filter(r => !ambito || materialeConcluso(r) === (ambito === "concluse"));
  const controlli = perStato.filter(r => !motivo || motivoVerifica(r) === motivo);
  const cause = {
    unita: t("Unità diverse"), eccedenza: t("Eccedenza"), manodopera: t("Manodopera"),
    tecnica: t("Dati tecnici"), ordine: t("Residuo ordine"), bozza: t("In bozza"), altro: t("Altro"),
  };
  const gruppi = totali.filter(g => vista === "tutte" || (vista === "acquisti"
    ? g.urgenza !== "da_verificare" : g.urgenza === vista))
    .map(g => g.urgenza === "da_verificare" ? { ...g, righe: controlli } : g)
    .filter(g => g.righe.length);
  const filtrate = vista === "tutte" ? base : gruppi.flatMap(g => g.righe);
  const conta = (u: Urgenza) => totali.find((g) => g.urgenza === u)?.righe.length ?? 0;

  const { canManagePurchasing, canEditOrders, canViewCosts, canViewWarehouse } = usePermissions();
  const puoOrdinare = canManagePurchasing;
  const puoDatare = canManagePurchasing || canEditOrders;
  // Si spunta anche senza fornitore (17/11/2026): prima si assegna il fornitore, poi si ordina.
  const puoScegliere = canManagePurchasing || canEditOrders;
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const telefono = useIsMobile(640);
  const [limiti, setLimiti] = useState<Record<string, number>>({});
  const limiteGruppo = telefono ? 12 : 25;
  const filtriAttivi = !!ricerca || commessa !== "tutte" || fornitore !== "tutti" || vista !== "tutte";
  function cambiaFiltro() {
    setMotivo(null);
    setAmbito(null);
    setScelti(new Set());
    setLimiti({});
  }
  const azzera = () => {
    setRicerca(""); setVista("tutte"); setCommessa("tutte"); setFornitore("tutti"); cambiaFiltro();
  };
  const indicatori = [
    { id: "acquisti", nome: "Da ordinare", n: base.length - conta("da_verificare"), icona: ShoppingCart, tinta: "text-blue-700 bg-blue-50" },
    { id: "ritardo", nome: "In ritardo", n: conta("ritardo"), icona: CalendarClock, tinta: "text-red-700 bg-red-50" },
    { id: "senza_data", nome: "Senza data", n: conta("senza_data"), icona: CalendarOff, tinta: "text-slate-600 bg-slate-100" },
    { id: "da_verificare", nome: "Da verificare", n: conta("da_verificare"), icona: AlertTriangle, tinta: "text-amber-700 bg-amber-50" },
  ] as const;
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  const fornitoriAzienda = useQuery({
    queryKey: ["fornitori-azienda-elenco", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id && puoScegliere,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("suppliers").select("id, name, tipo, lead_time_days, min_order_amount, is_active").eq("company_id", effectiveCompany!.id).order("name").limit(2000);
      if (error) throw error;
      return (data ?? []) as AnagraficaFornitore[];
    },
  });
  // Per proporre il fornitore ai materiali che non l'hanno: cosa l'azienda ha già comprato e da chi, e i listini attivi.
  const storicoFornitori = useQuery({
    queryKey: ["fornitori-prove-materiali", effectiveCompany?.id, canViewCosts],
    enabled: !!effectiveCompany?.id && !!orderId && puoScegliere,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [acq, lis, oda] = await Promise.all([
        db.from("order_items").select("name, product_code, unita_misura, purchase_price, article_template_id, created_at, supplier_id, orders!inner(company_id)")
          .eq("orders.company_id", effectiveCompany!.id).not("supplier_id", "is", null).order("created_at", { ascending: false }).limit(1500),
        // I prezzi di listino si chiedono solo per chi vede i costi: a chi non li vede non devono nemmeno arrivare al browser.
        db.from("listino_fornitore_voci").select(`codice, descrizione, unita, ${canViewCosts ? "prezzo, sconto_pct, " : ""}listini_fornitore!inner(supplier_id, attivo, valido_dal, valido_al)`)
          .eq("company_id", effectiveCompany!.id).eq("listini_fornitore.attivo", true).limit(3000),
        // Gli ordini emessi: la prova più forte, col prezzo pagato davvero.
        db.from("purchase_order_items").select("description, sku, unit_of_measure, quantity, unit_price, discount_percent, line_total, price_pending, article_template_id, created_at, purchase_orders!inner(supplier_id, status, sent_at)")
          .eq("company_id", effectiveCompany!.id).in("purchase_orders.status", ODA_STATI_EMESSI).order("created_at", { ascending: false }).limit(1500),
      ]);
      // Una lettura fallita non deve passare per «nessun fornitore da proporre».
      for (const r of [acq, lis, oda]) if (r.error) throw r.error;
      // I prezzi si mostrano solo a chi vede i costi: agli altri resta chi vende l'articolo, non a quanto.
      const prezzo = (n: number | null | undefined) => (canViewCosts ? n ?? null : null);
      const acquisti: ProvaAcquisto[] = ((acq.data ?? []) as { name: string; product_code: string | null; unita_misura: string | null; purchase_price: number | null; article_template_id: string | null; created_at: string | null; supplier_id: string }[])
        .map((r) => ({ origine: "commessa" as const, supplier_id: r.supplier_id, descrizione: r.name, codice: r.product_code, unita: r.unita_misura, prezzo: prezzo(r.purchase_price), data: r.created_at, article_template_id: r.article_template_id }));
      const listini: ProvaListino[] = ((lis.data ?? []) as { codice: string | null; descrizione: string; unita: string | null; prezzo: number | null; sconto_pct: number | null; listini_fornitore: { supplier_id: string; attivo: boolean; valido_dal: string | null; valido_al: string | null } }[])
        .map((v) => ({ supplier_id: v.listini_fornitore.supplier_id, descrizione: v.descrizione, codice: v.codice, unita: v.unita, prezzo: prezzo(v.prezzo), sconto_pct: v.sconto_pct,
          valido_dal: v.listini_fornitore.valido_dal, valido_al: v.listini_fornitore.valido_al, attivo: v.listini_fornitore.attivo }));
      for (const r of (oda.data ?? []) as { description: string; sku: string | null; unit_of_measure: string | null; quantity: number | null; unit_price: number | null; discount_percent: number | null; line_total?: number | null; price_pending?: boolean; article_template_id: string | null; created_at: string; purchase_orders: { supplier_id: string; sent_at: string | null } }[]) {
        const netto = r.price_pending || (r.line_total == null && r.unit_price == null) ? null : prezzoNetto(r);
        acquisti.push({ origine: "ordine", supplier_id: r.purchase_orders.supplier_id, descrizione: r.description, codice: r.sku, unita: r.unit_of_measure,
          prezzo: prezzo(netto), data: r.purchase_orders.sent_at ?? r.created_at, article_template_id: r.article_template_id });
      }
      return { acquisti, listini };
    },
  });
  // Per ogni materiale senza fornitore: da chi comprarlo, con la prova (listino, acquisto) e che cosa manca.
  const suggeriti = (() => {
    const esito = new Map<string, FornitoreProposto[]>();
    if (!puoScegliere || !storicoFornitori.data) return esito;
    const dati = { ...storicoFornitori.data, fornitori: fornitoriAzienda.data ?? [] };
    for (const r of filtrate) {
      if (r.supplier_id) continue;
      const proposti = proponiFornitori({ nome: r.name, unita: r.unita_misura }, dati, { oggi, quanti: 3 });
      if (proposti.length) esito.set(r.order_item_id, proposti);
    }
    return esito;
  })();
  const assegna = useMutation({
    mutationFn: async ({ ids, supplierId }: { ids: string[]; supplierId: string }) => {
      // Come nei materiali della commessa: chi modifica le commesse scrive la riga, l'ufficio acquisti
      // passa dalla sua funzione (vale per i materiali validati).
      const { error } = canEditOrders
        ? await supabase.from("order_items").update({ supplier_id: supplierId }).in("id", ids)
        : await (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => Promise<{ error: { message: string } | null }> })
          .rpc("acquisti_assegna_fornitore", { p_items: ids, p_fornitore: supplierId });
      if (error) throw error;
    },
    onSuccess: (_d, { ids, supplierId }) => {
      const nome = fornitoriAzienda.data?.find((f) => f.id === supplierId)?.name ?? t("fornitore");
      toast.success(ids.length === 1 ? t("{nome}: assegnato a {n} materiale", { nome, n: 1 }) : t("{nome}: assegnato a {n} materiali", { nome, n: ids.length }), { description: t("Le righe con dati confermati possono entrare nella bozza d'ordine.") });
      void qc.invalidateQueries({ queryKey: ["fabbisogno-materiali"] });
      void qc.invalidateQueries({ queryKey: ["materiali-per-fase"] });
      void qc.invalidateQueries({ queryKey: ["piano-acquisti-computo"] });
    },
    onError: (e) => toast.error(t("Fornitore non assegnato"), { description: messaggioErrore(e) }),
  });
  const [conferma, setConferma] = useState(false);
  const ordina = useOrdinaDalFabbisogno();
  // Si contano solo le righe scelte che si vedono ancora e si possono ordinare.
  const nellElenco = orderId ? filtrate : gruppi.flatMap(g => g.righe.slice(0, limiti[g.urgenza] ?? limiteGruppo));
  const righeScelte = nellElenco.filter((r) => scelti.has(r.order_item_id) && ordinabile(r));
  const tutteScelte = nellElenco.filter((r) => scelti.has(r.order_item_id) && selezionabile(r));
  const senzaFornitoreScelte = tutteScelte.filter((r) => !r.supplier_id).length;
  const bozze = gruppiDaOrdinare(righeScelte);
  const cambia = (id: string, si: boolean) => setScelti((prima) => {
    const dopo = new Set(prima);
    if (si) dopo.add(id); else dopo.delete(id);
    return dopo;
  });
  const sceltaGruppo = (rr: RigaFabbisogno[], si: boolean) => setScelti((prima) => {
    const dopo = new Set(prima);
    for (const r of rr) if (selezionabile(r)) { if (si) dopo.add(r.order_item_id); else dopo.delete(r.order_item_id); }
    return dopo;
  });

  const creaBozze = async () => {
    setConferma(false);
    try {
      const esiti = await ordina.mutateAsync(righeScelte);
      const fatte = esiti.filter((e) => e.ok);
      const ferme = esiti.filter((e): e is Extract<typeof e, { ok: false }> => !e.ok);
      if (fatte.length) toast.success(fatte.length === 1 ? t("Creata 1 bozza d'ordine") : t("Create {n} bozze d'ordine", { n: fatte.length }), {
        description: t("Le trovi negli ordini fornitore: controllale e inviale."),
      });
      for (const e of ferme) toast.error(t("{commessa} · {fornitore}: bozza non creata", { commessa: e.commessa ?? t("Commessa"), fornitore: e.fornitore ?? t("fornitore") }), { description: e.errore, duration: 12_000 });
      setScelti(new Set());
    } catch (e) {
      toast.error(t("Bozze non create"), { description: messaggioErrore(e) });
    }
  };

  const barraScelta = puoScegliere && tutteScelte.length > 0 ? (
    <div className={cn("flex flex-wrap items-center gap-2", !orderId && "ml-auto")}>
            <span className="text-sm text-muted-foreground">{tutteScelte.length === 1 ? t("1 selezionato") : t("{n} selezionati", { n: tutteScelte.length })}{senzaFornitoreScelte ? " · " + t("{senzaFornitoreScelte} senza fornitore", { senzaFornitoreScelte: String(senzaFornitoreScelte ?? "") }) : ""}</span>
            {canViewWarehouse && effectiveCompany?.id && <ScortaCondivisa key={effectiveCompany.id} azienda={effectiveCompany.id} righe={tutteScelte} />}
            {tutteScelte.some(r => r.verifica_acquisto?.stato === "da_verificare") && <span className="text-xs text-amber-800">{t("{n} da completare · escluse dall'ordine", { n: tutteScelte.filter(r => r.verifica_acquisto?.stato === "da_verificare").length })}</span>}
            <Button size="sm" variant="ghost" onClick={() => setScelti(new Set())}>{t("Togli")}</Button>
            <Select value="" onValueChange={(id) => assegna.mutate({ ids: tutteScelte.map((r) => r.order_item_id), supplierId: id })} disabled={assegna.isPending}>
              <SelectTrigger className="h-9 w-52" aria-label={t("Assegna il fornitore ai materiali selezionati")}>
                <SelectValue placeholder={assegna.isPending ? t("Assegno…") : t("Assegna fornitore…")} />
              </SelectTrigger>
              <SelectContent>
                {(fornitoriAzienda.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {puoOrdinare && (
              <Button size="sm" onClick={() => setConferma(true)} disabled={ordina.isPending || righeScelte.length === 0}
                title={righeScelte.length === 0 ? t("Completa i dati tecnici e assegna il fornitore alle righe da ordinare") : undefined}>
                {ordina.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <ShoppingCart className="mr-1 h-4 w-4" aria-hidden />}
                {righeScelte.length === 0 ? t("Crea la bozza d'ordine") : bozze.length === 1 ? t("Crea la bozza d'ordine") : t("Crea {n} bozze d'ordine", { n: bozze.length })}
              </Button>
            )}
          </div>
  ) : null;

  return (
    <div className={cn("min-w-0 space-y-4", !inFinestra && "mx-auto max-w-[1600px]")}>
      {!inFinestra && <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("Fabbisogno materiali")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("Controlla cosa manca in cantiere e prepara le bozze per i fornitori.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canViewWarehouse && <Button asChild size="sm" variant="outline"><Link to="/azienda/magazzino"><Warehouse className="mr-2 size-4" />{t("Magazzino")}</Link></Button>}
          {canViewWarehouse && <Button asChild size="sm" variant="outline"><Link to="/azienda/magazzino?scorta=minima"><ShoppingCart className="mr-2 size-4" />{t("Sotto scorta")}</Link></Button>}
          <Button asChild variant="outline" size="sm"><Link to="/azienda/impostazioni/acquisti-materiali"><Settings2 className="mr-2 size-4" />{t("Consegne e promemoria")}</Link></Button>
        </div>
      </header>}

      {!orderId && <div className="space-y-3">
        <div role="group" aria-label={t("Filtra per priorità")} className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
          {indicatori.map(({ id, nome, n, icona: Icon, tinta }) => (
            <button type="button" key={id} aria-label={t(nome) + " " + (isLoading || isError ? "—" : n)} aria-pressed={vista === id} disabled={isLoading || isError}
              onClick={() => { setVista(vista === id ? "tutte" : id); cambiaFiltro(); }}
              className={cn("flex items-center gap-2 rounded-xl border bg-card p-3 text-left shadow-sm transition hover:border-blue-400 focus-visible:ring-2 sm:gap-3 sm:p-4", vista === id && "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600 dark:bg-blue-950")}>
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", n > 0 ? tinta : "bg-muted text-muted-foreground")}><Icon className="size-5" aria-hidden /></span>
              <span className="min-w-0"><span className="block text-xs font-medium text-muted-foreground sm:text-sm">{t(nome)}</span>
                <strong className="block text-xl tabular-nums tracking-tight sm:text-2xl">{isLoading || isError ? "—" : n}</strong></span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 shadow-sm">
          <div className="relative min-w-0 flex-[1_1_240px]">
            <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input type="search" className="h-10 pl-9" placeholder={t("Cerca materiale, commessa o fase…")} aria-label={t("Cerca nel fabbisogno")}
              value={ricerca} onChange={e => { setRicerca(e.target.value); cambiaFiltro(); }} />
          </div>
        {<Select value={commessa} onValueChange={v => { setCommessa(v); cambiaFiltro(); }}>
          <SelectTrigger className="h-10 w-48 max-sm:w-full" aria-label={t("Commessa")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">{t("Tutte le commesse")}</SelectItem>
            {commesse.map(([id, codice]) => <SelectItem key={id} value={id}>{codice}</SelectItem>)}
          </SelectContent>
        </Select>}
        <Select value={fornitore} onValueChange={v => { setFornitore(v); cambiaFiltro(); }}>
          <SelectTrigger className="h-10 w-48 max-sm:w-full" aria-label={t("Fornitore")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">{t("Tutti i fornitori")}</SelectItem>
            {fornitori.map(([id, nome]) => <SelectItem key={id} value={id}>{id === "_nessuno" ? t("Senza fornitore") : nome}</SelectItem>)}
          </SelectContent>
        </Select>
          {filtriAttivi && <Button variant="ghost" size="sm" onClick={azzera}>{t("Azzera filtri")}</Button>}
        </div>
        {vista === "da_verificare" && verifiche.length > 0 && (
          <section aria-label={t("Da verificare")} className="space-y-2 rounded-xl border bg-card p-3">
            <div className="flex flex-wrap gap-2">
              {(["aperte", "concluse"] as const).map(stato => (
                <Button key={stato} size="sm" aria-pressed={ambito === stato}
                  aria-label={stato === "aperte" ? t("In corso") + " " + (verifiche.length - concluse) : t("Consegnati o installati") + " " + concluse} variant={ambito === stato ? "scelta" : "outline"}
                  onClick={() => { cambiaFiltro(); setAmbito(ambito === stato ? null : stato); }}>
                  {stato === "aperte" ? t("In corso") : t("Consegnati o installati")}
                  <span className="ml-2 tabular-nums">{stato === "aperte" ? verifiche.length - concluse : concluse}</span>
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(cause) as Array<keyof typeof cause>).map(k => {
                const n = perStato.filter(r => motivoVerifica(r) === k).length;
                return n > 0 && <button key={k} type="button" aria-pressed={motivo === k}
                  className="rounded-full border px-3 py-1.5 text-xs font-medium hover:bg-muted aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-orange-50 dark:aria-pressed:bg-orange-500/15 aria-pressed:text-orange-700 dark:aria-pressed:text-orange-300"
                  onClick={() => { setMotivo(motivo === k ? null : k); setScelti(new Set()); setLimiti({}); }}>
                  {cause[k]} <strong className="ml-1 tabular-nums">{n}</strong>
                </button>;
              })}
            </div>
          </section>
        )}
        {!isLoading && !isError && <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2"><ListFilter className="size-4" />{filtrate.length === 1 ? t("1 riga") : t("{n} righe", { n: filtrate.length })} · {vista === "tutte" ? t("Tutte le priorità") : t(indicatori.find(i => i.id === vista)!.nome)}</span>
          {puoScegliere && !tutteScelte.length && filtrate.some(selezionabile) && <span>{t("Seleziona le righe per assegnare un fornitore o creare una bozza.")}</span>}
        </div>}
        {barraScelta && <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 dark:bg-blue-950">{barraScelta}</div>}
      </div>}
      {effectiveCompany?.id && (orderId ? <EccezioniOperative key={effectiveCompany.id + orderId}
        companyId={effectiveCompany.id} tipo="cantiere" commessaId={orderId} /> :
        <details className="text-sm"><RigaApribile className="justify-start font-medium text-muted-foreground">{t("Attività sui materiali a rischio")}</RigaApribile>
          <EccezioniOperative key={effectiveCompany.id} companyId={effectiveCompany.id} tipo="cantiere" />
        </details>)}

      <AlertDialog open={conferma} onOpenChange={setConferma}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{bozze.length === 1 ? t("Una bozza d'ordine") : t("{n} bozze d'ordine", { n: bozze.length })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Un ordine per ogni commessa e fornitore, con quanto manca adesso (ricalcolato al momento). Restano bozze: niente parte al fornitore finché non le invii.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
            {bozze.map((b) => (
              <li key={`${b.orderId}:${b.supplierId}`} className="flex justify-between gap-3">
                <span className="truncate">{b.commessa ?? "—"} · {b.fornitore ?? "—"}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{b.ids.length === 1 ? t("{n} materiale", { n: 1 }) : t("{n} materiali", { n: b.ids.length })}</span>
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={creaBozze}>{t("Crea")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("Calcolo il fabbisogno…")}</p>
      ) : isError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center gap-2">
            {t("Non riesco a leggere il fabbisogno.")} <Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>
          </AlertDescription>
        </Alert>
      ) : gruppi.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <PackageSearch className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="mt-2 text-sm font-medium">{filtriAttivi ? t("Nessuna riga corrisponde ai filtri") : t("Niente da ordinare")}</p>
          <p className="text-xs text-muted-foreground">
            {filtriAttivi ? <Button variant="link" onClick={azzera}>{t("Mostra tutti i materiali")}</Button> : t("Qui compaiono i materiali delle commesse non ancora coperti da un ordine (con la validazione del tecnico, solo delle fasi validate).")}
          </p>
        </div>
      ) : orderId ? (
        <>
        {puoScegliere && storicoFornitori.isError && (
          <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {t("Non riesco a leggere listini e ordini: i fornitori proposti non sono disponibili.")}{" "}
            <button type="button" className="font-medium underline underline-offset-2" onClick={() => storicoFornitori.refetch()}>{t("Riprova")}</button>
          </p>
        )}
        <VistaPerFasi righe={filtrate} tutte={tutteLeRighe} oggi={oggi} scelti={scelti} cambia={cambia} sceltaGruppo={sceltaGruppo}
          puoScegliere={puoScegliere} puoDatare={puoDatare} barra={barraScelta}
          suggeriti={suggeriti}
          assegnaSuggerito={(ids, supplierId) => assegna.mutate({ ids, supplierId })} assegnando={assegna.isPending} />
        </>
      ) : (
        <>
          {(orderId ? raggruppaPerFase(filtrate, oggi).map((g) => ({ chiave: `fase-${g.fase}`, titolo: g.fase, righe: g.righe, ritardo: g.ritardo, settimana: g.settimana, colore: "" }))
            : gruppi.map((g) => ({ chiave: g.urgenza, titolo: t(ETICHETTA_URGENZA[g.urgenza]), righe: g.righe, ritardo: 0, settimana: 0, colore: COLORE[g.urgenza] })))
            .map((g) => {
            const visibili = g.righe.slice(0, limiti[g.chiave] ?? limiteGruppo);
            const restanti = g.righe.length - visibili.length;
            const sceglibili = visibili.filter(selezionabile);
            const tutti = sceglibili.length > 0 && sceglibili.every((r) => scelti.has(r.order_item_id));
            return (
              <section key={g.chiave} aria-labelledby={`fabbisogno-${g.chiave}`} className="overflow-hidden rounded-xl border bg-card shadow-sm">
                <h2 id={`fabbisogno-${g.chiave}`} className={cn("flex flex-wrap items-center gap-2 rounded-t-lg border-b px-3 py-2 text-sm font-semibold", g.colore || "bg-muted/40")}>
                  {puoScegliere && sceglibili.length > 0 && (
                    <Checkbox checked={tutti} onCheckedChange={(v) => sceltaGruppo(visibili, v === true)}
                      aria-label={t("Seleziona i materiali visibili da ordinare · {titolo}", { titolo: String(g.titolo ?? "") })} />
                  )}
                  {g.titolo} <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs tabular-nums">{g.righe.length}</span>
                  {g.ritardo > 0 && <span className="rounded-full bg-red-100 px-2 text-xs font-medium text-red-800 dark:bg-red-950 dark:text-red-200">{t("{ritardo} in ritardo", { ritardo: String(g.ritardo ?? "") })}</span>}
                  {g.settimana > 0 && <span className="rounded-full bg-amber-100 px-2 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t("{settimana} entro 7 giorni", { settimana: String(g.settimana ?? "") })}</span>}
                </h2>
                <div aria-hidden className="hidden grid-cols-[1rem_minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)_10rem] gap-3 border-b bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid">
                  <span /><span>{t("Materiale e commessa")}</span><span>{t("Quantità residua")}</span>
                  <span>{g.chiave === "da_verificare" ? t("Controllo") : t("Ordina entro")}</span><span className="text-right">{t("Stato e azioni")}</span>
                </div>
                <ul className="divide-y">
                  {visibili.map((r) => (
                    <Riga key={r.order_item_id} r={r} oggi={oggi} puoDatare={puoDatare} inCommessa={!!orderId}
                      scelta={puoScegliere && selezionabile(r) ? { si: scelti.has(r.order_item_id), cambia: (v) => cambia(r.order_item_id, v) } : null} />
                  ))}
                </ul>
                {restanti > 0 && (
                  <button type="button" onClick={() => setLimiti(a => ({ ...a, [g.chiave]: visibili.length + limiteGruppo }))}
                    className="w-full border-t px-3 py-2.5 text-sm font-medium text-primary">{t("Mostra altre righe ({n} rimaste)", { n: restanti })}</button>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

const COLORE_DATA: Record<Urgenza, string> = {
  ritardo: "text-red-700 dark:text-red-300", settimana: "text-amber-700 dark:text-amber-300", mese: "text-foreground",
  dopo: "text-muted-foreground", senza_data: "text-muted-foreground", da_verificare: "text-violet-700 dark:text-violet-300",
};
const piuGiorni = (iso: string, g: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + g); return d.toLocaleDateString("en-CA"); };

/**
 * Il fabbisogno di una commessa, una fase alla volta (17/11/2026): a sinistra le fasi con quello che
 * urge, a destra i materiali della fase divisi per fornitore («senza fornitore» per primo), un solo
 * avviso per i ritardi, righe asciutte (i dettagli si aprono dalla data) e la barra delle azioni in fondo.
 */
function VistaPerFasi({ righe, tutte, oggi, scelti, cambia, sceltaGruppo, puoScegliere, puoDatare, barra, suggeriti, assegnaSuggerito, assegnando }: {
  righe: RigaFabbisogno[];
  /** Anche le righe già coperte: per «ordinati X su Y». */
  tutte: RigaFabbisogno[];
  oggi: string;
  scelti: Set<string>;
  cambia: (id: string, si: boolean) => void;
  sceltaGruppo: (rr: RigaFabbisogno[], si: boolean) => void;
  puoScegliere: boolean;
  puoDatare: boolean;
  barra: ReactNode;
  suggeriti: Map<string, FornitoreProposto[]>;
  assegnaSuggerito: (ids: string[], supplierId: string) => void;
  assegnando: boolean;
}) {
  const tr = useT();
  const fasi = raggruppaPerFase(righe, oggi);
  const avanzamento = avanzamentoFasi(tutte);
  // Le fasi già tutte ordinate restano in fondo all'elenco, spuntate: si vede che ci sono e che sono a posto.
  const complete = [...avanzamento.entries()].filter(([f, a]) => a.totale > 0 && !fasi.some((x) => x.fase === f)).map(([f]) => f);
  const [faseScelta, setFaseScelta] = useState<string | null>(null);
  const attiva = fasi.find((f) => f.fase === faseScelta) ?? (faseScelta && complete.includes(faseScelta) ? { fase: faseScelta, righe: [] as RigaFabbisogno[], ritardo: 0, settimana: 0 } : fasi[0]);
  if (!attiva) return null;
  const primaScadenza = (rr: RigaFabbisogno[]) => rr.map((r) => r.ordina_entro).filter((d): d is string => !!d).sort()[0] ?? null;
  const sottotitolo = (f: typeof attiva) => {
    const mancanti = f.righe.filter(r => r.verifica_acquisto?.stato === "da_verificare").length;
    const quanti = tr("{n} da ordinare", { n: f.righe.length - mancanti }) + (mancanti ? " · " + tr("{n} da completare", { n: mancanti }) : "");
    if (f.ritardo) return { testo: `${tr("{totRitardo} in ritardo", { totRitardo: f.ritardo })} · ${quanti}`, colore: "text-red-700 dark:text-red-300" };
    const p = primaScadenza(f.righe);
    const quando = !p ? tr("senza data") : p <= oggi ? tr("entro oggi") : tr("entro {data}", { data: data(p) });
    return { testo: `${quando} · ${quanti}`, colore: f.settimana ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground" };
  };
  const inizio = attiva.righe.map((r) => r.data_serve).filter((d): d is string => !!d).sort()[0] ?? null;
  const ritardo = attiva.righe.filter((r) => urgenza(r, oggi) === "ritardo");
  // Per non essere in ritardo la fase dovrebbe partire dopo l'arrivo del più lento fra quelli in ritardo.
  const spostaAl = ritardo.length ? piuGiorni(oggi, Math.max(...ritardo.map((r) => r.giorni_consegna ?? 7))) : null;
  const sceglibili = attiva.righe.filter(selezionabile);
  const tuttaScelta = sceglibili.length > 0 && sceglibili.every((r) => scelti.has(r.order_item_id));
  const perFornitore = [...attiva.righe.reduce((m, r) => m.set(r.fornitore ?? "", [...(m.get(r.fornitore ?? "") ?? []), r]), new Map<string, RigaFabbisogno[]>()).entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "it")));
  const diverse = differenze(attiva.righe);
  const totRitardo = fasi.reduce((t, f) => t + f.ritardo, 0);
  const totSettimana = fasi.reduce((t, f) => t + f.settimana, 0);
  const Barretta = ({ fase }: { fase: string }) => {
    const t = tr;
    const a = avanzamento.get(fase);
    if (!a?.totale) return null;
    return (
      <span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground" title={t("{coperti} materiali su {totale} già ordinati", { coperti: String(a.coperti ?? ""), totale: String(a.totale ?? "") })}>
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((a.coperti / a.totale) * 100)}%` }} />
        </span>
        <span className="tabular-nums">{a.coperti}/{a.totale}</span>
      </span>
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {tr(fasi.length === 1 ? "{n} materiali da gestire in {fasi} fase" : "{n} materiali da gestire in {fasi} fasi", { n: righe.length, fasi: fasi.length })}
        {righe.some(r => r.verifica_acquisto?.stato === "da_verificare") && <span className="ml-2 text-amber-800">{tr("· {n} da completare prima dell'acquisto", { n: righe.filter(r => r.verifica_acquisto?.stato === "da_verificare").length })}</span>}
        {totRitardo > 0 && <> · <span className="text-red-700 dark:text-red-300">{tr("{totRitardo} in ritardo", { totRitardo: String(totRitardo ?? "") })}</span></>}
        {totSettimana > 0 && <> · <span className="text-amber-700 dark:text-amber-300">{tr("{totSettimana} entro 7 giorni", { totSettimana: String(totSettimana ?? "") })}</span></>}
        {complete.length > 0 && <> · <span className="text-emerald-700 dark:text-emerald-300">{complete.length === 1 ? tr("{n} fase già ordinata", { n: 1 }) : tr("{n} fasi già ordinate", { n: complete.length })}</span></>}
      </p>
      <div className="grid gap-3 rounded-lg border sm:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label={tr("Fasi")} className="flex gap-1 overflow-x-auto border-b p-2 sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r">
          {fasi.map((f) => {
            const sel = f.fase === attiva.fase;
            const st = sottotitolo(f);
            return (
              <button key={f.fase} type="button" onClick={() => setFaseScelta(f.fase)} aria-current={sel ? "true" : undefined}
                className={cn("w-48 shrink-0 rounded-md px-2.5 py-2 text-left text-sm transition-colors sm:w-full", sel ? "bg-primary/10 ring-1 ring-primary/30" : "hover:bg-muted")}>
                <span className={cn("block font-medium", sel && "text-primary")}>{f.fase}</span>
                <span className={cn("block text-[11px]", st.colore)}>{st.testo}</span>
                <Barretta fase={f.fase} />
              </button>
            );
          })}
          {complete.map((f) => (
            <button key={f} type="button" onClick={() => setFaseScelta(f)} aria-current={f === attiva.fase ? "true" : undefined}
              className={cn("w-48 shrink-0 rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground transition-colors sm:w-full", f === attiva.fase ? "bg-muted" : "hover:bg-muted")}>
              <span className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> {f}</span>
              <span className="block pl-5 text-[11px]">{tr("tutto ordinato")}</span>
            </button>
          ))}
        </nav>

        <section aria-label={tr("Materiali della fase {fase}", { fase: String(attiva.fase ?? "") })} className="min-w-0 space-y-3 p-3 sm:pl-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-sm font-semibold">{attiva.fase}</h3>
            {attiva.righe.length > 0 && <span className="text-xs text-muted-foreground">
              {inizio ? tr("inizio fase {inizio}", { inizio: String(data(inizio) ?? "") }) : tr("fase senza date")}{primaScadenza(attiva.righe) ? " · " + tr("ordina entro {valore}", { valore: String(data(primaScadenza(attiva.righe)) ?? "") }) : ""}
            </span>}
            {puoScegliere && sceglibili.length > 0 && (
              <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => sceltaGruppo(attiva.righe, !tuttaScelta)}>
                {tuttaScelta ? tr("Togli la fase") : tr("Seleziona la fase")}
              </Button>
            )}
          </div>

          {attiva.righe.length === 0 && (
            <p className="flex items-center gap-2 rounded-md border border-dashed px-3 py-6 text-sm text-muted-foreground">
              <Check className="h-4 w-4 text-emerald-600" aria-hidden /> {tr("Tutti i materiali di questa fase sono già ordinati.")}
            </p>
          )}

          {ritardo.length > 0 && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {spostaAl
                ? (ritardo.length === 1 ? tr("1 materiale è già in ritardo: ordina oggi, oppure sposta l'inizio della fase al {data} (in Cantiere → Lavorazioni).", { data: data(spostaAl) }) : tr("{n} materiali sono già in ritardo: ordina oggi, oppure sposta l'inizio della fase al {data} (in Cantiere → Lavorazioni).", { n: ritardo.length, data: data(spostaAl) }))
                : (ritardo.length === 1 ? tr("1 materiale è già in ritardo: ordina oggi.") : tr("{n} materiali sono già in ritardo: ordina oggi.", { n: ritardo.length }))}
            </p>
          )}

          {perFornitore.map(([fornitore, rr]) => {
            const sc = rr.filter(selezionabile);
            const tutti = sc.length > 0 && sc.every((r) => scelti.has(r.order_item_id));
            // Senza fornitore: le proposte raggruppate per fornitore, da assegnare con un clic.
            const proposte = fornitore ? [] : [...sc.reduce((m, r) => {
              const s = suggeriti.get(r.order_item_id)?.[0];
              if (s) m.set(s.supplier_id, { fornitore: s.fornitore, ids: [...(m.get(s.supplier_id)?.ids ?? []), r.order_item_id] });
              return m;
            }, new Map<string, { fornitore: string; ids: string[] }>()).entries()].sort((a, b) => b[1].ids.length - a[1].ids.length);
            return (
              <div key={fornitore || "_nessuno"} className="space-y-1">
                <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {puoScegliere && sc.length > 0 && (
                    <Checkbox checked={tutti} onCheckedChange={(v) => sceltaGruppo(rr, v === true)} aria-label={tr("Seleziona: {fornitore}", { fornitore: fornitore || tr("senza fornitore") })} />
                  )}
                  <span className={fornitore ? "" : "text-amber-700 dark:text-amber-300"}>{fornitore || tr("Senza fornitore")} · {rr.length}</span>
                </p>
                {proposte.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
                    <Lightbulb className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                    <span className="text-muted-foreground">{tr("Da chi comprarli:")}</span>
                    {proposte.slice(0, 4).map(([id, p]) => (
                      <Button key={id} size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={assegnando}
                        onClick={() => assegnaSuggerito(p.ids, id)} title={tr("Assegna {fornitore} a {n} materiali di questa fase", { fornitore: String(p.fornitore ?? ""), n: p.ids.length })}>
                        {p.fornitore} · {p.ids.length} <ArrowRight className="ml-1 h-3 w-3" aria-hidden /> {tr("Assegna")}
                      </Button>
                    ))}
                  </div>
                )}
                <ul className="divide-y rounded-md border">
                  {rr.map((r) => (
                    <RigaCompatta key={r.order_item_id} r={r} oggi={oggi} puoDatare={puoDatare} differenza={diverse.get(r.order_item_id) ?? null}
                      proposti={fornitore ? [] : suggeriti.get(r.order_item_id) ?? []}
                      assegna={assegnando ? null : (supplierId) => assegnaSuggerito([r.order_item_id], supplierId)}
                      scelta={puoScegliere && selezionabile(r) ? { si: scelti.has(r.order_item_id), cambia: (v) => cambia(r.order_item_id, v) } : null} />
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      </div>

      {/* La barra delle azioni resta in fondo alla finestra mentre si scorre. */}
      <div className="sticky -bottom-6 -mx-6 -mb-6 border-t bg-background px-6 py-2.5">
        {barra ?? <p className="text-xs text-muted-foreground">{tr("Spunta i materiali per assegnare il fornitore o creare la bozza d'ordine.")}</p>}
      </div>
    </div>
  );
}

function RigaCompatta({ r, oggi, puoDatare, scelta, differenza, proposti = [], assegna = null }: {
  r: RigaFabbisogno;
  oggi: string;
  puoDatare: boolean;
  scelta: { si: boolean; cambia: (v: boolean) => void } | null;
  /** Il pezzo di descrizione che la distingue da righe col nome uguale. */
  differenza: string | null;
  /** I fornitori proposti, dal più adatto, ognuno con la prova e che cosa manca. */
  proposti?: FornitoreProposto[];
  assegna?: ((supplierId: string) => void) | null;
}) {
  const t = useT();
  const proposto = proposti[0] ?? null;
  const [aperta, setAperta] = useState(false);
  const u = urgenza(r, oggi);
  const unita = r.unita_misura ?? "pz";
  const stato = r.stato === "da_ordinare" ? null : t(ETICHETTA_STATO_MATERIALE[r.stato as StatoMateriale] ?? r.stato);
  const { titolo, accorciato } = nomeBreve(r.name);
  return (
    <li className="px-3 py-2 text-sm">
      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto_6.5rem] items-center gap-2">
        <span>{scelta && <Checkbox checked={scelta.si} onCheckedChange={(v) => scelta.cambia(v === true)} aria-label={t("Seleziona {titolo}", { titolo: String(titolo ?? "") })} />}</span>
        <span className="min-w-0">
          <span className="block truncate font-medium" title={r.name}>{titolo}</span>
          {(differenza || stato) && (
            <span className="block truncate text-[11px] text-muted-foreground">{[differenza, stato].filter(Boolean).join(" · ")}</span>
          )}
          {proposto && (
            <span className="block truncate text-[11px] text-muted-foreground"
              title={[`${proposto.fornitore}: ${proposto.motivo}`, proposto.mancano.length ? `Manca: ${proposto.mancano.join("; ")}` : null].filter(Boolean).join("\n")}>
              <span className={proposto.livello === "stesso_articolo" ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}>{proposto.fornitore}</span>
              {" · "}{proposto.motivo}{proposto.mancano.length > 0 && ` · ${t("manca: {cosa}", { cosa: proposto.mancano[0] })}`}{proposti.length > 1 && ` · ${t(proposti.length === 2 ? "+{n} altro" : "+{n} altri", { n: proposti.length - 1 })}`}
            </span>
          )}
          {r.unita_diversa && <span className="flex items-center gap-1 text-[11px] text-violet-700 dark:text-violet-300"><AlertTriangle className="h-3 w-3" aria-hidden /> {t("Ordine in un'altra unità")}</span>}
          <VerificaNelFabbisogno r={r} />
        </span>
        <span className="whitespace-nowrap text-right tabular-nums text-xs">{r.residuo > 0 ? `${numero(r.residuo)} ${unita}` : r.eccedenza > 0 ? `+${numero(r.eccedenza)} ${unita}` : ""}</span>
        <button type="button" onClick={() => setAperta((v) => !v)} aria-expanded={aperta}
          className={cn("whitespace-nowrap rounded px-1 text-right text-xs tabular-nums underline-offset-2 hover:underline", COLORE_DATA[u])}
          aria-label={t("Dettagli di {titolo}: ordina entro {ordina_entro}", { titolo: String(titolo ?? ""), ordina_entro: String(data(r.ordina_entro) ?? "") })}>
          {r.ordina_entro ? data(r.ordina_entro) : t("senza data")}
        </button>
      </div>
      {aperta && (
        <div className="mt-1.5 space-y-1 pl-7 text-xs text-muted-foreground">
          {accorciato && <p className="whitespace-pre-line text-foreground/80">{r.name}</p>}
          {proposti.length > 0 && (
            <ul aria-label={t("Fornitori proposti per {titolo}", { titolo: String(titolo ?? "") })} className="divide-y rounded-md border bg-background">
              {proposti.map((p) => (
                <li key={p.supplier_id} className="flex items-start justify-between gap-3 px-2 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium text-foreground">{p.fornitore}</span>
                    <span className={cn("ml-2", p.livello === "stesso_articolo" ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{ETICHETTA_LIVELLO[p.livello]}</span>
                    <span className="block">{p.motivo}{p.consegna_giorni != null ? ` · ${t("consegna {giorni} gg", { giorni: p.consegna_giorni })}` : ""}{p.ordine_minimo ? ` · ${t("ordine minimo {importo} €", { importo: numero(p.ordine_minimo) })}` : ""}</span>
                    {p.mancano.length > 0 && <span className="block text-amber-800 dark:text-amber-300">{t("Manca: {voce}", { voce: p.mancano.join("; ") })}</span>}
                  </span>
                  {assegna && <Button type="button" size="sm" variant="outline" className="h-6 shrink-0 px-2 text-xs" onClick={() => assegna(p.supplier_id)}>{t("Assegna")}</Button>}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span>{testoLimite(r.ordina_entro, oggi)}{r.giorni_consegna != null ? " · " + t("consegna {giorni_consegna} gg", { giorni_consegna: String(r.giorni_consegna ?? "") }) : ""}</span>
            <DataServe key={r.data_scritta ?? ""} r={r} puoDatare={puoDatare} />
          </div>
        </div>
      )}
    </li>
  );
}

function VerificaNelFabbisogno({ r }: { r: RigaFabbisogno }) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const { canEditOrders } = usePermissions();
  if (manodoperaDaVerificare(r)) return <span className="text-xs text-amber-800">{t("Possibile manodopera. Verifica la voce in commessa prima di acquistare materiali.")}</span>;
  if (r.verifica_acquisto?.stato !== "da_verificare") return null;
  return <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-amber-800">
    <span>{t("Quantità o prodotto da confermare")}</span>
    {canEditOrders && r.dati_verifica && <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px] text-amber-800" onClick={() => setAperta(true)} aria-label={t("Completa dati di {nome}", { nome: r.name })}>{t("Completa i dati")}</Button>}
    {aperta && r.dati_verifica && <VerificaDatiMaterialeDialog m={r.dati_verifica} aperto onAperto={setAperta} />}
  </span>;
}

function Riga({ r, oggi, puoDatare, scelta, inCommessa }: {
  r: RigaFabbisogno;
  oggi: string;
  puoDatare: boolean;
  scelta: { si: boolean; cambia: (v: boolean) => void } | null;
  /** Nella finestra della commessa: niente commessa nella riga, niente rimando ai materiali. */
  inCommessa: boolean;
}) {
  const t = useT();
  const unita = r.unita_misura ?? "pz";
  const stato = t(ETICHETTA_STATO_MATERIALE[r.stato as StatoMateriale] ?? r.stato);
  const u = urgenza(r, oggi);
  return (
    <li className={cn("grid items-center gap-x-3 gap-y-2 px-4 py-3 text-sm transition-colors hover:bg-muted/40 max-lg:grid-cols-2 lg:grid-cols-[1rem_minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)_10rem]", scelta?.si && "bg-blue-50 dark:bg-blue-950")}>
      <div className="hidden w-4 lg:block">
        {scelta && <Checkbox checked={scelta.si} onCheckedChange={(v) => scelta.cambia(v === true)} aria-label={t("Seleziona {nome} ({commessa})", { nome: r.name, commessa: r.commessa ?? t("commessa") })} />}
      </div>
      {/* Telefono: nome e quantità a tutta larghezza, poi «Ordina entro» con stato e «Apri» sulla stessa riga. */}
      <div className="min-w-0 max-lg:col-span-2">
        <p className="flex items-start gap-2 font-medium">
          {scelta && <Checkbox className="mt-0.5 lg:hidden" checked={scelta.si} onCheckedChange={(v) => scelta.cambia(v === true)} aria-label={t("Seleziona {nome}", { nome: String(r.name ?? "") })} />}
          <span className="line-clamp-2" title={r.name}>{r.name}</span>
        </p>
        <VerificaNelFabbisogno r={r} />
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {inCommessa ? "" : `${r.commessa ?? "—"}${r.fase ? ` · ${r.fase}` : ""} · `}
          {r.fornitore ? r.fornitore : <span className="text-amber-700 dark:text-amber-300">{t("senza fornitore")}</span>}
        </p>
      </div>
      <div className="text-xs text-muted-foreground max-lg:col-span-2 max-lg:empty:hidden">
        {r.residuo > 0 ? (
          <span>{u === "da_verificare" ? t("Da verificare") : t("Da ordinare")} <strong className="tabular-nums text-foreground">{numero(r.residuo)} {unita}</strong>{r.residuo !== r.previsto ? <>{" "}{t("su {previsto}", { previsto: String(numero(r.previsto) ?? "") })}</> : null}</span>
        ) : r.eccedenza > 0 ? (
          <span className="text-violet-700 dark:text-violet-300">{t("Ordinati {eccedenza} {unita} in più del previsto", { eccedenza: String(numero(r.eccedenza) ?? ""), unita: String(unita ?? "") })}</span>
        ) : null}
        {r.unita_diversa && (
          <span className="flex items-center gap-1 text-violet-700 dark:text-violet-300"><AlertTriangle className="h-3 w-3" aria-hidden /> {t("Ordine in un'altra unità: verifica")}</span>
        )}
      </div>
      <div className="min-w-0 text-xs tabular-nums">
        {u === "da_verificare" ? <span className="font-medium text-amber-700 dark:text-amber-300">{r.unita_diversa ? t("Confronta le unità") : r.eccedenza > 0 ? t("Controlla l’eccedenza") : r.stato === "ordinato" ? t("Verifica il residuo dell’ordine") : r.stato === "in_bozza_oda" ? t("Verifica la bozza") : t("Controlla la voce")}</span>
          : <p title={testoLimite(r.ordina_entro, oggi)} className={cn("font-semibold", u === "ritardo" && "text-red-700 dark:text-red-300")}>
            <span className="lg:hidden">{t("Ordina entro")} </span>{r.ordina_entro ? new Date(r.ordina_entro+"T12:00:00").toLocaleDateString(intlCampo(), {day:"2-digit", month:"short", year:"numeric"}) : t("Data da definire")}
          </p>}
        {!(u === "da_verificare" && materialeConcluso(r)) && <DataServe key={r.data_scritta ?? ""} r={r} puoDatare={puoDatare} />}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1 max-lg:col-span-2">
        <Badge variant="outline" className="whitespace-nowrap bg-muted/40 font-normal">{stato}</Badge>
        {!inCommessa && (
          <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
            <Link to={linkMateriali(r)}>{t("Apri")} <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link>
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * «Serve il»: la data in cui il materiale serve in cantiere. Il campo mostra
 * solo la data scritta a mano: vuoto vuol dire che il materiale segue l'inizio
 * della fase, e lo dice accanto. Si salva quando si esce dal campo, non a ogni
 * tasto.
 */
function DataServe({ r, puoDatare }: { r: RigaFabbisogno; puoDatare: boolean }) {
  const t = useT();
  const imposta = useImpostaDataFabbisogno();
  const scritta = r.data_scritta ?? null;
  const [valore, setValore] = useState(scritta ?? "");
  const [aperto, setAperto] = useState(false);
  if (!puoDatare) return <p className="text-muted-foreground">{t("Serve il {data_serve}", { data_serve: String(data(r.data_serve) ?? "") })}</p>;
  const salva = () => {
    const nuova = valore || null;
    if (nuova === scritta) return;
    imposta.mutate({ ids: [r.order_item_id], data: nuova }, {
      onSuccess: () => toast.success(nuova ? t("{name}: serve il {nuova}", { name: String(r.name ?? ""), nuova: String(data(nuova) ?? "") }) : t("{name}: serve all'inizio della fase", { name: String(r.name ?? "") })),
      onError: (e) => { setValore(scritta ?? ""); toast.error(t("Data non salvata"), { description: messaggioErrore(e) }); },
    });
  };
  // Chiuso è una riga: «serve il 15 dic (inizio fase)»; si apre il campo solo per cambiarla.
  if (!aperto) {
    return (
      <button type="button" onClick={() => setAperto(true)} className="mt-0.5 text-muted-foreground underline-offset-2 hover:underline sm:text-right"
        aria-label={t("Cambia quando serve {name} in cantiere", { name: String(r.name ?? "") })}>
        {scritta ? t("Serve il {data}", { data: data(scritta) }) : t("Serve il {data} (inizio fase)", { data: data(r.data_serve) })}
      </button>
    );
  }
  return (
    <div className="mt-1 text-muted-foreground sm:text-right">
      <label className="flex items-center gap-1 sm:justify-end">
        {t("Serve il")}
        <Input type="date" value={valore} autoFocus onChange={(e) => setValore(e.target.value)} onBlur={() => { salva(); setAperto(false); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          disabled={imposta.isPending} className="h-7 w-[8.5rem] px-1 text-xs" aria-label={t("Quando serve {name} in cantiere", { name: String(r.name ?? "") })} />
      </label>
      {!scritta && r.data_serve && <p className="text-[11px]">{t("Vuoto: segue l'inizio fase ({data_serve})", { data_serve: String(data(r.data_serve) ?? "") })}</p>}
    </div>
  );
}
