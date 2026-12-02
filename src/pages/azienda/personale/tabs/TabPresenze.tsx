import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Download, HardHat, Table2, UsersRound, MoreHorizontal, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DailyHoursPanel } from "@/components/personale/DailyHoursPanel";
import { PresenzeHrCalendar } from "@/components/personale/PresenzeHrCalendar";
import { oggiRoma } from "@/hooks/useOperai";
import { meseValido, spostaMese } from "@/lib/personale/presenze";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PresenzeDownloadContext } from "@/components/personale/PresenzeDownloadContext";

const HrMensileWorkspace = lazy(() => import("@/components/personale/HrMensileWorkspace").then(module => ({
  default: module.HrMensileWorkspace,
})));
const HrExportDialog = lazy(() => import("@/components/personale/HrExportDialog").then(module => ({ default: module.HrExportDialog })));
const HrAnagraficheControllo = lazy(() => import("@/components/personale/HrAnagraficheControllo").then(module => ({ default: module.HrAnagraficheControllo })));

export function TabPresenze() {
  const t = useT();
  const permissions = usePermissions();
  const [exportOpen, setExportOpen] = useState(false);
  const [controlloOpen, setControlloOpen] = useState(false);
  const [downloadTarget, setDownloadTarget] = useState<HTMLDivElement | null>(null);
  const [params, setParams] = useSearchParams();
  const oggi = oggiRoma();
  const meseUrl = params.get("mese") ?? "";
  const mese = meseValido(meseUrl) ? meseUrl : oggi.slice(0, 7);
  const richiesta = params.get("vista_presenze");
  const vista = richiesta === "cantieri" || richiesta === "mensile" ? richiesta : "hr";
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
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight sm:text-xl">{t("Presenze")}</h2>
          <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{vista === "hr" ? t("Presenze e assenze consolidate") : vista === "cantieri" ? t("Ore attribuite alle commesse") : t("Ore per persona e giorno")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {vista === "hr" && <Button className="min-h-11 gap-2" onClick={() => setExportOpen(true)}><Download aria-hidden="true" className="size-4" />{t("Scarica")}</Button>}
          <div ref={setDownloadTarget} />
          <DropdownMenu><DropdownMenuTrigger asChild><Button aria-label={t("Altro")} variant="ghost" className="min-h-11 gap-1.5"><MoreHorizontal aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{t("Altro")}</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setExportOpen(true)}><Download className="size-4" aria-hidden="true" />{t("Altri prospetti per consulente e ufficio")}</DropdownMenuItem>
              {!permissions.isLoading && permissions.canViewPersone && <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setControlloOpen(true)}><UsersRound className="size-4" aria-hidden="true" />{t("Controlla anagrafiche")}</DropdownMenuItem>}
              <DropdownMenuItem asChild className="min-h-11 gap-2"><Link to="/azienda/personale?tab=timbrature"><Clock3 className="size-4" aria-hidden="true" />{t("Apri timbrature")}</Link></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:gap-2">
          <Button
            size="icon"
            variant="ghost"
            className="h-11 w-11 shrink-0"
            aria-label={t("Mese precedente")}
            onClick={() => aggiorna("mese", spostaMese(mese, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <label className="sr-only" htmlFor="presenze-month">
            {t("Mese delle presenze")}
          </label>
          <Input
            id="presenze-month"
            type="month"
            value={mese}
            className="h-11 min-w-0 flex-1 border-0 bg-slate-50 font-medium sm:w-44 sm:flex-none"
            onChange={(e) => {
              if (meseValido(e.target.value)) aggiorna("mese", e.target.value);
            }}
          />
          <Button
            size="icon"
            variant="ghost"
            className="h-11 w-11 shrink-0"
            aria-label={t("Mese successivo")}
            onClick={() => aggiorna("mese", spostaMese(mese, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            className="h-11 shrink-0"
            variant="ghost"
            onClick={() => aggiorna("mese", oggi.slice(0, 7))}
          >
            {t("Questo mese")}
          </Button>
        </div>
        <PresenzeViews vista={vista} onChange={value => aggiorna("vista_presenze", value)} />
      </div>
      {vista === "hr" ? (
        <PresenzeHrCalendar key={mese} mese={mese} oggi={oggi} />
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
      {exportOpen && <Suspense fallback={<p role="status">{t("Preparazione esportazione…")}</p>}>
        <HrExportDialog mese={mese} initialDestination={vista === "cantieri" ? "cantiere" : "consulente"} onClose={() => setExportOpen(false)}
          onControllaAnagrafiche={() => { setExportOpen(false); setControlloOpen(true); }} />
      </Suspense>}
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
