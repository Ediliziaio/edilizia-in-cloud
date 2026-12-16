import { SatelliteStatico } from "./SatelliteStatico";
import { FvFotoSolar } from "./FvFotoSolar";
import { useMemo, useState } from "react";
import { edificioDaMappaFv } from "./mappaGeometria";
import { FotoTettoReale } from "./FotoTettoReale";
import { RilievoContext } from "./RilievoContext";
import {
  type DimensioniMappaGoogleFv,
  MappaGoogleFv,
  type StatoMappaGoogleFv,
} from "./MappaGoogleFv";
import type { RilievoRuntime } from "./rilievoLocale";
import { riferimentoMappaGoogleFv } from "./riferimentoMappaGoogle";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FotoGoogleMappa(props: Parameters<typeof FotoTettoReale>[0]) {
  const tr = useT();
  const mappa = props.piano.mappa!;
  const [centro, aggiornaCentro] = useState(mappa.origine),
    [zoom, aggiornaZoom] = useState(20),
    [naviga, setNaviga] = useState(false);
  const [comandoVista, setComandoVista] = useState(0);
  const setCentro: typeof aggiornaCentro = (c) => {
    aggiornaCentro(c);
    setComandoVista((v) => v + 1);
  };
  const setZoom: typeof aggiornaZoom = (z) => {
    aggiornaZoom(z);
    setComandoVista((v) => v + 1);
  };
  const [dimensioni, setDimensioni] = useState<DimensioniMappaGoogleFv>({
    w: 640,
    h: 440,
  });
  const [stato, setStato] = useState<StatoMappaGoogleFv>({
    caricando: true,
    pronto: false,
    errore: "",
  });
  const [tentativo, setTentativo] = useState(0);
  const runtime = useMemo<RilievoRuntime>(() => ({
    edificio: edificioDaMappaFv(mappa, props.piano.schema3d?.altezza ?? 8),
    orto: riferimentoMappaGoogleFv(mappa.origine, centro, zoom, dimensioni),
    modello: null,
    fonte: null,
  }), [mappa, centro, zoom, dimensioni, props.piano.schema3d?.altezza]);
  return (
    <>
      <p className="mb-2 text-xs text-slate-600">
        {tr("Posa sulla falda inclinata, proiettata sulla vista satellitare. Bordi, ostacoli e spazi fra i moduli seguono il disegno metrico.")}
      </p>
      <div
        className="fv-roof-photo-tools"
        role="group"
        aria-label={tr("Navigazione della mappa del tetto")}
      >
        <button
          type="button"
          aria-pressed={naviga}
          onClick={() => setNaviga((v) => !v)}
        >
          {tr("Sposta mappa")}
        </button>
        <button
          type="button"
          aria-label={tr("Avvicina la mappa del tetto")}
          disabled={zoom >= 21}
          onClick={() => setZoom((z) => Math.min(21, z + 1))}
        >
          +
        </button>
        <button
          type="button"
          aria-label={tr("Allontana la mappa del tetto")}
          disabled={zoom <= 17}
          onClick={() => setZoom((z) => Math.max(17, z - 1))}
        >
          −
        </button>
        <button
          type="button"
          onClick={() => {
            setCentro(mappa.origine);
            setZoom(20);
          }}
        >
          {tr("Torna al tetto")}
        </button>
      </div>
      {stato.caricando && <p role="status">{tr("Caricamento del tetto…")}</p>}
      {stato.errore && (
        <p role="status">
          {stato.errore}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setTentativo((t) => t + 1)}
          >
            {tr("Riprova mappa")}
          </button>{" "}
          {tr("Puoi continuare sulla pianta metrica.")}
        </p>
      )}
      <RilievoContext.Provider value={runtime}>
        <FotoTettoReale
          {...props}
          mostraImmagineIntera
          navigazioneMappa={stato.pronto && naviga}
          onScegliStrumento={() => setNaviga(false)}
          sfondoMappa={
            <>
            <MappaGoogleFv
              key={tentativo}
              centro={centro}
              zoom={zoom}
              comandoVista={comandoVista}
              navigabile={naviga}
              onStato={setStato}
              onDimensioni={(d) =>
                setDimensioni((p) =>
                  Math.abs(p.w - d.w) < .5 && Math.abs(p.h - d.h) < .5 ? p : d
                )}
              onVista={(c, z) => {
                aggiornaCentro((p) =>
                  Math.abs(p.lat - c.lat) < 1e-9 &&
                    Math.abs(p.lng - c.lng) < 1e-9
                    ? p
                    : c
                );
                aggiornaZoom(z);
              }}
            />
            {stato.errore && !mappa.fotoSolar && <div className="absolute inset-0 overflow-hidden bg-slate-100 pointer-events-none">
              <SatelliteStatico centro={centro} zoom={zoom}/>
            </div>}
            <FvFotoSolar foto={mappa.fotoSolar} centro={centro} zoom={zoom} w={dimensioni.w} h={dimensioni.h}/>
            </>
          }
        />
      </RilievoContext.Provider>
    </>
  );
}
