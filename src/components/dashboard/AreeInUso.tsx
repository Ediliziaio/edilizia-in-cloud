/**
 * I motori delle aree che servono a una dashboard (23/12/2026).
 *
 * Ogni area legge i suoi dati una volta sola e consegna qui riquadri e numeri già disegnati; la
 * dashboard li mette dove vuole, anche da più aree insieme. Si accendono solo quelle usate e che chi
 * guarda può vedere: aggiungendone una le altre non ripartono, se una si rompe lo dice da sola.
 */
import { Component, memo, Suspense, useCallback, useLayoutEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { presente, type AreaPronta, type PropsArea } from "@/components/dashboard/areaPronta";
import { MotoreMetriche } from "@/components/dashboard/MotoreMetriche";
import { AvvisoDati } from "@/components/dashboard/PezziCruscotti";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { areeDeiBlocchi, widgetDeiBlocchi, type Blocco } from "@/lib/cruscotto/blocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";
import { areeVisibili, SCHEDE } from "@/lib/cruscotto/schede";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";

export interface AreePronte {
  pronte: Partial<Record<IdScheda, AreaPronta>>;
  /** Le metriche calcolate, per identificativo del widget. */
  metriche: Record<string, ResolvedWidget>;
  /** Serve, chi guarda la può vedere, ma non è ancora arrivata. */
  inArrivo: (area: IdScheda) => boolean;
}

const MOTORI: Record<IdScheda, ComponentType<PropsArea>> = {
  economico: lazy(() => import("@/pages/azienda/CruscottoAziendale").then((m) => ({ default: m.AreaEconomico }))),
  operativo: lazy(() => import("@/pages/azienda/CompanyDashboard").then((m) => ({ default: m.AreaOperativo }))),
  marketing: lazy(() => import("@/pages/azienda/marketing/MarketingDashboard").then((m) => ({ default: m.AreaMarketing }))),
  "call-center": lazy(() => import("@/pages/azienda/CallCenterDashboard").then((m) => ({ default: m.AreaCallCenter }))),
};

type Pubblica = (id: IdScheda, area: AreaPronta | null) => void;

/** A ogni ridisegno del motore la sua area passa alla dashboard, prima che si veda qualcosa. */
function Consegna({ id, area, pubblica }: { id: IdScheda; area: AreaPronta; pubblica: Pubblica }): null {
  useLayoutEffect(() => { pubblica(id, area); });
  useLayoutEffect(() => () => pubblica(id, null), [id, pubblica]);
  return null;
}

class Riparo extends Component<{ children: ReactNode; seSiRompe: () => void }, { rotto: boolean }> {
  state = { rotto: false };
  static getDerivedStateFromError() { return { rotto: true }; }
  componentDidCatch() { this.props.seSiRompe(); }
  render() { return this.state.rotto ? null : this.props.children; }
}

/** Fermo finché non cambia area: la dashboard che si ridisegna non lo tocca. */
const Motore = memo(function Motore({ id, pubblica, riprova }: { id: IdScheda; pubblica: Pubblica; riprova: (id: IdScheda) => void }) {
  const t = useT();
  const Area = MOTORI[id];
  const rotta = () => pubblica(id, {
    pannelli: {}, numeri: {},
    avviso: <AvvisoDati grave onRiprova={() => riprova(id)}>{t("Non riesco a leggere {cosa}.", { cosa: t(SCHEDE.find((s) => s.id === id)!.label) })}</AvvisoDati>,
  });
  return (
    <Riparo seSiRompe={rotta}>
      <Suspense fallback={null}>
        <Area incorporata>{(area) => <Consegna id={id} area={area} pubblica={pubblica} />}</Area>
      </Suspense>
    </Riparo>
  );
});

const NESSUNA: Record<string, ResolvedWidget> = {};

export function AreeInUso({ blocchi, extra, inPiu, proprie = {}, children }: {
  blocchi: readonly Blocco[];
  /** Un'area da accendere in più: quella che si sta guardando in «Aggiungi un riquadro». */
  extra?: IdScheda;
  /** Le misure pronte in mostra in quella finestra, prima di aggiungerle. */
  inPiu?: readonly DashboardWidget[];
  /** Le aree che la pagina ha già letto per conto suo. */
  proprie?: AreePronte["pronte"];
  children: (aree: AreePronte) => ReactNode;
}) {
  const permessi = usePermissions();
  const visibili = areeVisibili(permessi);
  const [arrivate, setArrivate] = useState<AreePronte["pronte"]>({});
  const [giri, setGiri] = useState<Partial<Record<IdScheda, number>>>({});
  const [metriche, setMetriche] = useState(NESSUNA);
  const widgets = useMemo(() => widgetDeiBlocchi(blocchi, inPiu), [blocchi, inPiu]);
  const pubblica = useCallback<Pubblica>((id, area) => setArrivate((prima) => {
    if (area) return { ...prima, [id]: area };
    const { [id]: _spenta, ...altre } = prima;
    return altre;
  }), []);
  const riprova = useCallback((id: IdScheda) => {
    pubblica(id, null);
    setGiri((prima) => ({ ...prima, [id]: (prima[id] ?? 0) + 1 }));
  }, [pubblica]);

  const usate = areeDeiBlocchi(blocchi);
  if (extra) usate.add(extra);
  const daAccendere = SCHEDE.map((s) => s.id).filter((id) => usate.has(id) && visibili.has(id) && !proprie[id]);
  const pronte = { ...arrivate, ...proprie };
  const inUso = SCHEDE.map((s) => ({ id: s.id, area: pronte[s.id] })).filter((x) => usate.has(x.id) || proprie[x.id]);

  return (
    <>
      {daAccendere.map((id) => <Motore key={`${id}-${giri[id] ?? 0}`} id={id} pubblica={pubblica} riprova={riprova} />)}
      {inUso.map(({ id, area }) => presente(area?.avviso) && <div key={id}>{area?.avviso}</div>)}
      {widgets.length > 0 && <MotoreMetriche widgets={widgets} pubblica={setMetriche} />}
      {children({ pronte, metriche: widgets.length > 0 ? metriche : NESSUNA, inArrivo: (id) => permessi.isLoading || (usate.has(id) && visibili.has(id) && !pronte[id]) })}
      {inUso.map(({ id, area }) => presente(area?.finestre) && <div key={id} className="contents">{area?.finestre}</div>)}
    </>
  );
}
