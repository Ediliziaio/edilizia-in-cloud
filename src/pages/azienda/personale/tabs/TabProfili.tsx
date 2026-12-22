import { PannelloWhatsApp, useWhatsAppPersone } from "@/components/hr/WhatsAppPersonaleElenco";
import { TabellaProfili, useColonneProfili, type DatiTabellaProfili } from "@/components/hr/TabellaProfili";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useCostiOrariPersone } from "@/hooks/useCostiOrariPersone";
import { oggiRoma, usePersoneSenzaCosto } from "@/hooks/useOperai";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { contrattoInScadenza, contrattoSenzaFine, saldoSottoZero, senzaOrario } from "@/lib/personale/regolePersonale";
import { DatiRichiestiDialog } from "@/components/hr/DatiRichiestiDialog";
import { mancaDataAssunzione } from "@/lib/personale/hrAnagraficheControllo";
import { useStatiAppOperai, StatoAppOperaio, type AccessoOperaio } from "@/components/manodopera/AccessoAppOperaio";
import { lazy, Suspense, useState, useMemo } from "react";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useHrScadenzeCounts } from "@/hooks/useHrDocumenti";
import type { HrProfilo } from "@/types/hr";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DaiAppDialog } from "@/components/manodopera/DaiAppDialog";
import { nomePersona } from "@/lib/personale/datiConsulente";
import { FileUp, MoreHorizontal, Plus, Search, Smartphone, Users, UserCheck, UserX, KeyRound, MessageCircle } from "lucide-react";
import { CercaConFiltri, PannelloFiltri, PilloleFiltro } from "@/components/mobile/FiltriMobile";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { HrPager } from "@/components/hr/HrPager";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { accessoPiattaforma, type UtenteDiAzienda } from "@/lib/hr/accessoPiattaforma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ImportaContrattiDialog } from "./ImportaContrattiDialog";
import { PersoneSenzaCosto } from "@/components/hr/PersoneSenzaCosto";
import { AssegnaOrario } from "@/components/hr/AssegnaOrario";
import { DatiConsulente } from "@/components/hr/DatiConsulente";

type ScadCount = { scaduti: number; inScadenza: number };
const HrAnagraficheControllo = lazy(() => import("@/components/personale/HrAnagraficheControllo").then(module => ({ default: module.HrAnagraficheControllo })));

const PER_PAGINA = 50;

const FILTRI = ["tutti", "attivi", "cessati", "senzaAssunzione", "senzaCosto", "incomplete", "contratti", "contrattiSenzaFine", "saldi", "senzaOrario", "senzaSede"] as const;
type FiltroStato = (typeof FILTRI)[number];

