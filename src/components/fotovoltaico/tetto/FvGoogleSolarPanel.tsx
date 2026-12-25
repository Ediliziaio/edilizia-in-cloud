import {preparaSuperficie} from "./superficieSolar";
import {
  propostaSolar,
  valutaFalde,
  rilieviDaVerificare,
} from "./propostaSolar";
import { SolarOverlay } from "./SolarOverlay";
import { FvImpronta } from "./FvImpronta";
import { useMemo, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type {
  MappaFv,
  PosizioneMappaFv,
} from "../../../../supabase/functions/_shared/fvMappa";
import type { FotoSolarFv } from "../../../../supabase/functions/_shared/fvGoogleSolar";
import type {
  MisureTettoSolarFv,
  RasterSolarFv,
} from "@/lib/fotovoltaico/solarRaster";
import { qualitaSolarValida } from "../../../../supabase/functions/_shared/fvGoogleSolar";
import { Button } from "@/components/ui/button";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
const qualitaFoto = { HIGH: "alta", MEDIUM: "media", BASE: "base" };
type Analisi = {
  chiave: string;
  foto: Omit<FotoSolarFv, "path">;
  jpeg: string;
  dsm: RasterSolarFv;
  mask: RasterSolarFv;
  rgb: Pick<RasterSolarFv, "w" | "h" | "gps">;
};
export function FvGoogleSolarPanel({
  progettoId,
  posizione,
  mappa,
  modificabile,
  pannelli,
  onFoto,
  onMisure,
}: {
  progettoId?: string | null;
  posizione: PosizioneMappaFv;
  mappa: MappaFv;
  modificabile: boolean;
  pannelli: number;
  onFoto: (foto: FotoSolarFv | undefined) => void;
  onMisure: (misure: MisureTettoSolarFv) => void;
}) {
  const t = useT();
  const [energia, setEnergia] = useState<RasterSolarFv>();
  const [target, setTarget] = useState<PosizioneMappaFv | null>(null);
  const [analisi, setAnalisi] = useState<Analisi | null>(null),
    [occupato, setOccupato] = useState(false),
    [errore, setErrore] = useState(""),
    [misure, setMisure] = useState<{
      chiave: string;
      delimitata?: boolean;
      valore: MisureTettoSolarFv & { corpi?: number; parziale?:number };
    } | null>(null);
  const chiave = `${progettoId}:${posizione.lat}:${posizione.lng}`,
    corrente = useRef(chiave);
  useEffect(() => {
    corrente.current = chiave;

    return () => {
      corrente.current = "";
    };
  }, [chiave]);
  const attuale = analisi?.chiave === chiave ? analisi : null,
    confini = JSON.stringify(mappa.falde),
    chiaveMisure = `${chiave}:${confini}`;
  const invoca = async (
    azione: string,
    extra: Record<string, unknown> = {},
  ) => {
    const { data, error } = await supabase.functions.invoke(
      "fv-solar-api-fetch",
      {
        body: {
          progetto_id: progettoId,
          lat: posizione.lat,
          lng: posizione.lng,
          azione,
          ...extra,
        },
      },
    );
    if (error || data?.error) {
      throw Error(
        data?.message ||
          t("Il collegamento Google Solar non risponde. Riprova."),
      );
    }
    return data;
  };
  const suggerisci = (
    mask: RasterSolarFv,
    dsm: RasterSolarFv,
    punto: PosizioneMappaFv,
    data: string,
  ) => {
    if (mappa.falde.length || pannelli || !modificabile || !mask.pixel) return;
    try {
      setMisure({
        chiave: chiaveMisure,
        valore: propostaSolar(mappa, mask, dsm, punto, data),
      });
    } catch (e) {
      setErrore(
        e instanceof Error ? e.message : "Tocca il tetto da riconoscere.",
      );
    }
  };
  const carica = async () => {
    if (occupato) return;
    setOccupato(true);
    setErrore("");
    try {
      // Foto e DSM possono esserci anche senza un edificio classificato in Building Insights.
      const layers = await invoca("layers");
      const quality =
        layers.qualitaGoogle === "LOW" ? "BASE" : layers.qualitaGoogle;
      if (layers.disponibile !== true || !qualitaSolarValida(quality)) {
        throw Error(
          t("Google non ha restituito una foto verificabile del tetto"),
        );
      }
      const [rgb, dsm, mask] = await Promise.all(
        ["rgb", "dsm", "mask"].map((livello) => invoca("raster", { livello })),
      );
      const { rasterSolarFv, jpegSolarFv } =
        await import("@/lib/fotovoltaico/solarRaster");
      const [r, d, m] = await Promise.all([
        rasterSolarFv(rgb.contenuto, true),
        rasterSolarFv(dsm.contenuto),
        rasterSolarFv(mask.contenuto),
      ]);
      if (!layers.imagery_date) {
        throw Error(
          t(
            "Google non ha indicato la data della foto: riprova o continua con la mappa",
          ),
        );
      }
      if (corrente.current !== chiave) return;
      setEnergia(undefined);
      setTarget(null);
      setAnalisi({
        chiave,
        foto: {
          larghezza: r.w,
          altezza: r.h,
          angoli: [r.gps(0, 0), r.gps(r.w, 0), r.gps(0, r.h)],
          data: layers.imagery_date,
          qualita: quality,
          risoluzione: r.passo,
        },
        jpeg: jpegSolarFv(r),
        dsm: d,
        mask: m,
        rgb: { w: r.w, h: r.h, gps: r.gps },
      });
      setMisure(null);
      suggerisci(m, d, posizione, layers.imagery_date);
    } catch (e) {
      if (corrente.current === chiave) {
        setErrore(
          e instanceof Error ? e.message : t("Analisi Google non disponibile"),
        );
      }
    } finally {
      setOccupato(false);
    }
  };
  const salvaFoto = async () => {
    if (!attuale || occupato) return;
    setOccupato(true);
    setErrore("");
    try {
      const { path } = await invoca("salva_foto", {
        contenuto: attuale.jpeg.split(",")[1],
      });
      if (corrente.current === chiave) onFoto({ ...attuale.foto, path });
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Foto non salvata"));
    } finally {
      setOccupato(false);
    }
  };
  const caricaSole = async () => {
    if (energia) {
      setEnergia(undefined);
      return;
    }
    setOccupato(true);
    setErrore("");
    try {
      const r = await invoca("raster", { livello: "annualFlux" });
      const { rasterSolarFv } = await import("@/lib/fotovoltaico/solarRaster");
      const valori = await rasterSolarFv(r.contenuto);
      if (corrente.current === chiave) setEnergia(valori);
    } catch {
      if (corrente.current === chiave)
        setErrore(
          "Irraggiamento annuale non disponibile. Puoi proseguire con le falde.",
        );
    } finally {
      setOccupato(false);
    }
  };
  const misura = async (auto = false) => {
    setMisure(null);
    if (!attuale) return;
    setErrore("");
    try {
      const { misureTettoSolarFv } =
        await import("@/lib/fotovoltaico/solarRaster");
      const valore = auto
        ? (await import("./propostaSolar")).propostaSolar(
            mappa,
            attuale.mask,
            attuale.dsm,
            target ?? posizione,
            attuale.foto.data,
            mappa.falde.length===1 ? mappa.falde[0] : undefined,
          )
        : misureTettoSolarFv(
            mappa,
            attuale.dsm,
            attuale.mask,
            attuale.foto.data,
          );
      setMisure({ chiave: chiaveMisure, valore, delimitata:auto && mappa.falde.length===1 });
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Quote non disponibili"));
    }
  };
  const proponi = misure?.chiave === chiaveMisure ? misure.valore : null;
  const segnali = useMemo(
    () =>
      attuale?.dsm.pixel && proponi
        ? rilieviDaVerificare({ ...mappa, falde: proponi.falde }, attuale.dsm)
        : [],
    [attuale, proponi, mappa],
  );
  const valori = useMemo(
    () =>
      energia && proponi
        ? valutaFalde({ ...mappa, falde: proponi.falde }, energia)
        : [],
    [energia, proponi, mappa],
  );
  const ordinate =
    valori.length > 1 &&
    valori.every((v) => v.kwh !== null) &&
    !mappa.falde.length
      ? [...valori].sort((a, b) => Number(b.kwh) - Number(a.kwh))
      : null;
  return (
    <section
      aria-label={t("Foto e misure Google Solar")}
      className="my-3 space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm"
    >
      <h4 className="font-semibold">{t("Foto e misure Google Solar")}</h4>
      <p className="text-xs text-slate-600">
        {t("Una foto georeferenziata e quote del tetto, dove disponibili.")}
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={!progettoId || occupato || !modificabile}
        onClick={() => void carica()}
      >
        {occupato
          ? t("Analisi Google in corso…")
          : t("Analizza questo tetto con Google")}
      </Button>
      {!progettoId && (
        <p className="text-xs">
          {t("Salva prima la bozza per analizzare il tetto.")}
        </p>
      )}
      {errore && (
        <p role="status" className="text-xs text-orange-800">
          {t("{errore} Il disegno salvato resta disponibile.", {
            errore: String(errore ?? ""),
          })}
        </p>
      )}
      {mappa.fotoSolar && (
        <p className="text-xs text-slate-600">
          {t("Foto salvata: {data} · qualità {valore} · {valore2} cm/pixel", {
            data: String(mappa.fotoSolar.data ?? ""),
            valore: String(qualitaFoto[mappa.fotoSolar.qualita] ?? ""),
            valore2: Math.round(mappa.fotoSolar.risoluzione * 100),
          })}
        </p>
      )}
      {mappa.fotoSolar && modificabile && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => onFoto(undefined)}
        >
          {t("Usa la vista Google Maps")}
        </Button>
      )}
      {attuale && (
        <>
          <div className="relative">
            <img
              src={attuale.jpeg}
              alt={t("Anteprima della foto Google Solar del tetto")}
              className="w-full rounded-lg"
            />
            <FvImpronta
              key={attuale.chiave + attuale.foto.data}
              mask={attuale.mask}
              rgb={attuale.rgb}
              posizione={posizione}
              onPunto={(p) => {
                setTarget(p);
                setMisure(null);
                setErrore("");
                suggerisci(attuale.mask, attuale.dsm, p, attuale.foto.data);
              }}
            />
            <SolarOverlay
              segnali={segnali}
              mask={attuale.mask}
              mappa={mappa}
              falde={proponi?.falde ?? mappa.falde}
              energia={energia}
            />
          </div>
          <p className="text-xs" translate="no">
            Google Maps · Source: Includes solar data from Google
          </p>
          <p className="text-xs">
            {t(
              "Google Solar · {data} · qualità {valore} · {valore2} cm/pixel",
              {
                data: String(attuale.foto.data ?? ""),
                valore: String(qualitaFoto[attuale.foto.qualita] ?? ""),
                valore2: Math.round(attuale.foto.risoluzione * 100),
              },
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={occupato}
            onClick={() => void caricaSole()}
          >
            {energia ? "Nascondi irraggiamento" : "Irraggiamento annuale"}
          </Button>
          {energia && (
            <p className="text-xs">
              Blu sotto 800 · Verde 800–1199 · Giallo da 1200 kWh/kW annui
            </p>
          )}
          {mappa.falde.length===1 && modificabile && !pannelli && (
            <Button type="button" className="w-full" variant="outline" disabled={occupato} onClick={()=>void misura(true)}>
              Cerca falde nel perimetro
            </Button>
          )}
          {!proponi && !mappa.falde.length && modificabile && !pannelli && (
            <Button
              type="button"
              className="w-full"
              disabled={occupato}
              onClick={() => void misura(true)}
            >
              Riconosci tetto e falde
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={occupato || !modificabile}
            onClick={() => void salvaFoto()}
          >
            {t("Usa la foto Google Solar")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={!mappa.falde.length || occupato}
            onClick={() => void misura()}
          >
            {t("Misura le falde disegnate")}
          </Button>
          {proponi && (
            <div className="space-y-2 text-xs">
              {misure?.delimitata && <p>Controlla la proposta sulla foto. La conferma sostituisce il perimetro disegnato.</p>}
              {!mappa.falde.length && (
                <div className="rounded-md bg-sky-50 px-3 py-2 text-sky-950">
                  <strong>
                    {proponi.parziale ? `Rilievo parziale · ${proponi.falde.length} falde · ${proponi.parziale}% della copertura` : proponi.corpi
                      ? `Copertura composta · ${proponi.corpi} zone`
                      : proponi.falde.length === 4
                        ? "Tetto a padiglione · 4 falde"
                        : proponi.falde.length === 2
                          ? "Tetto a due falde"
                          : "Falda unica"}
                  </strong>
                  <p>
                    {proponi.parziale && "Solo le zone con quote coerenti. I bordi interni possono sovrastimare la quota di gronda. "}Verifica i bordi evidenziati sulla foto. Dopo la conferma
                    puoi spostare i vertici in 2D.
                  </p>
                </div>
              )}
              <p>
                {proponi.altezza == null
                  ? t("Altezza da confermare manualmente")
                  : t("Altezza minima stimata sul terreno · {altezza} m", {
                      altezza: proponi.altezza.toLocaleString(intlCampo(), {
                        maximumFractionDigits: 2,
                      }),
                    })}
                {" · "}
                {t("scarto del piano:")}{" "}
                {proponi.scarto.toLocaleString(intlCampo(), {
                  maximumFractionDigits: 2,
                })}{" "}
                m
              </p>
              {proponi.avvisoAltezza && (
                <p className="text-orange-800">
                  {t(
                    "{avvisoAltezza}. Le pendenze restano consultabili; l’altezza già inserita viene mantenuta.",
                    { avvisoAltezza: String(proponi.avvisoAltezza ?? "") },
                  )}
                </p>
              )}
              {proponi.falde.map((f) => (
                <p key={f.id}>
                  {t("{nome}: {inclinazione}° · azimut {azimut}°", {
                    nome: String(f.nome ?? ""),
                    inclinazione: f.inclinazione.toFixed(1),
                    azimut: f.azimut.toFixed(0),
                  })}
                </p>
              ))}
              {segnali.length > 0 && (
                <p className="text-orange-800">
                  Punti rossi · possibili ostacoli. Verificali e disegnali prima
                  della posa. Non sono esclusi automaticamente.
                </p>
              )}
              {valori.map(({ f, kwh }) => (
                <p key={f.id}>
                  {f.nome} ·{" "}
                  {kwh === null
                    ? "Copertura insufficiente"
                    : kwh + " kWh/kW annui"}
                </p>
              ))}
              {ordinate && (
                <p className="font-medium">
                  Prima per la posa · {ordinate[0].f.nome}
                </p>
              )}
              <Button
                type="button"
                className="w-full"
                disabled={!modificabile || pannelli > 0 || occupato}
                onClick={() => {
                  const proposta=ordinate ? {...proponi,falde:ordinate.map(v=>v.f)} : proponi;
                  if(proponi.parziale)preparaSuperficie(mappa,proposta,attuale.mask,attuale.dsm,target??posizione);
                  onMisure(proposta);
                }}
              >
                {misure?.delimitata ? "Usa le falde proposte" : mappa.falde.length
                  ? t("Applica le misure alle falde")
                  : "Usa queste falde"}
              </Button>
              {pannelli > 0 && (
                <p>
                  {t(
                    "La posa contiene già pannelli: le misure sono consultabili. Per applicarle prepara una nuova disposizione senza moduli.",
                  )}
                </p>
              )}
              <p>
                {t(
                  "Stima da dati Google, da confermare con sopralluogo. Le quote non sostituiscono un rilievo.",
                )}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
