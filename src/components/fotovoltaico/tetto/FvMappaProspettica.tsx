import {superficieSolar} from "./superficieSolar";
import { useMemo } from "react";
import type { DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { useOrtoSolarFv } from "./useFotoSolar";
import { edificioDaMappaFv } from "./mappaGeometria";
import { RilievoContext } from "./RilievoContext";
import { VistaReale } from "./VistaTettoReale3D";
import { pannelliDalDisegnoReale, sagomeOstacoliEdificio } from "./tettoReale";

export default function FvMappaProspettica({
  piano,
  industriale,
}: {
  piano: DisegnoCommercialeFv;
  industriale?: boolean;
}) {
  const orto = useOrtoSolarFv(piano.mappa?.fotoSolar, piano.mappa?.origine);
  const scena = useMemo(() => {
    if (!piano.mappa) return null;
    const edificio = edificioDaMappaFv(
      piano.mappa,
      piano.schema3d?.altezza ?? 8,
    );
    return {
      edificio,
      pannelli: pannelliDalDisegnoReale(edificio, piano),
      ostacoli: sagomeOstacoliEdificio(edificio, piano),
    };
  }, [piano]);
  if (!scena || !orto)
    return (
      <p role="status">
        Ortofoto non ancora disponibile. Torna alla mappa per verificare la
        foto.
      </p>
    );
  return (
    <RilievoContext.Provider
      value={{ edificio: scena.edificio, orto, modello: null, fonte: null }}
    >
      <VistaReale
        industriale={industriale || !!piano.industriale}
        pannelli={scena.pannelli}
        ids={piano.pannelli.map((p) => p.id)}
        faldaId=""
        alto={false}
        foto
        ostacoli={scena.ostacoli}
        selezione={null}
        onSelezione={() => {}}
        inquadratura={{ faldaId: null, versione: 0 }}
        areaPosa={piano}
      />
      <p className="absolute bottom-1 left-1 bg-white/95 p-1 text-xs">
        Google Maps · Source: Includes solar data from Google · {superficieSolar(piano.mappa,piano.schema3d?.altezza)?"Superficie DSM · Pareti indicative":"Facciate illustrative"} · Quote da verificare
      </p>
    </RilievoContext.Provider>
  );
}