export function TabProfili({ profiloIniziale, rimuoviProfiloIniziale, filtroIniziale }: {
  filtroIniziale?: string | null;
  profiloIniziale?: string | null;
  rimuoviProfiloIniziale?: () => void;
} = {}) {
  const t = useT();
  const { data: profili = [], isLoading, isError, refetch } = useAllHrProfili();
  const { data: scadCounts, isError: errorScadenze, refetch: retryScadenze } = useHrScadenzeCounts();
  const permissions = usePermissions();
  /* Chi entra nel gestionale e chi è solo una scheda: l'elenco dello staff è
     la stessa fonte usata ovunque per «chi è un utente dell'azienda». */
  const companyId = useEffectiveCompanyId();
  const { data: utentiAzienda } = useCompanyStaffUsers(companyId);
  const statiApp = useStatiAppOperai().data;
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditPersone);
  const [paging, setPaging] = useState({ key: "", page: 0 });
  const [search, setSearch] = useState("");
  const [contrattiOpen, setContrattiOpen] = useState(false);
  const [filterStato, setFilterStato] = useState<FiltroStato>(() => FILTRI.find((f) => f === filtroIniziale) ?? "attivi");
  const [filterAccesso, setFilterAccesso] = useState<"tutti" | "entra" | "senza">("tutti");
  const [filterReparto, setFilterReparto] = useState<string>("tutti");
  const [selectedProfilo, setSelectedProfilo] = useState<HrProfilo | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [suCosto, setSuCosto] = useState(false);
  const [controlloOpen, setControlloOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [waProfilo, setWaProfilo] = useState<HrProfilo | null>(null);

  const vedeCosti = !permissions.isLoading && !!permissions.canViewPersone && !!permissions.canViewCosts;
  const { data: costi } = useCostiOrariPersone();
  const { data: senzaCosto } = usePersoneSenzaCosto();
  const mancanti = useMemo(() => new Set((senzaCosto ?? []).map((p) => p.profilo_id)), [senzaCosto]);
  const regolaDati = useDatiRichiesti(companyId);
  const { richiesti } = regolaDati;
  const preavviso = useRegolePersonale(companyId).regole.contratti_giorni_preavviso;
  // Compaiono fra i filtri solo quando c'è qualcuno da vedere.
  const controlli = useMemo(() => {
    const oggi = oggiRoma();
    const c = [
      { value: "contratti" as const, label: t("Contratti in scadenza"), prova: (p: HrProfilo) => contrattoInScadenza(p, oggi, preavviso) },
      { value: "contrattiSenzaFine" as const, label: t("Contratti a termine senza la data di fine"), prova: contrattoSenzaFine },
      { value: "saldi" as const, label: t("Ferie, permessi o ROL sotto zero"), prova: saldoSottoZero },
      { value: "senzaOrario" as const, label: t("Senza orario di lavoro"), prova: senzaOrario },
      { value: "senzaSede" as const, label: t("Senza sede"), prova: (p: HrProfilo) => !!p.attivo && !p.sede_id },
    ];
    return c.map((x) => ({ ...x, n: profili.filter(x.prova).length }));
  }, [profili, preavviso, t]);
  const controlliVisibili = controlli.filter((x) => x.n > 0 || x.value === filterStato);
  const [richiestiOpen, setRichiestiOpen] = useState(false);
  const gestisceWa = !!companyId && !!permissions.isAdmin && canEdit;
  const profiloDiretto = profili.find(p => p.id === profiloIniziale);
  // Mobile: stato e reparto in un pannello dal basso accanto alla ricerca.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const nFiltriMobile = (filterStato !== "tutti" ? 1 : 0) + (filterReparto !== "tutti" ? 1 : 0) + (filterAccesso !== "tutti" ? 1 : 0);

  // Unique reparti
  const reparti = useMemo(() => {
    const set = new Set(profili.map((p) => p.reparto).filter(Boolean) as string[]);
    return Array.from(set).sort();
  }, [profili]);

  const filtered = useMemo(() => {
    let list = profili;
    if (filterStato === "attivi") list = list.filter((p) => p.attivo);
    if (filterStato === "senzaAssunzione") list = list.filter(mancaDataAssunzione);
    if (filterStato === "cessati") list = list.filter((p) => !p.attivo);
    if (filterStato === "incomplete") list = list.filter((p) => datiMancanti(p, richiesti).length > 0);
    if (filterStato === "senzaCosto") list = list.filter((p) => mancanti.has(p.id));
    const controllo = controlli.find((x) => x.value === filterStato);
    if (controllo) list = list.filter(controllo.prova);
    if (filterReparto !== "tutti") list = list.filter((p) => p.reparto === filterReparto);
    if (filterAccesso !== "tutti" && utentiAzienda) {
      list = list.filter((p) => {
        const stato = accessoPiattaforma(p, utentiAzienda)?.stato;
        if (p.lavora_in_cantiere && !statiApp?.[p.id]) return false;
        const attivo = p.lavora_in_cantiere ? statiApp?.[p.id]?.stato === "attivo" : stato === "entra";
        return filterAccesso === "entra" ? attivo : !attivo;
      });
    }
    if (search) {
      const s = search.toLowerCase();
      list = list.filter((p) =>
        `${p.nome} ${p.cognome} ${p.email ?? ""} ${p.matricola ?? ""} ${p.mansione ?? ""}`.toLowerCase().includes(s)
      );
    }
    return list;
  }, [profili, search, filterStato, filterReparto, filterAccesso, utentiAzienda, statiApp, mancanti, richiesti, controlli]);

  const gestisceApp = !!permissions.isAdmin && canEdit;
  /** Chi lavora in cantiere e l'app non l'ha mai avuta. Senza operaio collegato il link non si può fare. */
  const daDareApp = useMemo(() => (gestisceApp ? profili.filter((p) => p.attivo && p.employee_id && statiApp?.[p.id]?.stato === "mai_dato") : []), [gestisceApp, profili, statiApp]);
  const senzaCantiere = useMemo(() => profili.filter((p) => p.attivo && !p.lavora_in_cantiere && accessoPiattaforma(p, utentiAzienda)?.stato === "nessuno").length, [profili, utentiAzienda]);

  const kpis = useMemo(() => ({
    totali: profili.length,
    attivi: profili.filter((p) => p.attivo).length,
    senzaAssunzione: profili.filter(mancaDataAssunzione).length,
    incomplete: profili.filter((p) => datiMancanti(p, richiesti).length > 0).length,
    cessati: profili.filter((p) => !p.attivo).length,
    entrano: utentiAzienda
      ? profili.filter((p) => p.attivo && (p.lavora_in_cantiere ? statiApp?.[p.id]?.stato === "attivo" : accessoPiattaforma(p, utentiAzienda)?.stato === "entra")).length
      : null,
  }), [profili, utentiAzienda, statiApp, richiesti]);
  const filterKey = JSON.stringify([search, filterStato, filterReparto, filterAccesso]);
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (value: number) => setPaging({ key: filterKey, page: value });
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PER_PAGINA) - 1));

  const dati: DatiTabellaProfili = {
    richiesti,
    scadenze: scadCounts,
    utenti: utentiAzienda,
    app: statiApp,
    costi: vedeCosti ? { perPersona: costi, mancanti, puoScrivere: canEdit } : undefined,
  };
  const whatsapp = useWhatsAppPersone(companyId, gestisceWa);
  if (gestisceWa) dati.whatsapp = { perPersona: whatsapp.data?.perProfilo, completo: whatsapp.data?.completo, inCarico: whatsapp.isLoading };
  const colonne = useColonneProfili(dati, profili);
  const visible = colonne.ordina(filtered).slice(currentPage * PER_PAGINA, (currentPage + 1) * PER_PAGINA);

  const handleNew = () => { if (!canEdit) return; setSuCosto(false); setSelectedProfilo(null); setSheetOpen(true); };
  const handleEdit = (p: HrProfilo) => { setSuCosto(false); setSelectedProfilo(p); setSheetOpen(true); };
  const apriCosto = (p: HrProfilo) => { setSuCosto(true); setSelectedProfilo(p); setSheetOpen(true); };
  const apriWhatsApp = (p: HrProfilo | null) => { setWaProfilo(p); setWaOpen(true); };

  const importa = canEdit && permissions.isAdmin && !!companyId;
  const controlla = !permissions.isLoading && !!permissions.canViewPersone;
  // I comandi che si usano ogni tanto, in un menu solo: l'elenco e la ricerca restano su una riga.
  const altro = (importa || gestisceWa || controlla) && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="tap-compact h-9 w-9 shrink-0" aria-label={t("Altre azioni")}><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {importa && <DropdownMenuItem onSelect={() => setContrattiOpen(true)}><FileUp className="mr-2 h-4 w-4" aria-hidden="true" />{t("Importa contratti")}</DropdownMenuItem>}
        {gestisceWa && <DropdownMenuItem onSelect={() => apriWhatsApp(null)}><MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />{t("WhatsApp operativo")}</DropdownMenuItem>}
        {controlla && <DropdownMenuItem onSelect={() => setControlloOpen(true)}><Users className="mr-2 h-4 w-4" aria-hidden="true" />{t("Controlla anagrafiche")}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4 max-sm:space-y-3">
      {errorScadenze && <HrQueryError label={t("Badge scadenze non disponibili")} onRetry={retryScadenze} />}
      {/* KPI — mobile no: il numero di persone sta nel bottone «Mostra» dei filtri. */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3 max-sm:hidden">
        <Card>
          <CardContent className="p-2 sm:p-4 flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-muted shrink-0"><Users className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" /></div>
            <div><p className="text-xl sm:text-2xl font-bold">{kpis.totali}</p><p className="text-xs text-muted-foreground">{t("Totali")}</p></div>
          </CardContent>
        </Card>
        <Card className="border-emerald-200">
          <CardContent className="p-2 sm:p-4 flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-muted shrink-0"><UserCheck className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" /></div>
            <div><p className="text-xl sm:text-2xl font-bold">{kpis.attivi}</p><p className="text-xs text-muted-foreground">{t("Attivi")}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-2 sm:p-4 flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-muted shrink-0"><UserX className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" /></div>
            <div><p className="text-xl sm:text-2xl font-bold">{kpis.cessati}</p><p className="text-xs text-muted-foreground">{t("Cessati")}</p></div>
          </CardContent>
        </Card>
        {/* Una scheda del personale non è un accesso: qui si vede quante
            persone attive entrano davvero nel gestionale. */}
        <Card>
          <CardContent className="p-2 sm:p-4 flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-muted shrink-0"><KeyRound className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xl sm:text-2xl font-bold">{kpis.entrano ?? "—"}</p>
                {daDareApp.length > 0 && <Button size="sm" variant="outline" className="h-7 min-w-0 px-2 text-xs" onClick={() => setAppOpen(true)}>
                  <span className="truncate">{t("Dai l'app ({n})", { n: daDareApp.length })}</span>
                </Button>}
              </div>
              <p className="truncate text-xs text-muted-foreground">{t("Entrano nel gestionale")}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Mobile: ricerca, filtri e «+» su una riga (dopo il primo blocco del
          desktop: da primo figlio nascosto lo sposterebbe). */}
      <div className="flex items-center gap-2 sm:hidden max-sm:!mt-0">
        <CercaConFiltri
          className="min-w-0 flex-1"
          valore={search}
          onCambia={setSearch}
          filtriAttivi={nFiltriMobile}
          onApriFiltri={() => setFiltriMobileAperti(true)}
        />
        {altro}
        <Button disabled={!canEdit} size="icon" onClick={handleNew} aria-label={t("Nuovo profilo")} className="tap-compact h-9 w-9 shrink-0">
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-2 max-sm:hidden">
        <div className="flex min-w-0 flex-1 gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder={t("Cerca nome, email, matricola...")} className="pl-9 h-9 w-full" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={filterStato} onValueChange={(v) => setFilterStato(v as typeof filterStato)}>
            <SelectTrigger className="w-[170px] shrink-0 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti")}</SelectItem>
              <SelectItem value="attivi">{t("Attivi")}</SelectItem>
              <SelectItem value="incomplete">{t("Schede incomplete")} ({kpis.incomplete})</SelectItem>
              <SelectItem value="senzaAssunzione">{t("Senza data di assunzione")}</SelectItem>
              {vedeCosti && <SelectItem value="senzaCosto">{t("Senza costo orario")}</SelectItem>}
              {controlliVisibili.map((x) => <SelectItem key={x.value} value={x.value}>{x.label} ({x.n})</SelectItem>)}
              <SelectItem value="cessati">{t("Cessati")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterAccesso} onValueChange={(v) => setFilterAccesso(v as typeof filterAccesso)}>
            <SelectTrigger className="w-[150px] shrink-0 h-9" aria-label={t("Accesso al gestionale")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Accesso: tutti")}</SelectItem>
              <SelectItem value="entra">{t("Entra nel gestionale")}</SelectItem>
              <SelectItem value="senza">{t("Senza accesso")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {reparti.length > 0 && (
            <Select value={filterReparto} onValueChange={setFilterReparto}>
              <SelectTrigger className="h-9 w-[140px]" aria-label={t("Reparto")}><SelectValue placeholder={t("Reparto")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti i reparti")}</SelectItem>
                {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <SceltaColonne colonne={colonne.scelta} compatto />
          {altro}
          <Button disabled={!canEdit} size="sm" onClick={handleNew} className="h-9 shrink-0 gap-1">
            <Plus className="h-4 w-4" />{t("Nuovo Profilo")}
          </Button>
        </div>
      </div>

      {/* Quello che si compila in fila compare solo a chi ha scelto il filtro di chi ce l'ha da
          compilare; con gli altri filtri la riga non c'è. */}
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {filterStato === "senzaCosto" && <PersoneSenzaCosto />}
        {(filterStato === "incomplete" || filterStato === "senzaAssunzione") && <DatiConsulente conCellulare={filterStato === "incomplete" && richiesti.includes("telefono")} />}
        {filterStato === "senzaOrario" && <AssegnaOrario />}
        {filterStato === "incomplete" && canEdit && regolaDati.disponibile && (
          <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => setRichiestiOpen(true)}>{t("Scegli i dati richiesti")}</Button>
        )}
        {/* Sul telefono i riquadri in alto non ci sono: «Dai l'app» sta col filtro di chi non entra. */}
        {filterAccesso === "senza" && daDareApp.length > 0 && <Button size="sm" className="h-8 gap-1.5 px-2.5 text-xs sm:hidden" onClick={() => setAppOpen(true)}>
          <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />{t("Dai l'app ({n})", { n: daDareApp.length })}
        </Button>}
      </div>

      {/* List */}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">{t("Caricamento...")}</div>
      ) : isError ? <HrQueryError label={t("Profili non disponibili")} onRetry={refetch} /> : filtered.length === 0 ? (
        <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none"><CardContent className="py-12 text-center text-muted-foreground max-sm:p-0 max-sm:text-left max-sm:text-xs">{t("Nessun profilo trovato.")}</CardContent></Card>
      ) : (
        <>
          <div className="divide-y divide-border overflow-hidden rounded-lg border bg-card sm:hidden">
            {visible.map((p) => (
              <ProfiloRigaMobile key={p.id} profilo={p} scad={scadCounts?.get(p.id)} onClick={() => handleEdit(p)} utenti={utentiAzienda} app={statiApp?.[p.id]} />
            ))}
          </div>
          <div className="max-sm:hidden">
            <TabellaProfili righe={visible} dati={dati} colonne={colonne} onApri={handleEdit} onCosto={apriCosto} onWhatsApp={apriWhatsApp} />
          </div>
        </>
      )}
      {!isError && <HrPager total={filtered.length} page={currentPage} pageSize={PER_PAGINA} onPage={setPage} />}

      {companyId && canEdit && permissions.isAdmin && <ImportaContrattiDialog key={`contratti-${companyId}`} companyId={companyId} open={contrattiOpen} onOpenChange={setContrattiOpen} />}
      <HrProfiloSheet open={sheetOpen || !!profiloDiretto} onOpenChange={open => {
        setSheetOpen(open);
        if (!open) rimuoviProfiloIniziale?.();
      }} profilo={sheetOpen ? selectedProfilo : profiloDiretto ?? null} allProfili={profili} onApriProfilo={handleEdit} apriSuCosto={sheetOpen && suCosto} />
      {gestisceWa && <PannelloWhatsApp key={`whatsapp-${companyId}`} azienda={companyId} aperto={waOpen} onAperto={setWaOpen}
        profilo={waProfilo} persona={waProfilo ? whatsapp.data?.perProfilo.get(waProfilo.id) : undefined} profili={profili} apriScheda={handleEdit} />}

      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={nFiltriMobile}
        onAzzera={() => { setFilterStato("tutti"); setFilterReparto("tutti"); setFilterAccesso("tutti"); }}
        risultati={filtered.length}
      >
        <PilloleFiltro<typeof filterStato>
          titolo={t("Stato")}
          valore={filterStato}
          onScegli={setFilterStato}
          scelte={[
            { value: "tutti", label: "Tutti", n: kpis.totali },
            { value: "attivi", label: "Attivi", n: kpis.attivi },
            { value: "incomplete", label: t("Schede incomplete"), n: kpis.incomplete },
            { value: "senzaAssunzione", label: t("Senza data di assunzione"), n: kpis.senzaAssunzione },
            ...(vedeCosti ? [{ value: "senzaCosto" as const, label: t("Senza costo orario"), n: mancanti.size }] : []),
            ...controlliVisibili.map(({ value, label, n }) => ({ value, label, n })),
            { value: "cessati", label: "Cessati", n: kpis.cessati },
          ]}
        />
        <PilloleFiltro<typeof filterAccesso>
          titolo={t("Accesso al gestionale")}
          valore={filterAccesso}
          onScegli={setFilterAccesso}
          scelte={[
            { value: "tutti", label: "Tutti" },
            { value: "entra", label: "Entra", n: kpis.entrano ?? undefined },
            { value: "senza", label: "Senza accesso" },
          ]}
        />
        {reparti.length > 0 && (
          <PilloleFiltro
            titolo={t("Reparto")}
            valore={filterReparto}
            onScegli={setFilterReparto}
            scelte={[{ value: "tutti", label: "Tutti" }, ...reparti.map((r) => ({ value: r, label: r }))]}
          />
        )}
      </PannelloFiltri>
      {appOpen && <DaiAppDialog altre={senzaCantiere} onClose={() => setAppOpen(false)}
        persone={daDareApp.map((p) => ({ id: p.id, employee_id: p.employee_id!, nome: nomePersona(p), mansione: p.mansione, telefono: p.telefono, updated_at: p.updated_at }))} />}
      <DatiRichiestiDialog aperto={richiestiOpen} onAperto={setRichiestiOpen} regola={regolaDati} />
      {controlloOpen && <Suspense fallback={<p role="status">{t("Preparazione controllo anagrafiche…")}</p>}><HrAnagraficheControllo onClose={() => setControlloOpen(false)} /></Suspense>}
    </div>
  );
}

/**
 * Mobile: una riga da ~52px (avatar, nome, mansione e reparto; documenti
 * scaduti o in scadenza a destra), senza badge, email e telefono.
 */
function ProfiloRigaMobile({ profilo: p, scad, onClick, utenti, app }: { app?: AccessoOperaio; profilo: HrProfilo; scad?: ScadCount; onClick: () => void; utenti: UtenteDiAzienda[] | null | undefined }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={`tap-compact flex w-full items-center gap-2.5 px-3 py-2.5 text-left active:bg-muted ${!p.attivo ? "opacity-60" : ""}`}
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
        style={{ backgroundColor: p.colore_avatar || "hsl(var(--primary))" }}
      >
        {p.nome?.[0]}{p.cognome?.[0]}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-[13px] font-semibold leading-tight">
          {p.nome} {p.cognome}
          {p.lavora_in_cantiere ? <StatoAppOperaio accesso={app} /> : accessoPiattaforma(p, utenti)?.stato === "entra" && (
            <KeyRound className="h-3 w-3 shrink-0 text-emerald-600" aria-label={t("Entra nel gestionale")} />
          )}
        </div>
        <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">
          {[p.mansione, p.reparto, !p.attivo ? "Cessato" : null].filter(Boolean).join(" · ") || (CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto)}
        </p>
      </div>
      {scad && scad.scaduti > 0 ? (
        <span className="shrink-0 text-[11px] font-medium text-red-600">{scad.scaduti === 1 ? t("1 scaduto") : t("{n} scaduti", { n: scad.scaduti })}</span>
      ) : scad && scad.inScadenza > 0 ? (
        <span className="shrink-0 text-[11px] font-medium text-amber-600">{t("{inScadenza} in scadenza", { inScadenza: String(scad.inScadenza ?? "") })}</span>
      ) : null}
    </button>
  );
}
