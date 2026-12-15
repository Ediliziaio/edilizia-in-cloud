import { LinkWhatsAppPersonale } from "@/components/hr/LinkWhatsAppPersonale";
import { VerificaWhatsApp } from "@/components/hr/WhatsAppPersonale";
import { mancaDataAssunzione } from "@/lib/personale/hrAnagraficheControllo";
import { useStatiAppOperai, StatoAppOperaio, type AccessoOperaio } from "@/components/manodopera/AccessoAppOperaio";
import { lazy, Suspense, useState, useMemo } from "react";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useHrScadenzeCounts } from "@/hooks/useHrDocumenti";
import type { HrProfilo } from "@/types/hr";
import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileUp, Plus, Search, Users, UserCheck, UserX, Briefcase, Mail, Phone, AlertTriangle, KeyRound } from "lucide-react";
import { CercaConFiltri, PannelloFiltri, PilloleFiltro } from "@/components/mobile/FiltriMobile";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { HrPager } from "@/components/hr/HrPager";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { accessoPiattaforma, ETICHETTA_ACCESSO, type EsitoAccesso, type StatoAccesso, type UtenteDiAzienda } from "@/lib/hr/accessoPiattaforma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ImportaContrattiDialog } from "./ImportaContrattiDialog";
import { PersoneSenzaCosto } from "@/components/hr/PersoneSenzaCosto";

type ScadCount = { scaduti: number; inScadenza: number };
const HrAnagraficheControllo = lazy(() => import("@/components/personale/HrAnagraficheControllo").then(module => ({ default: module.HrAnagraficheControllo })));

const CONTRATTO_LABELS: Record<string, string> = {
  indeterminato: "Indeterminato",
  determinato: "Determinato",
  apprendistato: "Apprendistato",
  tirocinio: "Tirocinio",
  consulenza: "Consulenza",
  part_time: "Part Time",
  interinale: "Interinale",
  collaborazione: "Collaborazione",
  partita_iva: "P. IVA",
  stagionale: "Stagionale",
};

export function TabProfili({ profiloIniziale, rimuoviProfiloIniziale }: {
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
  const [filterStato, setFilterStato] = useState<"tutti" | "attivi" | "cessati" | "senzaAssunzione">("attivi");
  const [filterAccesso, setFilterAccesso] = useState<"tutti" | "entra" | "senza">("tutti");
  const [filterReparto, setFilterReparto] = useState<string>("tutti");
  const [selectedProfilo, setSelectedProfilo] = useState<HrProfilo | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [controlloOpen, setControlloOpen] = useState(false);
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
  }, [profili, search, filterStato, filterReparto, filterAccesso, utentiAzienda, statiApp]);

  const kpis = useMemo(() => ({
    totali: profili.length,
    attivi: profili.filter((p) => p.attivo).length,
    senzaAssunzione: profili.filter(mancaDataAssunzione).length,
    cessati: profili.filter((p) => !p.attivo).length,
    entrano: utentiAzienda
      ? profili.filter((p) => p.attivo && (p.lavora_in_cantiere ? statiApp?.[p.id]?.stato === "attivo" : accessoPiattaforma(p, utentiAzienda)?.stato === "entra")).length
      : null,
  }), [profili, utentiAzienda, statiApp]);
  const filterKey = JSON.stringify([search, filterStato, filterReparto, filterAccesso]);
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (value: number) => setPaging({ key: filterKey, page: value });
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 20) - 1));
  const visible = filtered.slice(currentPage * 20, (currentPage + 1) * 20);

  const handleNew = () => { if (!canEdit) return; setSelectedProfilo(null); setSheetOpen(true); };
  const handleEdit = (p: HrProfilo) => { setSelectedProfilo(p); setSheetOpen(true); };

  return (
    <div className="space-y-4 max-sm:space-y-3">
      <LinkWhatsAppPersonale hr />
      {companyId && permissions.isAdmin && canEdit && <VerificaWhatsApp key={companyId} azienda={companyId} profili={profili} apri={handleEdit} />}
      {errorScadenze && <HrQueryError label={t("Badge scadenze non disponibili")} onRetry={retryScadenze} />}
      {companyId && <PersoneSenzaCosto key={companyId} />}
      {!permissions.isLoading && permissions.canViewPersone && <div className="flex justify-end">
        <Button variant="outline" className="min-h-11 gap-2" onClick={() => setControlloOpen(true)}><Users className="size-4" aria-hidden="true" />{t("Controlla anagrafiche")}</Button>
      </div>}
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
            <div>
              <p className="text-xl sm:text-2xl font-bold">{kpis.entrano ?? "—"}</p>
              <p className="text-xs text-muted-foreground">{t("Entrano nel gestionale")}</p>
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
        <Button disabled={!canEdit} size="icon" onClick={handleNew} aria-label={t("Nuovo profilo")} className="tap-compact h-9 w-9 shrink-0">
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 max-sm:hidden">
        <div className="flex gap-2 flex-1">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder={t("Cerca nome, email, matricola...")} className="pl-9 h-9 w-full" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={filterStato} onValueChange={(v) => setFilterStato(v as typeof filterStato)}>
            <SelectTrigger className="w-[110px] shrink-0 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti")}</SelectItem>
              <SelectItem value="attivi">{t("Attivi")}</SelectItem>
              <SelectItem value="senzaAssunzione">{t("Senza data di assunzione")}</SelectItem>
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
        <div className="flex gap-2">
          {reparti.length > 0 && (
            <Select value={filterReparto} onValueChange={setFilterReparto}>
              <SelectTrigger className="flex-1 sm:w-[150px] h-9"><SelectValue placeholder={t("Reparto")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti i reparti")}</SelectItem>
                {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {canEdit && permissions.isAdmin && companyId && (
            <Button size="sm" variant="outline" onClick={() => setContrattiOpen(true)} className="shrink-0">
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline ml-1">Importa contratti</span>
            </Button>
          )}
          <Button disabled={!canEdit} size="sm" onClick={handleNew} className="shrink-0">
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline ml-1">{t("Nuovo Profilo")}</span>
          </Button>
        </div>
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
          <div className="space-y-2 max-sm:hidden">
            {visible.map((p) => (
              <ProfiloRow key={p.id} profilo={p} scad={scadCounts?.get(p.id)} onClick={() => handleEdit(p)} utenti={utentiAzienda} app={statiApp?.[p.id]} />
            ))}
          </div>
        </>
      )}
      {!isError && <HrPager total={filtered.length} page={currentPage} onPage={setPage} />}

      {companyId && canEdit && permissions.isAdmin && <ImportaContrattiDialog key={companyId} companyId={companyId} open={contrattiOpen} onOpenChange={setContrattiOpen} />}
      <HrProfiloSheet open={sheetOpen || !!profiloDiretto} onOpenChange={open => {
        setSheetOpen(open);
        if (!open) rimuoviProfiloIniziale?.();
      }} profilo={sheetOpen ? selectedProfilo : profiloDiretto ?? null} allProfili={profili} onApriProfilo={handleEdit} />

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
            { value: "senzaAssunzione", label: t("Senza data di assunzione"), n: kpis.senzaAssunzione },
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
      {controlloOpen && <Suspense fallback={<p role="status">{t("Preparazione controllo anagrafiche…")}</p>}><HrAnagraficheControllo onClose={() => setControlloOpen(false)} /></Suspense>}
    </div>
  );
}

