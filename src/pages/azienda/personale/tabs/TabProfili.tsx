import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import type { VoceAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { costiSchedaPersona, tariffePersonaleVisibili } from "@/lib/authorization/consultazioniAccess";
import { PannelloWhatsApp, useWhatsAppPersone } from "@/components/hr/WhatsAppPersonaleElenco";
import { TabellaProfili, useColonneProfili, type DatiTabellaProfili } from "@/components/hr/TabellaProfili";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useCostiOrariPersone } from "@/hooks/useCostiOrariPersone";
import { AvatarPersona } from "@/components/hr/AvatarPersona";
import { useAttesiOggi } from "@/hooks/useAttesiOggi";
import { statoBreve, type PersonaOggi } from "@/lib/personale/attesiOggi";
import { oggiRoma, usePersoneSenzaCosto, useSquadre } from "@/hooks/useOperai";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { documentiMancanti } from "@/lib/personale/documentiRichiesti";
import { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { contrattoInScadenza, contrattoSenzaFine, saldoSottoZero, senzaOrario } from "@/lib/personale/regolePersonale";
import { DatiRichiestiDialog } from "@/components/hr/DatiRichiestiDialog";
import { mancaDataAssunzione } from "@/lib/personale/hrAnagraficheControllo";
import { useStatiAppOperai, StatoAppOperaio, type AccessoOperaio } from "@/components/manodopera/AccessoAppOperaio";
import { lazy, Suspense, useState, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useHrScadenzeCounts, useHrTipiDocumento } from "@/hooks/useHrDocumenti";
import type { HrProfilo } from "@/types/hr";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DaiAppDialog } from "@/components/manodopera/DaiAppDialog";
import { nomePersona } from "@/lib/personale/datiConsulente";
import { FileUp, Search, Phone, Smartphone, Users, KeyRound, MessageCircle } from "lucide-react";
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

const FILTRI = ["tutti", "attivi", "cessati", "senzaAssunzione", "senzaCosto", "incomplete", "senzaDocumenti", "contratti", "contrattiSenzaFine", "saldi", "senzaOrario", "senzaSede"] as const;
type FiltroStato = (typeof FILTRI)[number];

/** Ricerca e filtri, ricordati nella voce di cronologia dell'elenco. */
interface StatoElenco { paging: { key: string; page: number }; search: string; stato: FiltroStato; accesso: "tutti" | "entra" | "senza"; reparto: string }

const FILTRO = "h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs";

