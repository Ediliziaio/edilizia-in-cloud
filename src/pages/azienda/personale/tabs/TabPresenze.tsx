import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Download, HardHat, Table2, UsersRound, MoreHorizontal, Clock3, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DailyHoursPanel } from "@/components/personale/DailyHoursPanel";
import { PresenzeHrCalendar } from "@/components/personale/PresenzeHrCalendar";
import { oggiRoma } from "@/hooks/useOperai";
import { meseValido, spostaMese, giornoPresenzeValido, spostaGiornoPresenze } from "@/lib/personale/presenze";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PresenzeDownloadContext } from "@/components/personale/PresenzeDownloadContext";

const RegistraPresenzaDialog = lazy(() => import("@/components/personale/RegistraPresenzaDialog").then(module => ({ default: module.RegistraPresenzaDialog })));
const PresenzeAutomaticheDialog = lazy(() => import("@/components/personale/PresenzeAutomaticheDialog").then(module => ({ default: module.PresenzeAutomaticheDialog })));
const ChiudiMeseDialog = lazy(() => import("@/components/personale/ChiudiMeseDialog").then(module => ({ default: module.ChiudiMeseDialog })));
const HrMensileWorkspace = lazy(() => import("@/components/personale/HrMensileWorkspace").then(module => ({
  default: module.HrMensileWorkspace,
})));
const HrExportDialog = lazy(() => import("@/components/personale/HrExportDialog").then(module => ({ default: module.HrExportDialog })));
const HrAnagraficheControllo = lazy(() => import("@/components/personale/HrAnagraficheControllo").then(module => ({ default: module.HrAnagraficheControllo })));