/** Il colore dice la cosa giusta: verde entra, ambra c'è qualcosa da sistemare. */
const TONO_ACCESSO: Record<StatoAccesso, string> = {
  entra: "bg-emerald-100 text-emerald-700 border-emerald-200",
  da_collegare: "bg-amber-100 text-amber-700 border-amber-200",
  revocato: "bg-amber-100 text-amber-700 border-amber-200",
  nessuno: "bg-slate-100 text-slate-600 border-slate-200",
};

function BadgeAccesso({ esito, compatto }: { esito: EsitoAccesso | null; compatto?: boolean }) {
  // Senza l'elenco degli utenti non si sa: meglio niente di una risposta finta.
  if (!esito) return null;
  if (compatto && esito.stato === "nessuno") return null;
  return (
    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 gap-1 ${TONO_ACCESSO[esito.stato]}`}>
      <KeyRound className="h-3 w-3" />
      {ETICHETTA_ACCESSO[esito.stato]}
    </Badge>
  );
}

function ProfiloRow({ profilo: p, scad, onClick, utenti, app }: { app?: AccessoOperaio; profilo: HrProfilo; scad?: ScadCount; onClick: () => void; utenti: UtenteDiAzienda[] | null | undefined }) {
  const t = useT();
  return (
    <Card role="button" tabIndex={0} aria-label={t("Apri profilo di {nome} {cognome}", { nome: String(p.nome ?? ""), cognome: String(p.cognome ?? "") })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }} className={`cursor-pointer hover:shadow-md transition-shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${!p.attivo ? "opacity-60" : ""}`} onClick={onClick}>
      <CardContent className="p-3 flex items-center gap-3">
        {/* Avatar */}
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0"
          style={{ backgroundColor: p.colore_avatar || "hsl(var(--primary))" }}
        >
          {p.nome?.[0]}{p.cognome?.[0]}
        </div>

        {/* Main info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-sm">{p.nome} {p.cognome}</span>
            {p.matricola && <Badge variant="outline" className="text-xs font-mono">{p.matricola}</Badge>}
            {!p.attivo && <Badge variant="secondary" className="text-xs">{t("Cessato")}</Badge>}
            {p.lavora_in_cantiere ? <StatoAppOperaio accesso={app} /> : <BadgeAccesso esito={accessoPiattaforma(p, utenti)} />}
            {scad && scad.scaduti > 0 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-red-100 text-red-700 border-red-200 gap-1">
                <AlertTriangle className="h-3 w-3" />{scad.scaduti === 1 ? t("1 scaduto") : t("{n} scaduti", { n: scad.scaduti })}
              </Badge>
            )}
            {scad && scad.inScadenza > 0 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-700 border-amber-200">{t("{inScadenza} in scadenza", { inScadenza: String(scad.inScadenza ?? "") })}</Badge>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5 flex-wrap">
            {p.mansione && <span className="flex items-center gap-1"><Briefcase className="h-3 w-3" />{p.mansione}</span>}
            {p.reparto && <span>· {p.reparto}</span>}
            {p.email && <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{p.email}</span>}
            {p.telefono && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{p.telefono}</span>}
          </div>
        </div>

        {/* Contract badge */}
        <Badge variant="outline" className="text-xs shrink-0">
          {CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto}
        </Badge>
      </CardContent>
    </Card>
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
        <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold leading-tight">
          {p.nome} {p.cognome}
          {p.lavora_in_cantiere ? <StatoAppOperaio accesso={app} /> : accessoPiattaforma(p, utenti)?.stato === "entra" && (
            <KeyRound className="h-3 w-3 shrink-0 text-emerald-600" aria-label={t("Entra nel gestionale")} />
          )}
        </p>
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
