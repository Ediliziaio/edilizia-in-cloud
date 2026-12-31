import { StatoStudio } from "@/components/portali/Stato";
/**
 * /commercialista/clienti — il portafoglio dello studio: per ogni azienda chi la segue, lo stato del mese,
 * la priorità con il suo perché, la prossima scadenza e l'azione. Le viste pronte, la ricerca, i filtri e
 * la pagina stanno nell'indirizzo; tornando dall'azienda si ritrova anche il punto dell'elenco.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Building2, Loader2, LogIn, NotebookTabs, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CercaStudio, collegamento, FiltroPersona, Gruppi, rigaFiltri, Scelta } from "@/components/accountant/area/comuni";
import { useSEO } from "@/hooks/useSEO";
import {
  useAccountantCompanies,
  useAccountantFirm,
  type AccountantAccessStatus,
} from "@/hooks/accountant/useAccountantPortalData";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { CreateAziendaDialog } from "@/components/accountant/CreateAziendaDialog";
import { IngressiStudio } from "@/components/accountant/area/IngressiStudio";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { useMyChangeRequests } from "@/hooks/accountant/useAccountantChangeRequests";
import { ACCESS_MODE_OPTIONS } from "@/lib/commercialista/livelliAccesso";
import { useAzioneStudio, useChiusure, useMovimentiDaRiconciliare, usePerimetroClienti, useRevisione, useScadenzarioStudio, useStudioClienti, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { contieneParole, seguitoDa } from "@/lib/commercialista/clientiStudio";
import { codiceUltimoMese, periodoDaCodice } from "@/lib/commercialista/chiusuraPeriodo";
import { aziendeOggi, indirizzoMotivo, tonoOggi } from "@/lib/commercialista/oggiStudio";
import { nellaVista, righePortafoglio, VISTE_PORTAFOGLIO, vistaValida, type MesePortafoglio } from "@/lib/commercialista/portafoglioStudio";
import { GIORNI_INDIETRO, giorniDa } from "@/lib/commercialista/scadenzarioStudio";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const STATUS_FILTERS = [
  { value: "all", label: "Tutte" }, { value: "active", label: "Attive" },
  { value: "invited", label: "Inviti in attesa" }, { value: "suspended", label: "Sospese" },
] as const;
const PER_PAGINA = 50;
/** Una riga per azienda: da 1280 px in colonna, sotto una voce sotto l'altra. Gli importi sono a richiesta. */
// Larghezze fisse dove serve: ogni riga è una griglia a sé, e solo così le colonne restano in fila.
const COLONNE = "xl:grid xl:items-center xl:gap-x-3 xl:grid-cols-[minmax(0,1.2fr)_10rem_8.5rem_minmax(0,1.4fr)_minmax(0,1fr)_13rem]";
const COLONNE_IMPORTI = "xl:grid xl:items-center xl:gap-x-3 xl:grid-cols-[minmax(0,1.2fr)_10rem_8.5rem_minmax(0,1.4fr)_minmax(0,1fr)_6rem_6rem_13rem]";
const POSIZIONE = "studio-portafoglio-posizione";

const STATUS_LABELS: Record<AccountantAccessStatus, string> = {
  active: "Attiva", invited: "In attesa", suspended: "Sospesa", revoked: "Revocata",
};

const STATUS_BADGES: Record<AccountantAccessStatus, string> = {
  active: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  invited: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300",
  suspended: "bg-muted text-muted-foreground",
  revoked: "bg-muted text-muted-foreground",
};

const TONO_MESE: Record<MesePortafoglio["situazione"], string> = {
  chiusa: "text-emerald-700 dark:text-emerald-300",
  cambiata: "font-medium text-red-700 dark:text-red-300",
  pronta: "font-medium text-blue-700 dark:text-blue-300",
  da_lavorare: "text-foreground",
};

const collator = new Intl.Collator("it", { sensitivity: "base", numeric: true });
const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
/** Sul telefono ogni valore porta il nome della colonna, che da 1280 px sta nell'intestazione. */
const Etichetta = ({ children }: { children: string }) => <span className="mr-1 text-xs text-muted-foreground xl:hidden">{children}:</span>;
const trattino = <span className="text-muted-foreground" title="Non letto">—</span>;