export function TabPresenze() {
  const t = useT();
  const permissions = usePermissions();
  const regola = useRegolePersonale(useEffectiveCompanyId());
  const [automaticheOpen, setAutomaticheOpen] = useState(false);
  const profili = useAllHrProfili().data;
  const puoAutomatiche = regola.disponibile && !permissions.isLoading && !!permissions.canEditPersone && !permissions.solaLettura && !!profili;
  const [registrazioneOpen, setRegistrazioneOpen] = useState(false);
  const [modoRegistrazione, setModoRegistrazione] = useState<"presenza" | "assenza">("presenza");
  const [exportOpen, setExportOpen] = useState<string | null>(null);
  const [controlloOpen, setControlloOpen] = useState(false);
  const [downloadTarget, setDownloadTarget] = useState<HTMLDivElement | null>(null);
  const [params, setParams] = useSearchParams();
  const oggi = oggiRoma();
  const meseUrl = params.get("mese") ?? "";
  const mese = meseValido(meseUrl) ? meseUrl : oggi.slice(0, 7);
  const richiesta = params.get("vista_presenze");
  const vista = richiesta === "cantieri" || richiesta === "mensile" ? richiesta : "hr";
  const giornaliera = vista === "hr" && params.get("periodo_presenze") === "giorno";
  const giornoUrl = params.get("presenze_giorno") ?? "";
  const giorno = giornoPresenzeValido(giornoUrl) && giornoUrl.startsWith(mese) ? giornoUrl : (oggi.startsWith(mese) ? oggi : `${mese}-01`);
  const cambiaGiorno = (value: string) => {
    if (!giornoPresenzeValido(value)) return;
    const next = new URLSearchParams(params);
    next.set("presenze_giorno", value); next.set("mese", value.slice(0, 7));
    setParams(next, { replace: true });
  };
  const cambiaPeriodo = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("periodo_presenze", value); next.set("vista_presenze", "hr");
    next.set("presenze_giorno", giorno);
    setParams(next, { replace: true });
  };
  // Si chiude solo un mese finito: guardando quello in corso si propone il precedente.
  const puoChiudere = !permissions.isLoading && !!permissions.isAdmin && !permissions.solaLettura;
  const meseDaChiudere = mese < oggi.slice(0, 7) ? mese : spostaMese(oggi.slice(0, 7), -1);
  const chiudiUrl = params.get("chiudi_mese") ?? "";
  const chiusura = puoChiudere && meseValido(chiudiUrl) && chiudiUrl < oggi.slice(0, 7) ? chiudiUrl : null;
  const apriChiusura = (value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set("chiudi_mese", value); else next.delete("chiudi_mese");
    setParams(next, { replace: true });
  };
  const giornoOre = params.get("ore_giorno");
  const personaOre = params.get("ore_persona");
  const commessaOre = params.get("ore_commessa");
  const aggiorna = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key === "vista_presenze" || (key === "mese" && value !== mese)) {
      for (const campo of ["ore_giorno", "ore_persona", "ore_commessa"]) next.delete(campo);
    }
    setParams(next, { replace: true });
  };

  return (
    <PresenzeDownloadContext.Provider value={vista === "hr" ? null : downloadTarget}>
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight sm:text-xl">{t("Presenze")}</h2>
          <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{vista === "hr" ? t("Presenze e assenze consolidate") : vista === "cantieri" ? t("Ore attribuite alle commesse") : t("Ore per persona e giorno")}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {!permissions.isLoading && permissions.canEditPersone && !permissions.solaLettura && <Button className="min-h-11 gap-2" onClick={() => {setModoRegistrazione("presenza");setRegistrazioneOpen(true);}}><Plus aria-hidden="true" className="size-4" />{t("Registra presenza")}</Button>}
          {!permissions.isLoading && permissions.canEditPersone && !permissions.solaLettura && <Button variant="outline" className="min-h-11" onClick={() => {setModoRegistrazione("assenza");setRegistrazioneOpen(true);}}>{t("Ferie e permessi")}</Button>}
          {vista === "hr" && <Button variant="outline" className="min-h-11 gap-2" onClick={() => setExportOpen(mese)}><Download aria-hidden="true" className="size-4" />{t("Scarica")}</Button>}
          {puoChiudere && <Button variant="outline" className="min-h-11 gap-2" onClick={() => apriChiusura(meseDaChiudere)}><CalendarCheck aria-hidden="true" className="size-4" />{t("Chiudi il mese")}</Button>}
          <div ref={setDownloadTarget} />
          <DropdownMenu><DropdownMenuTrigger asChild><Button aria-label={t("Altro")} variant="ghost" className="min-h-11 gap-1.5"><MoreHorizontal aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{t("Altro")}</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {puoAutomatiche && <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setAutomaticheOpen(true)}><CalendarDays className="size-4" aria-hidden="true" />{t("Presenze di chi non timbra")}</DropdownMenuItem>}
              <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setExportOpen(mese)}><Download className="size-4" aria-hidden="true" />{t("Altri prospetti per consulente e ufficio")}</DropdownMenuItem>
              {!permissions.isLoading && permissions.canViewPersone && <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setControlloOpen(true)}><UsersRound className="size-4" aria-hidden="true" />{t("Controlla anagrafiche")}</DropdownMenuItem>}
              <DropdownMenuItem asChild className="min-h-11 gap-2"><Link to="/azienda/personale?tab=timbrature"><Clock3 className="size-4" aria-hidden="true" />{t("Apri timbrature")}</Link></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1 sm:w-auto sm:gap-2">
          <div className="flex rounded-lg bg-slate-100 p-1" role="group" aria-label={t("Periodo")}>
            <Button size="sm" variant={giornaliera ? "secondary" : "ghost"} aria-pressed={giornaliera} onClick={() => cambiaPeriodo("giorno")}>{t("Giorno")}</Button>
            <Button size="sm" variant={!giornaliera ? "secondary" : "ghost"} aria-pressed={!giornaliera} onClick={() => cambiaPeriodo("mese")}>{t("Mese")}</Button>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-11 w-11 shrink-0"
            aria-label={t(giornaliera ? "Giorno precedente" : "Mese precedente")}
            onClick={() => giornaliera ? cambiaGiorno(spostaGiornoPresenze(giorno, -1)) : aggiorna("mese", spostaMese(mese, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <label className="sr-only" htmlFor="presenze-month">
            {t(giornaliera ? "Giorno delle presenze" : "Mese delle presenze")}
          </label>
          <Input
            id="presenze-month"
            type={giornaliera ? "date" : "month"}
            value={giornaliera ? giorno : mese}
            className="h-11 min-w-0 flex-1 border-0 bg-slate-50 font-medium sm:w-44 sm:flex-none"
            onChange={(e) => {
              if (giornaliera) cambiaGiorno(e.target.value);
              else if (meseValido(e.target.value)) aggiorna("mese", e.target.value);
            }}
          />
          <Button
            size="icon"
            variant="ghost"
            className="h-11 w-11 shrink-0"
            aria-label={t(giornaliera ? "Giorno successivo" : "Mese successivo")}
            onClick={() => giornaliera ? cambiaGiorno(spostaGiornoPresenze(giorno, 1)) : aggiorna("mese", spostaMese(mese, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            className="h-11 shrink-0"
            variant="ghost"
            onClick={() => giornaliera ? cambiaGiorno(oggi) : aggiorna("mese", oggi.slice(0, 7))}
          >
            {t(giornaliera ? "Oggi" : "Questo mese")}
          </Button>
        </div>
        <PresenzeViews vista={vista} onChange={value => aggiorna("vista_presenze", value)} />
      </div>
      {vista === "hr" ? (
        <PresenzeHrCalendar key={giornaliera ? giorno : mese} mese={mese} oggi={oggi} giornoSelezionato={giornaliera ? giorno : undefined}
          onAccendiAutomatiche={puoAutomatiche && !regola.regole.presenze_da_orario_dal ? () => setAutomaticheOpen(true) : undefined} />
      ) : vista === "mensile" ? <Suspense fallback={<p role="status">{t("Caricamento prospetto mensile…")}</p>}>
        <HrMensileWorkspace key={mese} mese={mese} oggi={oggi} />
      </Suspense> : (
        <DailyHoursPanel
          month={mese}
          onMonthChange={(value) => aggiorna("mese", value)}
          initialEntry={giornoOre && personaOre ? { day: giornoOre, employeeId: personaOre, orderId: commessaOre ?? undefined } : undefined}
          embedded
        />
      )}
      {registrazioneOpen && <Suspense fallback={<p role="status">{t("Caricamento delle presenze…")}</p>}>
        <RegistraPresenzaDialog modoIniziale={modoRegistrazione} dataIniziale={giorno} oggi={oggi} onClose={() => setRegistrazioneOpen(false)} onSaved={data => {
          setRegistrazioneOpen(false);
          const next = new URLSearchParams(params); next.set("vista_presenze", "hr"); next.set("periodo_presenze", "giorno"); next.set("presenze_giorno", data); next.set("mese", data.slice(0, 7));
          setParams(next, { replace: true });
        }} />
      </Suspense>}
      {exportOpen && <Suspense fallback={<p role="status">{t("Preparazione esportazione…")}</p>}>
        <HrExportDialog mese={exportOpen} initialDestination={vista === "cantieri" ? "cantiere" : "consulente"} onClose={() => setExportOpen(null)}
          onControllaAnagrafiche={() => { setExportOpen(null); setControlloOpen(true); }} />
      </Suspense>}
      {chiusura && !exportOpen && <Suspense fallback={null}>
        <ChiudiMeseDialog key={chiusura} mese={chiusura} onClose={() => apriChiusura(null)} onScarica={() => setExportOpen(chiusura)} />
      </Suspense>}
      {automaticheOpen && profili && <Suspense fallback={null}><PresenzeAutomaticheDialog regola={regola} profili={profili} onClose={() => setAutomaticheOpen(false)} /></Suspense>}
      {controlloOpen && <Suspense fallback={<p role="status">{t("Preparazione controllo anagrafiche…")}</p>}><HrAnagraficheControllo onClose={() => setControlloOpen(false)} /></Suspense>}
    </div>
    </PresenzeDownloadContext.Provider>
  );
}

function PresenzeViews({ vista, onChange }: { vista: string; onChange: (value: string) => void }) {
  const t = useT();
  return <div role="group" aria-label={t("Registro da consultare")}
    className="grid w-full grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:flex sm:w-auto">
    {([
      ["hr", "Giornate HR", "Giornate", CalendarDays],
      ["mensile", "Prospetto mensile", "Mensile", Table2],
      ["cantieri", "Ore per cantiere", "Cantieri", HardHat],
    ] as const).map(([value, label, breve, Icon]) => <button key={value} type="button"
      aria-label={t(label)} aria-pressed={vista === value} onClick={() => onChange(value)}
      className={cn("inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-3 sm:text-sm",
        vista === value ? "bg-white text-orange-800 shadow-sm" : "text-slate-600 hover:bg-white/70")}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="sm:hidden">{t(breve)}</span><span className="hidden sm:inline">{t(label)}</span>
    </button>)}
  </div>;
}
