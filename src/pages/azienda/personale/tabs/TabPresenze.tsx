import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { useIsMobile } from "@/hooks/use-mobile";
import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Download, HardHat, Table2, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DailyHoursPanel } from "@/components/personale/DailyHoursPanel";
import { PresenzeHrCalendar } from "@/components/personale/PresenzeHrCalendar";
import { oggiRoma } from "@/hooks/useOperai";
import { meseValido, spostaMese, giornoPresenzeValido, spostaGiornoPresenze } from "@/lib/personale/presenze";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useRegolePersonale } from "@/hooks/useRegolePersonale";
import { PresenzeDownloadContext } from "@/components/personale/PresenzeDownloadContext";

const RegistraPresenzaDialog = lazy(() => import("@/components/personale/RegistraPresenzaDialog").then(module => ({ default: module.RegistraPresenzaDialog })));
const PresenzeAutomaticheDialog = lazy(() => import("@/components/personale/PresenzeAutomaticheDialog").then(module => ({ default: module.PresenzeAutomaticheDialog })));
const ChiudiMeseDialog = lazy(() => import("@/components/personale/ChiudiMeseDialog").then(module => ({ default: module.ChiudiMeseDialog })));
const HrMensileWorkspace = lazy(() => import("@/components/personale/HrMensileWorkspace").then(module => ({
  default: module.HrMensileWorkspace,
})));
const HrExportDialog = lazy(() => import("@/components/personale/HrExportDialog").then(module => ({ default: module.HrExportDialog })));
const HrAnagraficheControllo = lazy(() => import("@/components/personale/HrAnagraficheControllo").then(module => ({ default: module.HrAnagraficheControllo })));

const VISTE = [
  { id: "hr", nome: "Giornate HR", icona: CalendarDays },
  { id: "mensile", nome: "Prospetto mensile", icona: Table2 },
  { id: "cantieri", nome: "Ore per cantiere", icona: HardHat },
] as const;

export function TabPresenze() {
  const t = useT();
  const telefono = useIsMobile(640);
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

  const scrive = !permissions.isLoading && !!permissions.canEditPersone && !permissions.solaLettura;
  const registra = (modo: "presenza" | "assenza") => { setModoRegistrazione(modo); setRegistrazioneOpen(true); };
  // Giorno o mese da guardare: lo stesso comando in tutte e tre le viste.
  const periodo = (
    <div className="flex min-w-0 shrink-0 items-center gap-1">
      <VisteElenco label={t("Periodo")} valore={giornaliera ? "giorno" : "mese"} onCambia={cambiaPeriodo} viste={[{ id: "giorno", nome: t("Giorno") }, { id: "mese", nome: t("Mese") }]} />
      <Button size="icon" variant="ghost" className="h-8 w-7 shrink-0" aria-label={t(giornaliera ? "Giorno precedente" : "Mese precedente")}
        onClick={() => giornaliera ? cambiaGiorno(spostaGiornoPresenze(giorno, -1)) : aggiorna("mese", spostaMese(mese, -1))}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Input
        type={giornaliera ? "date" : "month"}
        aria-label={t(giornaliera ? "Giorno delle presenze" : "Mese delle presenze")}
        value={giornaliera ? giorno : mese}
        className="h-8 w-36 px-2 text-xs font-medium"
        onChange={(e) => {
          if (giornaliera) cambiaGiorno(e.target.value);
          else if (meseValido(e.target.value)) aggiorna("mese", e.target.value);
        }}
      />
      <Button size="icon" variant="ghost" className="h-8 w-7 shrink-0" aria-label={t(giornaliera ? "Giorno successivo" : "Mese successivo")}
        onClick={() => giornaliera ? cambiaGiorno(spostaGiornoPresenze(giorno, 1)) : aggiorna("mese", spostaMese(mese, 1))}>
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2 text-xs" onClick={() => giornaliera ? cambiaGiorno(oggi) : aggiorna("mese", oggi.slice(0, 7))}>
        {t(giornaliera ? "Oggi" : "Questo mese")}
      </Button>
    </div>
  );

  return (
    <PresenzeDownloadContext.Provider value={vista === "hr" ? null : downloadTarget}>
    <div className="space-y-3">
      <AccantoPagina>
        <VisteElenco label={t("Registro da consultare")} valore={vista} onCambia={value => aggiorna("vista_presenze", value)} viste={VISTE.map(({ id, nome, icona }) => ({ id, nome: t(nome), icona }))} />
      </AccantoPagina>
      <ComandiPagina
        azioni={<>
          {scrive && <Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => registra("assenza")}>{t("Ferie e permessi")}</Button>}
          {vista === "hr" && <Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => setExportOpen(mese)}><Download aria-hidden="true" />{t("Scarica")}</Button>}
          <div ref={setDownloadTarget} className="contents" />
        </>}
        altre={[
          ...(telefono && scrive ? [{ etichetta: t("Ferie e permessi"), icona: CalendarDays, onSelect: () => registra("assenza") }] : []),
          ...(puoChiudere ? [{ etichetta: t("Chiudi il mese"), icona: CalendarCheck, onSelect: () => apriChiusura(meseDaChiudere) }] : []),
          ...(puoAutomatiche ? [{ etichetta: t("Presenze di chi non timbra"), icona: CalendarDays, onSelect: () => setAutomaticheOpen(true) }] : []),
          { etichetta: t("Altri prospetti per consulente e ufficio"), icona: Download, onSelect: () => setExportOpen(mese) },
          ...(!permissions.isLoading && permissions.canViewPersone ? [{ etichetta: t("Controlla anagrafiche"), icona: UsersRound, onSelect: () => setControlloOpen(true) }] : []),
        ]}
        nuovo={scrive ? { etichetta: t("Registra presenza"), breve: t("Registra"), onClick: () => registra("presenza") } : undefined}
      />
      {vista !== "hr" && <BarraElenco label={t("Periodo")}>{periodo}</BarraElenco>}
      {vista === "hr" ? (
        <PresenzeHrCalendar periodo={periodo} key={giornaliera ? giorno : mese} mese={mese} oggi={oggi} giornoSelezionato={giornaliera ? giorno : undefined}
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