export default function AccountantClients() {
  useSEO({ title: "Elenco clienti", noindex: true });

  const oggi = new Date(), iso = giornoIso(oggi), codiceMese = codiceUltimoMese(oggi), mese = periodoDaCodice(codiceMese, oggi)!;
  const { data: firm } = useAccountantFirm();
  const { data: companies = [], isLoading: companiesLoading, isError: companiesError, refetch: refetchCompanies } = useAccountantCompanies();
  const { data: requests, isError: requestsError } = useMyChangeRequests(firm?.id);
  const [params, setParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [createKey, setCreateKey] = useState(0);
  // Chi segue il cliente è un di più: se non risponde, la rubrica resta intera.
  const studio = useStudioClienti(), colleghi = useStudioColleghi(), assegna = useAzioneStudio("studio_assegna_clienti");
  const conAssegnazioni = !studio.isError && !studio.isPending && !!colleghi.data;
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set());
  // Le colonne del portafoglio: ognuna dice «—» se la sua lettura non risponde, l'elenco resta.
  const scadenzario = useScadenzarioStudio(giorniDa(iso, -GIORNI_INDIETRO), giorniDa(iso, 90));
  const chiusure = useChiusure(mese.dal, mese.al);
  const revisione = useRevisione(mese.dal, mese.al), perimetro = usePerimetroClienti();
  const quadro = useQuadroStudio(firm?.id, `${oggi.getFullYear()}-01-01`, iso);
  const banca = useMovimentiDaRiconciliare();

  const search = params.get("q") ?? "";
  const statusFilter = STATUS_FILTERS.find((item) => item.value === params.get("stato"))?.value ?? "all";
  const modeFilter = ACCESS_MODE_OPTIONS.find((item) => item.value === params.get("delega"))?.value ?? "all";
  const chi = conAssegnazioni ? params.get("chi") ?? "" : "", io = colleghi.miei;
  const vista = vistaValida(params.get("vista") ?? ""), importi = params.get("importi") === "1";
  const hasFilters = Boolean(search || chi || vista || statusFilter !== "all" || modeFilter !== "all");
  const returnTo = params.size ? `/commercialista/clienti?${params.toString()}` : "/commercialista/clienti";

  function updateFilter(key: string, value: string) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      // Un filtro nuovo riparte dalla prima pagina.
      if (key !== "pagina") next.delete("pagina");
      return next;
    }, { replace: true });
  }

  function clearFilters() {
    setParams((old) => {
      const next = new URLSearchParams(old);
      for (const key of ["q", "stato", "delega", "chi", "vista", "pagina"]) next.delete(key);
      return next;
    }, { replace: true });
  }

  const stats = useMemo(() => ({
    all: companies.length,
    active: companies.filter((row) => row.status === "active").length,
    invited: companies.filter((row) => row.status === "invited").length,
    suspended: companies.filter((row) => row.status === "suspended").length,
  }), [companies]);

  const seguiti = useMemo(() => new Map(studio.clienti.map((c) => [c.company_id, c.responsabile])), [studio.clienti]);
  const nomi = new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome]));
  const inAttesa = useMemo(() => (requestsError ? [] : (requests ?? []).filter((r) => r.status === "pending")), [requests, requestsError]);
  const portafoglio = useMemo(() => {
    const nomiAziende = new Map(companies.map((a) => [a.company_id, a.company?.name ?? "Azienda"]));
    const priorita = aziendeOggi({ oggi: iso, nomi: nomiAziende, scadenze: scadenzario.voci, quadro: quadro.data ?? [], chiusure: chiusure.data ?? [], inAttesa, banca: banca.data });
    return righePortafoglio({ oggi: iso, mese: periodoDaCodice(codiceMese, new Date(iso))!, chiusure: chiusure.data ?? [], scadenze: scadenzario.voci, priorita, inAttesa, revisione: revisione.data, perimetro: perimetro.data });
  }, [companies, iso, codiceMese, scadenzario.voci, quadro.data, chiusure.data, inAttesa, banca.data, revisione.data, perimetro.data]);
  const quadroPer = useMemo(() => new Map((quadro.data ?? []).map((r) => [r.company_id, r])), [quadro.data]);

  // Tutti i filtri tranne la vista: i numeri delle viste dicono quante ne apre ciascuna.
  const filtrate = useMemo(() => companies.filter((row) =>
    (statusFilter === "all" || row.status === statusFilter) && (modeFilter === "all" || row.access_mode === modeFilter)
    && (!chi || (row.status === "active" && seguitoDa(seguiti.get(row.company_id) ?? null, chi, io)))
    && contieneParole(search, row.company?.name, row.company?.vat_number, row.company?.legal_city),
  ).sort((a, b) => collator.compare(a.company?.name ?? "", b.company?.name ?? "")), [companies, modeFilter, search, statusFilter, seguiti, chi, io]);
  const nella = (v: typeof vista) => (row: (typeof companies)[number]) =>
    nellaVista(v, { stato: row.status, responsabile: seguiti.get(row.company_id) ?? null, io, riga: portafoglio.get(row.company_id) });
  const filtered = vista ? filtrate.filter(nella(vista)) : filtrate;
  // Una vista che dipende da una lettura non ancora arrivata non dice zero.
  const contaVista = (v: typeof vista): number | string => {
    if (v === "mie" && !conAssegnazioni) return "—";
    if ((v === "controllo" || v === "attendo") && (chiusure.isPending || chiusure.isError || (revisione.isError && !revisione.assente))) return "—";
    return v ? filtrate.filter(nella(v)).length : filtrate.length;
  };

  const pagine = Math.max(1, Math.ceil(filtered.length / PER_PAGINA));
  const pagina = Math.min(pagine, Math.max(1, Number(params.get("pagina")) || 1));
  const visibili = filtered.slice((pagina - 1) * PER_PAGINA, pagina * PER_PAGINA);

  // Si assegnano solo i clienti attivi che si vedono: una scelta nascosta da un filtro non conta.
  const assegnabili = colleghi.puoAssegnare && conAssegnazioni ? visibili.filter((row) => seguiti.has(row.company_id)) : [];
  const daAssegnare = assegnabili.filter((row) => scelti.has(row.company_id));
  const assegnaA = (id: string | null) => assegna.mutate({ p_aziende: daAssegnare.map((row) => row.company_id), p_responsabile: id },
    { onSuccess: () => { toast.success("Assegnazione salvata"); setScelti(new Set()); } });

  const companiesReady = !companiesLoading && !companiesError;
  const letture = [
    { nome: "scadenze", q: scadenzario }, { nome: "chiusura del mese", q: chiusure }, { nome: "documenti e importi", q: quadro },
    // Finché la funzione dei movimenti non è sul database, non è una lettura mancata: semplicemente non c'è.
    ...(banca.assente ? [] : [{ nome: "movimenti bancari", q: banca }]),
    ...(revisione.assente ? [] : [{ nome: "revisione del mese", q: revisione }]),
  ];
  const nonLette = letture.filter((l) => l.q.isError);
  const pronta = (q: { isPending: boolean; isError: boolean }) => !q.isPending && !q.isError;
  const colonne = importi ? COLONNE_IMPORTI : COLONNE;

  // Tornando dall'azienda (o dalla scheda) con lo stesso indirizzo, si riprende dallo stesso punto.
  const ripresa = useRef(false);
  useEffect(() => {
    if (ripresa.current || !companiesReady) return;
    ripresa.current = true;
    try {
      const salvata = JSON.parse(sessionStorage.getItem(POSIZIONE) ?? "null") as { indirizzo: string; y: number } | null;
      sessionStorage.removeItem(POSIZIONE);
      if (salvata?.indirizzo === returnTo && salvata.y > 0) requestAnimationFrame(() => window.scrollTo(0, salvata.y));
    } catch { /* posizione illeggibile: si parte dall'alto */ }
  }, [companiesReady, returnTo]);
  const ricordaPosizione = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest("a")) return;
    try { sessionStorage.setItem(POSIZIONE, JSON.stringify({ indirizzo: returnTo, y: window.scrollY })); } catch { /* niente */ }
  };

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Elenco clienti" icon={NotebookTabs} description="Chi segue ogni azienda, come va il mese, cosa fare e quando scade" action={
        <Button className="gap-1.5" disabled={!firm?.id} onClick={() => { setCreateKey((key) => key + 1); setCreateOpen(true); }}>
          <Plus aria-hidden="true" className="size-4" /> Crea azienda
        </Button>
      } />
      <CreateAziendaDialog key={createKey} open={createOpen} onOpenChange={setCreateOpen} firmId={firm?.id ?? null} />

      {(stats.all > 0 || hasFilters) && <>
        <Gruppi etichetta="Viste" valore={vista} onChange={(v) => updateFilter("vista", v)} gruppi={VISTE_PORTAFOGLIO.map((v) => ({ ...v, n: companiesReady ? contaVista(v.value) : "—" }))} />
        <div className={rigaFiltri}>
          <CercaStudio etichetta="Cerca azienda, P.IVA o città" valore={search} onChange={(v) => updateFilter("q", v)} />
          <Scelta aria-label="Stato della delega" value={statusFilter} onChange={(event) => updateFilter("stato", event.target.value)}>
            {STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.value === "all" ? "Tutte le deleghe" : f.label} ({companiesReady ? stats[f.value] : "—"})</option>)}
          </Scelta>
          <Scelta aria-label="Livello di accesso" value={modeFilter} onChange={(event) => updateFilter("delega", event.target.value)}>
            <option value="all">Tutti i livelli</option>
            {ACCESS_MODE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </Scelta>
          {conAssegnazioni && <FiltroPersona valore={chi} onChange={(v) => updateFilter("chi", v)} colleghi={colleghi.colleghi} />}
          <label className="flex h-9 items-center gap-2 whitespace-nowrap px-1 text-sm">
            <input type="checkbox" className="size-4" checked={importi} onChange={(e) => updateFilter("importi", e.target.checked ? "1" : "")} /> Mostra importi
          </label>
          {hasFilters && <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>Azzera filtri</Button>}
        </div>
      </>}

      {nonLette.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        Non riesco a leggere {nonLette.map((l) => `«${l.nome}»`).join(", ")}: le colonne che ne dipendono mostrano «—».
        <Button variant="outline" size="sm" className="h-7" onClick={() => nonLette.forEach((l) => void l.q.refetch())}>Riprova</Button>
      </div>}

        <section aria-label="Aziende in delega" className="min-w-0 overflow-hidden rounded-xl border bg-card" onClickCapture={ricordaPosizione}>
          {!companiesLoading && visibili.length > 0 && (
            <div className={cn(colonne, "items-center gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground sm:px-4", assegnabili.length ? "flex flex-wrap" : "hidden")}>
              {assegnabili.length > 0
                ? <label className="flex items-center gap-3 text-foreground"><input type="checkbox" className="size-4" checked={daAssegnare.length === assegnabili.length} onChange={(e) => setScelti(new Set(e.target.checked ? assegnabili.map((row) => row.company_id) : []))} />{daAssegnare.length ? `${daAssegnare.length} ${daAssegnare.length === 1 ? "scelto" : "scelti"}` : "Scegli tutti"}</label>
                : <span>Azienda</span>}
              {daAssegnare.length > 0
                ? <Scelta className="h-8 w-full max-w-56 font-normal" aria-label="Assegna i clienti scelti" value="" disabled={assegna.isPending} onChange={(e) => assegnaA(e.target.value === "-" ? null : e.target.value)}><option value="" disabled>Assegna a…</option>{colleghi.incaricabili.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}<option value="-">Nessuno</option></Scelta>
                : <span className="hidden xl:inline">Chi lo segue</span>}
              <span className="hidden xl:inline">{mese.label}</span>
              <span className="hidden xl:inline">Priorità</span>
              <span className="hidden xl:inline">Prossima scadenza</span>
              {importi && <><span className="hidden text-right xl:inline">Vendite anno</span><span className="hidden text-right xl:inline">Acquisti anno</span></>}
              <span className="hidden xl:inline" />
            </div>
          )}

          {companiesError && <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">
            Impossibile aggiornare le deleghe.
            <Button variant="outline" size="sm" onClick={() => void refetchCompanies()}>Riprova</Button>
          </div>}
          {companiesLoading && <div role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento aziende…
          </div>}
          {companiesReady && filtered.length === 0 && (
            <div className="p-5 text-sm">
              <p className="font-medium">{hasFilters ? "Nessuna azienda corrisponde ai filtri" : "Nessuna azienda collegata"}</p>
              {!hasFilters && <p className="mt-1 text-muted-foreground">
                L’azienda può invitarti da Impostazioni → Persone → Commercialista usando la tua email.
                Trovi l’invito nella <Link to="/commercialista/inbox" className="font-medium text-blue-700 underline dark:text-blue-300">Inbox</Link>.
              </p>}
            </div>
          )}
          {!companiesLoading && visibili.length > 0 && (
            <ul aria-label="Elenco aziende in delega" className="divide-y">
              {visibili.map((access) => {
                const company = access.company;
                const name = company?.name || "Azienda";
                const mode = ACCESS_MODE_OPTIONS.find((item) => item.value === access.access_mode);
                const metadata = [company?.legal_city, company?.vat_number && `P.IVA ${company.vat_number}`, mode?.label].filter(Boolean).join(" · ");
                const active = access.status === "active";
                const responsabile = seguiti.get(access.company_id) ?? null;
                const riga = portafoglio.get(access.company_id);
                const priorita = riga?.priorita, q = quadroPer.get(access.company_id);
                return (
                  <li key={access.id} className={cn(colonne, "min-w-0 space-y-1.5 px-3 py-2.5 sm:px-4 xl:space-y-0")}>
                    <div className="flex min-w-0 items-start gap-3">
                      {assegnabili.includes(access)
                        ? <input type="checkbox" aria-label={`Scegli ${name}`} className="mt-0.5 size-4 shrink-0" checked={scelti.has(access.company_id)} onChange={(e) => setScelti((v) => { const n = new Set(v); if (e.target.checked) n.add(access.company_id); else n.delete(access.company_id); return n; })} />
                        : <Building2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <h3 className="break-words text-sm font-semibold">{active ? <Link className="hover:underline" to={`/commercialista/clienti/${access.company_id}`}>{name}</Link> : name}</h3>
                          {!active && <Badge variant="outline" className={cn("font-medium", STATUS_BADGES[access.status])}>{STATUS_LABELS[access.status]}</Badge>}
                        </div>
                        {active && q && <StatoStudio r={q} />}
                        {metadata && <p className="break-words text-xs text-muted-foreground">{metadata}
                          {active && access.access_mode === "approval_required" && <> · <Link className={collegamento} to={`/commercialista/richieste?azienda=${encodeURIComponent(access.company_id)}`}>Proponi modifica</Link></>}</p>}
                      </div>
                    </div>
                    <div className="min-w-0 pl-7 text-sm xl:pl-0">
                      {active && conAssegnazioni && (assegnabili.includes(access)
                        ? <Scelta aria-label={`Chi segue ${name}`} className="h-8 w-full max-w-56" disabled={assegna.isPending} value={responsabile ?? ""} onChange={(e) => assegna.mutate({ p_aziende: [access.company_id], p_responsabile: e.target.value || null }, { onSuccess: () => { toast.success("Assegnazione salvata"); } })}>
                            <option value="">Senza responsabile</option>
                            {responsabile && !colleghi.incaricabili.some((c) => c.user_id === responsabile) && <option value={responsabile}>{nomi.get(responsabile) ?? "Persona uscita"}</option>}
                            {colleghi.incaricabili.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
                          </Scelta>
                        : <span className="text-muted-foreground">{responsabile ? `Segue ${nomi.get(responsabile) ?? "un collega"}` : "Senza responsabile"}</span>)}
                    </div>
                    {/* Il mese, la priorità e la scadenza valgono solo con una delega attiva: senza, lo studio non legge niente. */}
                    <div className="min-w-0 pl-7 text-sm xl:pl-0">
                      {active && <><Etichetta>Mese</Etichetta>{!pronta(chiusure) ? trattino : riga?.mese
                        ? <Link to={`/commercialista/chiusure?cliente=${encodeURIComponent(access.company_id)}`} className={cn("hover:underline", TONO_MESE[riga.mese.situazione])}>
                            {riga.mese.testo}{riga.mese.situazione === "da_lavorare" && <span className="text-xs text-muted-foreground"> · {riga.mese.fatti}/{riga.mese.totale}</span>}
                          </Link>
                        : <span className="text-muted-foreground">—</span>}</>}
                    </div>
                    <div className="min-w-0 pl-7 text-sm xl:pl-0">
                      {active && (priorita
                        ? <div className="flex min-w-0 items-start gap-2">
                            <span className={cn("shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1", tonoOggi[priorita.stato])}>{priorita.stato}</span>
                            <span className="min-w-0 text-xs">
                              <Link className="break-words hover:underline" to={indirizzoMotivo(priorita, priorita.motivi[0], returnTo)}>{priorita.motivi[0].testo}</Link>
                              {priorita.motivi.length > 1 && <span className="text-muted-foreground"> e {priorita.motivi.length - 1} {priorita.motivi.length === 2 ? "altro motivo" : "altri motivi"}</span>}
                            </span>
                          </div>
                        : letture.some((l) => !pronta(l.q)) ? trattino : <span className="text-xs text-muted-foreground">Niente in sospeso</span>)}
                    </div>
                    <div className="min-w-0 pl-7 text-sm xl:pl-0">
                      {active && <><Etichetta>Prossima scadenza</Etichetta>{!pronta(scadenzario) ? trattino : riga?.prossima
                        ? <Link to={`/commercialista/scadenzario?cliente=${encodeURIComponent(access.company_id)}`} className="hover:underline">
                            <span className="tabular-nums">{dataBreve(riga.prossima.scadenza)}</span> <span className="text-xs text-muted-foreground">{riga.prossima.titolo}</span>
                          </Link>
                        : <span className="text-xs text-muted-foreground">Nessuna nei 90 giorni</span>}</>}
                    </div>
                    {importi && <>
                      <div className="pl-7 text-sm tabular-nums xl:pl-0 xl:text-right">{active && <><Etichetta>Vendite anno</Etichetta>{pronta(quadro) && q ? euro.format(q.emesse_imponibile) : trattino}</>}</div>
                      <div className="pl-7 text-sm tabular-nums xl:pl-0 xl:text-right">{active && <><Etichetta>Acquisti anno</Etichetta>{pronta(quadro) && q ? euro.format(q.ricevute_imponibile) : trattino}</>}</div>
                    </>}
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:justify-between max-sm:[&>a]:px-2 sm:pl-7 xl:justify-end xl:pl-0">
                      {active && <Button asChild size="sm" variant="ghost"><Link aria-label={`Scheda di ${name}`} to={`/commercialista/clienti/${access.company_id}`}>Scheda</Link></Button>}
                      {active && <Button asChild size="sm" variant="outline" className="gap-1.5"><Link aria-label={`Apri ${name}`} to={buildCommercialistaCompanyUrl({ companyId: access.company_id, companyName: name, returnTo })}><LogIn aria-hidden="true" className="size-3.5" /> Apri azienda</Link></Button>}
                      {access.status === "invited" && <Button asChild size="sm" variant="outline"><Link to="/commercialista/inbox">Vedi invito</Link></Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {pagine > 1 && <nav aria-label="Pagine dell'elenco" className="flex items-center print:hidden justify-between gap-2 border-t px-3 py-2 text-sm sm:px-4">
            <Button size="sm" variant="ghost" disabled={pagina <= 1} onClick={() => updateFilter("pagina", String(pagina - 1))}>Precedente</Button>
            <span className="text-muted-foreground">Pagina {pagina} di {pagine} · {filtered.length} aziende</span>
            <Button size="sm" variant="ghost" disabled={pagina >= pagine} onClick={() => updateFilter("pagina", String(pagina + 1))}>Successiva</Button>
          </nav>}
        </section>
        {importi && <p className="text-xs text-muted-foreground">Vendite e acquisti: imponibile delle fatture dal 1° gennaio a oggi. Non è il risultato dell’azienda.</p>}
        <IngressiStudio />
    </div>
  );
}