export function TabProfili({ profiloIniziale, rimuoviProfiloIniziale, filtroIniziale }: {
  filtroIniziale?: string | null;
  profiloIniziale?: string | null;
  rimuoviProfiloIniziale?: () => void;
} = {}) {
  const t = useT();
  const navigate = useNavigate();
  const luogo = useLocation();
  // Tornando dalla pagina di una persona l'elenco si ritrova com'era: ricerca, filtri e pagina.
  const prima = (luogo.state as { elencoPersone?: StatoElenco } | null)?.elencoPersone;
  const { data: profili = [], isLoading, isError, refetch } = useAllHrProfili();
  const { data: scadCounts, isError: errorScadenze, refetch: retryScadenze } = useHrScadenzeCounts();
  const { data: tipiDocumento } = useHrTipiDocumento();
  const permissions = usePermissions();
  /* Chi entra nel gestionale e chi è solo una scheda: l'elenco dello staff è
     la stessa fonte usata ovunque per «chi è un utente dell'azienda». */
  const companyId = useEffectiveCompanyId();
  const { data: utentiAzienda } = useCompanyStaffUsers(companyId);
  const statiApp = useStatiAppOperai().data;
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditPersone);
  const [paging, setPaging] = useState(prima?.paging ?? { key: "", page: 0 });
  const [search, setSearch] = useState(prima?.search ?? "");
  const [contrattiOpen, setContrattiOpen] = useState(false);
  const [statoScelto, setFilterStato] = useState<FiltroStato>(() => prima?.stato ?? FILTRI.find((f) => f === filtroIniziale) ?? "attivi");
  const [filterAccesso, setFilterAccesso] = useState<"tutti" | "entra" | "senza">(prima?.accesso ?? "tutti");
  const [filterReparto, setFilterReparto] = useState<string>(prima?.reparto ?? "tutti");
  const [selectedProfilo, setSelectedProfilo] = useState<HrProfilo | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [suCosto, setSuCosto] = useState(false);
  const [controlloOpen, setControlloOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [waProfilo, setWaProfilo] = useState<HrProfilo | null>(null);

  const { persone: oggiTutti } = useAttesiOggi();
  const oggi = useMemo(() => new Map(oggiTutti.map((p) => [p.id, p])), [oggiTutti]);
  const elencoSquadre = useSquadre(!permissions.isLoading && !!permissions.canViewPersone).data;
  const squadre = useMemo(() => {
    const m = new Map<string, { nome: string; colore: string | null }[]>();
    for (const s of elencoSquadre ?? []) for (const id of new Set([...(s.responsabile ? [s.responsabile.id] : []), ...s.componenti.map((c) => c.id)])) m.set(id, [...(m.get(id) ?? []), { nome: s.nome, colore: s.colore }]);
    return m;
  }, [elencoSquadre]);

  const vedeCosti = !!permissions.canViewPersone && tariffePersonaleVisibili(permissions);
  const vedeSchedeCosto = vedeCosti && costiSchedaPersona(permissions).canViewCosts;
  const filterStato = statoScelto === "senzaCosto" && !vedeSchedeCosto ? "attivi" : statoScelto;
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
      // Chi non ha nessun documento non è nell'elenco letto: gli mancano tutti.
      { value: "senzaDocumenti" as const, label: t("Senza documenti obbligatori"), prova: (p: HrProfilo) => !!tipiDocumento && documentiMancanti(p, tipiDocumento.get(p.id) ?? new Set(), richiesti).length > 0 },
      { value: "contratti" as const, label: t("Contratti in scadenza"), prova: (p: HrProfilo) => contrattoInScadenza(p, oggi, preavviso) },
      { value: "contrattiSenzaFine" as const, label: t("Contratti a termine senza la data di fine"), prova: contrattoSenzaFine },
      { value: "saldi" as const, label: t("Ferie, permessi o ROL sotto zero"), prova: saldoSottoZero },
      { value: "senzaOrario" as const, label: t("Senza orario di lavoro"), prova: senzaOrario },
      { value: "senzaSede" as const, label: t("Senza sede"), prova: (p: HrProfilo) => !!p.attivo && !p.sede_id },
    ];
    return c.map((x) => ({ ...x, n: profili.filter(x.prova).length }));
  }, [profili, preavviso, t, tipiDocumento, richiesti]);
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
        `${p.nome} ${p.cognome} ${p.email ?? ""} ${p.matricola ?? ""} ${p.mansione ?? ""} ${p.reparto ?? ""} ${squadre.get(p.id)?.map((x) => x.nome).join(" ") ?? ""}`.toLowerCase().includes(s)
      );
    }
    return list;
  }, [profili, search, filterStato, filterReparto, filterAccesso, utentiAzienda, statiApp, mancanti, richiesti, controlli, squadre]);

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

  const inFine = useMemo(() => new Set(profili.filter((p) => contrattoInScadenza(p, oggiRoma(), preavviso)).map((p) => p.id)), [profili, preavviso]);
  const dati: DatiTabellaProfili = {
    richiesti,
    scadenze: scadCounts,
    contratti: inFine,
    squadre,
    oggi,
    utenti: utentiAzienda,
    app: statiApp,
    costi: vedeCosti ? { perPersona: costi, mancanti, puoScrivere: canEdit && vedeSchedeCosto } : undefined,
  };
  const whatsapp = useWhatsAppPersone(companyId, gestisceWa);
  if (gestisceWa) dati.whatsapp = { perPersona: whatsapp.data?.perProfilo, completo: whatsapp.data?.completo, inCarico: whatsapp.isLoading };
  const colonne = useColonneProfili(dati, profili);
  const visible = colonne.ordina(filtered).slice(currentPage * PER_PAGINA, (currentPage + 1) * PER_PAGINA);

  const handleNew = () => { if (!canEdit) return; setSuCosto(false); setSelectedProfilo(null); setSheetOpen(true); };
  const handleEdit = (p: HrProfilo) => { setSuCosto(false); setSelectedProfilo(p); setSheetOpen(true); };
  /** Il clic su una persona apre la sua pagina; la scheda si apre da lì, o da qui sul costo. */
  const apriPagina = (p: HrProfilo) => {
    const elencoPersone: StatoElenco = { paging, search, stato: filterStato, accesso: filterAccesso, reparto: filterReparto };
    navigate(`${luogo.pathname}${luogo.search}`, { replace: true, state: { elencoPersone } });
    navigate(`/azienda/personale/persone/${p.id}`, { state: { daElenco: true, fila: colonne.ordina(filtered).map((x) => x.id) } });
  };
  const apriCosto = (p: HrProfilo) => { setSuCosto(true); setSelectedProfilo(p); setSheetOpen(true); };
  const apriWhatsApp = (p: HrProfilo | null) => { setWaProfilo(p); setWaOpen(true); };

  const importa = canEdit && permissions.isAdmin && !!companyId;
  const controlla = !permissions.isLoading && !!permissions.canViewPersone;
  const altre: VoceAltre[] = [
    ...(importa ? [{ etichetta: t("Importa contratti"), icona: FileUp, onSelect: () => setContrattiOpen(true) }] : []),
    ...(gestisceWa ? [{ etichetta: t("WhatsApp operativo"), icona: MessageCircle, onSelect: () => apriWhatsApp(null) }] : []),
    ...(controlla ? [{ etichetta: t("Controlla anagrafiche"), icona: Users, onSelect: () => setControlloOpen(true) }] : []),
  ];

  return (
    <div className="space-y-3">
      <ComandiPagina altre={altre} nuovo={{ etichetta: t("Nuova persona"), breve: t("Nuova"), onClick: handleNew, disabled: !canEdit }} />
      {errorScadenze && <HrQueryError label={t("Badge scadenze non disponibili")} onRetry={retryScadenze} />}
      {/* Telefono no: il numero di persone sta nel bottone «Mostra» dei filtri. */}
      <div className="max-sm:hidden">
        <OperationalSummary label={t("Riepilogo")} title={t("Riepilogo")} icon={Users}
          destra={daDareApp.length > 0 ? <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setAppOpen(true)}>
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />{t("Dai l'app ({n})", { n: daDareApp.length })}
          </Button> : undefined}>
          <OperationalSummaryMetric tone="blue" label={t("Totali")} value={kpis.totali} isLoading={isLoading} active={filterStato === "tutti"} onClick={() => setFilterStato("tutti")} />
          <OperationalSummaryMetric tone="blue" label={t("Attivi")} value={kpis.attivi} isLoading={isLoading} active={filterStato === "attivi"} onClick={() => setFilterStato("attivi")} />
          <OperationalSummaryMetric tone="blue" label={t("Cessati")} value={kpis.cessati} isLoading={isLoading} active={filterStato === "cessati"} onClick={() => setFilterStato("cessati")} />
          {/* Una scheda del personale non è un accesso: qui si vede quante persone attive entrano davvero. */}
          <OperationalSummaryMetric tone="blue" label={t("Entrano nel gestionale")} value={kpis.entrano ?? "—"} isLoading={isLoading} active={filterAccesso === "entra"} onClick={() => setFilterAccesso(filterAccesso === "entra" ? "tutti" : "entra")} />
          <OperationalSummaryMetric tone="orange" label={t("Schede incomplete")} value={kpis.incomplete} isLoading={isLoading} active={filterStato === "incomplete"} onClick={() => setFilterStato("incomplete")} />
        </OperationalSummary>
      </div>

      <div className="sm:hidden">
        <CercaConFiltri valore={search} onCambia={setSearch} filtriAttivi={nFiltriMobile} onApriFiltri={() => setFiltriMobileAperti(true)} />
      </div>
      <BarraElenco className="max-sm:hidden" label={t("Filtri")} destra={<SceltaColonne colonne={colonne.scelta} compatto />}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder={t("Cerca nome, mansione, squadra…")} aria-label={t("Cerca nome, mansione, squadra…")} className="h-8 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={filterStato} onValueChange={(v) => setFilterStato(v as typeof filterStato)}>
          <SelectTrigger className={FILTRO} aria-label={t("Stato")}><SelectValue /></SelectTrigger>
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
          <SelectTrigger className={FILTRO} aria-label={t("Accesso al gestionale")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">{t("Accesso: tutti")}</SelectItem>
            <SelectItem value="entra">{t("Entra nel gestionale")}</SelectItem>
            <SelectItem value="senza">{t("Senza accesso")}</SelectItem>
          </SelectContent>
        </Select>
        {reparti.length > 0 && (
          <Select value={filterReparto} onValueChange={setFilterReparto}>
            <SelectTrigger className={FILTRO} aria-label={t("Reparto")}><SelectValue placeholder={t("Reparto")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti i reparti")}</SelectItem>
              {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </BarraElenco>

      {/* Quello che si compila in fila compare solo a chi ha scelto il filtro di chi ce l'ha da
          compilare; con gli altri filtri la riga non c'è. */}
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {filterStato === "senzaCosto" && <PersoneSenzaCosto />}
        {(filterStato === "incomplete" || filterStato === "senzaAssunzione") && <DatiConsulente conCellulare={filterStato === "incomplete" && richiesti.includes("telefono")} />}
        {filterStato === "senzaOrario" && <AssegnaOrario />}
        {(filterStato === "incomplete" || filterStato === "senzaDocumenti") && canEdit && regolaDati.disponibile && (
          <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => setRichiestiOpen(true)}>{t("Scegli dati e documenti richiesti")}</Button>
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
          <div className="elenco-telefono divide-y divide-border overflow-hidden rounded-lg border bg-card sm:hidden">
            {visible.map((p) => (
              <ProfiloRigaMobile key={p.id} profilo={p} scad={scadCounts?.get(p.id)} onClick={() => apriPagina(p)} utenti={utentiAzienda} app={statiApp?.[p.id]} oggi={oggi.get(p.id)} />
            ))}
          </div>
          <div className="max-sm:hidden">
            <TabellaProfili righe={visible} dati={dati} colonne={colonne} onApri={apriPagina} onCosto={apriCosto} onWhatsApp={apriWhatsApp} />
          </div>
        </>
      )}
      {!isError && <HrPager total={filtered.length} page={currentPage} pageSize={PER_PAGINA} onPage={setPage} />}

      {companyId && canEdit && permissions.isAdmin && <ImportaContrattiDialog key={`contratti-${companyId}`} companyId={companyId} open={contrattiOpen} onOpenChange={setContrattiOpen} />}
      <HrProfiloSheet open={sheetOpen || !!profiloDiretto} onOpenChange={open => {
        setSheetOpen(open);
        if (!open) rimuoviProfiloIniziale?.();
      }} profilo={sheetOpen ? selectedProfilo : profiloDiretto ?? null} allProfili={profili} onApriProfilo={handleEdit} onCreata={(id) => navigate(`/azienda/personale/persone/${id}`, { state: { daElenco: true } })} apriSuCosto={vedeSchedeCosto && sheetOpen && suCosto} oggi={oggi.get((sheetOpen ? selectedProfilo : profiloDiretto)?.id ?? "")} />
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
            ...(vedeSchedeCosto ? [{ value: "senzaCosto" as const, label: t("Senza costo orario"), n: mancanti.size }] : []),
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

/** Telefono: chi è, che cosa fa e se oggi c'è; a destra le scadenze e la chiamata. */
function ProfiloRigaMobile({ profilo: p, scad, onClick, utenti, app, oggi }: { app?: AccessoOperaio; oggi?: PersonaOggi; profilo: HrProfilo; scad?: ScadCount; onClick: () => void; utenti: UtenteDiAzienda[] | null | undefined }) {
  const t = useT();
  return (
    <div className={`flex items-center ${!p.attivo ? "opacity-60" : ""}`}>
      <button type="button" onClick={onClick} className="tap-compact flex min-h-14 min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left active:bg-muted">
        <AvatarPersona nome={p.nome} cognome={p.cognome} colore={p.colore_avatar} foto={p.foto_url} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold leading-tight">
            {p.nome} {p.cognome}
            {p.lavora_in_cantiere ? !scad?.scaduti && !scad?.inScadenza && <StatoAppOperaio accesso={app} /> : accessoPiattaforma(p, utenti)?.stato === "entra" && (
              <KeyRound className="h-3 w-3 shrink-0 text-emerald-600" aria-label={t("Entra nel gestionale")} />
            )}
          </span>
          <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground">
            {oggi && <span className={oggi.gruppo === "manca" ? "font-medium text-orange-700 dark:text-orange-300" : "font-medium text-foreground"}>{t(statoBreve(oggi))} · </span>}
            {[p.mansione, p.reparto, !p.attivo ? t("Cessato") : null].filter(Boolean).join(" · ") || t(CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto)}
          </span>
        </span>
        {scad && scad.scaduti > 0 ? (
          <span className="shrink-0 text-[11px] font-medium text-red-700 dark:text-red-300">{scad.scaduti === 1 ? t("1 scaduto") : t("{n} scaduti", { n: scad.scaduti })}</span>
        ) : scad && scad.inScadenza > 0 ? (
          <span className="shrink-0 text-[11px] font-medium text-orange-700 dark:text-orange-300">{t("{inScadenza} in scadenza", { inScadenza: String(scad.inScadenza) })}</span>
        ) : null}
      </button>
      {p.telefono ? <a href={`tel:${p.telefono.replace(/[^\d+]/g, "")}`} aria-label={t("Chiama {nome}", { nome: nomePersona(p) })} className="flex h-11 w-12 shrink-0 items-center justify-center text-[color:var(--blu)] dark:text-white"><Phone className="h-4 w-4" aria-hidden="true" /></a>
        : <span className="w-3 shrink-0" />}
    </div>
  );
}
