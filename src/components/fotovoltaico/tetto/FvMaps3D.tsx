import { useEffect, useRef, useState } from "react";
import { coordinateDaMetri } from "../../../../supabase/functions/_shared/fvMappa";
import {
  pannelliDaRivedere,
  type DisegnoCommercialeFv,
} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { ascoltaErroreGoogleFv, caricaGoogleMapsFv } from "./googleMapsJsFv";
import { edificioDaMappaFv } from "./mappaGeometria";
import { pannelliDalDisegnoReale } from "./tettoReale";

type Libreria3D = {
  Map3DElement: new (
    options: Record<string, unknown>,
  ) => HTMLElement & { tilt: number; heading: number };
  Polygon3DElement: new (options: Record<string, unknown>) => HTMLElement;
};
export function FvMaps3D({ piano }: { piano: DisegnoCommercialeFv }) {
  const host = useRef<HTMLDivElement>(null);
  const [tentativo, avvia] = useState(0);
  const [errore, setErrore] = useState(false);
  const [visibili, mostra] = useState(true);
  const [alto, dallAlto] = useState(false);
  const scena = useRef<InstanceType<Libreria3D["Map3DElement"]> | null>(null);
  const forme = useRef<HTMLElement[]>([]);
  const m = piano.mappa;
  useEffect(() => {
    const root = host.current;
    if (!m || !root || !tentativo) return;
    let attivo = true;
    const fallito = () => {
      if (attivo) {
        attivo = false;
        window.clearTimeout(timer);
        setErrore(true);
        root.replaceChildren();
      }
    };
    const timer = window.setTimeout(fallito, 25000);
    const stop = ascoltaErroreGoogleFv(fallito);
    async function apri() {
      if (!m || !root) return;
      const maps = (await caricaGoogleMapsFv()) as unknown as {
        importLibrary: (name: string) => Promise<Libreria3D>;
      };
      const { Map3DElement, Polygon3DElement } =
        await maps.importLibrary("maps3d");
      if (!attivo) return;
      const punti = m.falde.flatMap((f) => f.punti);
      const xs = punti.map((p) => p.x),
        ys = punti.map((p) => p.y);
      const w = Math.max(...xs) - Math.min(...xs),
        h = Math.max(...ys) - Math.min(...ys);
      const centro = punti.length
        ? coordinateDaMetri(
            { x: Math.min(...xs) + w / 2, y: Math.min(...ys) + h / 2 },
            m.origine,
          )
        : m.origine;
      const map = new Map3DElement({
        center: centro,
        mode: "SATELLITE",
        range: Math.max(45, 2 * Math.hypot(w || 0, h || 0)) || 55,
        tilt: 45,
        heading: 0,
      });
      map.style.cssText = "display:block;width:100%;height:100%";
      map.addEventListener("gmp-error", fallito);
      map.addEventListener("gmp-steadychange", (event) => {
        if (attivo && (event as Event & {isSteady?: boolean}).isSteady) window.clearTimeout(timer);
      });
      scena.current = map;
      const invalidi = new Set(pannelliDaRivedere(piano));
      const moduli = pannelliDalDisegnoReale(
        edificioDaMappaFv(m, piano.schema3d?.altezza ?? 8),
        piano,
      );
      forme.current = moduli.map(
        (modulo, i) =>
          new Polygon3DElement({
            path: modulo.vertici.map((p) => ({
              ...coordinateDaMetri(p, m.origine),
              altitude: 0.18,
            })),
            altitudeMode: "RELATIVE_TO_MESH",
            fillColor: invalidi.has(piano.pannelli[i].id)
              ? "#be123c"
              : "#102c4d",
            strokeColor: "#cbe5ff",
            strokeWidth: 1,
          }),
      );
      map.append(...forme.current);
      root.replaceChildren(map);
    }
    setErrore(false);
    mostra(true);
    dallAlto(false);
    void apri().catch(fallito);
    return () => {
      attivo = false;
      window.clearTimeout(timer);
      stop();
      scena.current = null;
      forme.current = [];
      root.replaceChildren();
    };
  }, [tentativo, m, piano]);
  if (!m) return null;
  return (
    <section className="space-y-3 rounded-xl border bg-white p-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <strong>Google Maps 3D · {piano.pannelli.length} moduli</strong>
        {!tentativo || errore ? (
          <button
            type="button"
            className="rounded-lg bg-slate-900 px-3 py-2 text-white"
            onClick={() => {
              setErrore(false);
              avvia((n) => n + 1);
            }}
          >
            {errore ? "Riprova" : "Carica vista reale"}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={!piano.pannelli.length}
              onClick={() => {
                if (!scena.current) return;
                if (visibili) forme.current.forEach((f) => f.remove());
                else scena.current.append(...forme.current);
                mostra(!visibili);
              }}
            >
              {visibili ? "Nascondi pannelli" : "Mostra pannelli"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (scena.current) {
                  scena.current.tilt = alto ? 45 : 0;
                  dallAlto(!alto);
                }
              }}
            >
              {alto ? "Vista inclinata" : "Vista dall’alto"}
            </button>
          </>
        )}
      </div>
      {errore && (
        <p role="alert">
          Vista Google non disponibile. Usa la vista tecnica 3D per continuare.
          {import.meta.env.DEV && <span className="block text-xs">Verifica che Google Maps autorizzi {location.origin}/* e che la chiave sia abilitata per Maps JavaScript.</span>}
        </p>
      )}
      <div
        ref={host}
        hidden={!tentativo || errore}
        className="h-[55vh] min-h-80 overflow-hidden rounded-lg"
      />
      <p className="text-xs text-slate-600">
        Vista indicativa in base alla copertura Google. I pannelli seguono la
        superficie della mappa. Per quote, ostacoli e distanze verifica il
        modello tecnico e il rilievo.
      </p>
    </section>
  );
}
