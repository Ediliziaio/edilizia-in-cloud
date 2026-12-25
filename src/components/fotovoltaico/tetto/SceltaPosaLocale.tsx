import { classificaPose, type ObiettivoPosa } from "./valutaPose";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import { facceConAreePosa } from "./areaPosa";
import { propostePosa, firmaPosa } from "./propostePosa";
import {
  pannelliDalDisegnoReale,
  sagomeOstacoliEdificio,
  type P3,
} from "./tettoReale";
import { proiettaFoto } from "./RilievoContext";
import type { RilievoRuntime } from "./rilievoLocale";
import {
  svgDisegnoCommerciale,
  type DisegnoCommercialeFv,
} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import type { FvDisegnoPreventivoProps } from "../FvDisegnoPreventivo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
const num = (n: number) =>
  n.toLocaleString(intlCampo(), {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
const eur = (n: number) =>
  n.toLocaleString(intlCampo(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  });
function FotoProposta({
  runtime,
  piano,
  faldaId,
}: {
  runtime: RilievoRuntime;
  piano: DisegnoCommercialeFv;
  faldaId: string;
}) {
  const t = useT();
  const { edificio, orto } = runtime;
  if (!orto)
    return (
      <div
        aria-label={t("Anteprima posa in pianta")}
        dangerouslySetInnerHTML={{ __html: svgDisegnoCommerciale(piano) }}
      />
    );
  const ps = facceConAreePosa(edificio, piano)
    .filter((f) => f.id === faldaId)
    .flatMap((f) => f.anelli[0].map((p) => proiettaFoto(orto, p)));
  if (!ps.length) return null;
  const minX = Math.min(...ps.map((p) => p.x)),
    maxX = Math.max(...ps.map((p) => p.x)),
    minY = Math.min(...ps.map((p) => p.y)),
    maxY = Math.max(...ps.map((p) => p.y)),
    lato = Math.max(maxX - minX, maxY - minY) * 1.3;
  const punti = (vs: P3[]) =>
    vs
      .map((p) => {
        const q = proiettaFoto(orto, p);
        return `${q.x},${q.y}`;
      })
      .join(" ");
  return (
    <svg
      viewBox={`${(minX + maxX - lato) / 2} ${(minY + maxY - lato) / 2} ${lato} ${lato}`}
      role="img"
      aria-label={t("Anteprima posa sulla foto del tetto")}
      className="block w-full aspect-square rounded-xl"
    >
      <image href={orto.url} width={orto.larghezza} height={orto.altezza} />
      {facceConAreePosa(edificio, piano)
        .filter((f) => f.id === faldaId)
        .map((f) => (
          <polygon
            key={f.id}
            points={punti(f.anelli[0])}
            fill="none"
            stroke="#f1f6dc"
            strokeWidth={0.8}
          />
        ))}
      {pannelliDalDisegnoReale(edificio, piano).map((m, i) => (
        <polygon
          key={i}
          points={punti(m.vertici)}
          fill="#132830"
          stroke="#b9ccd3"
          strokeWidth={0.7}
        />
      ))}
      {sagomeOstacoliEdificio(edificio, piano).map((o) => (
        <polygon
          key={o.id}
          points={punti(o.vertici)}
          fill="#e5a45155"
          stroke="#ffbe66"
          strokeWidth={1}
          strokeDasharray="3 2"
        />
      ))}
    </svg>
  );
}
type Props = {
  piano: DisegnoCommercialeFv;
  runtime: RilievoRuntime;
  potenzaModuloW: number;
  modificabile: boolean;
  onChange: (p: DisegnoCommercialeFv) => void;
  riepilogoProposta?: FvDisegnoPreventivoProps["riepilogoProposta"];
  stimaProduzione?: (p: DisegnoCommercialeFv) => number | null;
  faldaFissa?: string;
  richiestiIniziali?: number;
};
export function SceltaPosaLocale({
  piano,
  runtime,
  potenzaModuloW,
  modificabile,
  onChange,
  riepilogoProposta,
  stimaProduzione,
  faldaFissa,
  richiestiIniziali,
}: Props) {
  const t = useT();
  const [falda, setFalda] = useState(
      faldaFissa ?? piano.pannelli[0]?.faldaId ?? piano.falde[0]?.id ?? "",
    ),
    [richiesti, setRichiesti] = useState(
      richiestiIniziali ??
        Math.max(
          1,
          piano.pannelli.filter(
            (m) =>
              m.faldaId ===
              (faldaFissa ?? piano.pannelli[0]?.faldaId ?? piano.falde[0]?.id),
          ).length,
        ),
    ),
    [scelta, setScelta] = useState<string | null>(null),
    [nota, setNota] = useState("");
  const [obiettivo, imposta] = useState<ObiettivoPosa>("energia");
  const [quota, cambiaQuota] = useState(55);
  const [tutte, confronta] = useState(false);
  const faldaId = piano.falde.some((f) => f.id === falda)
    ? falda
    : (piano.falde[0]?.id ?? "");
  const libera = !piano.pannelli.some((m) => m.faldaId === faldaId);
  const confrontabili =
    !faldaFissa &&
    libera &&
    piano.falde.filter((f) => !piano.pannelli.some((m) => m.faldaId === f.id))
      .length > 1;
  const alternative = useMemo(
    () =>
      piano.falde
        .filter(
          (f) =>
            f.id === faldaId ||
            (tutte &&
              confrontabili &&
              !piano.pannelli.some((m) => m.faldaId === f.id)),
        )
        .flatMap((f) =>
          propostePosa(piano, f.id, richiesti).map((proposta) => ({
            proposta,
            f,
            key: f.id + ":" + proposta.id,
          })),
        ),
    [piano, faldaId, richiesti, tutte, confrontabili],
  );
  const stime = useMemo(
    () =>
      alternative.map((a) => {
        const r = riepilogoProposta?.(a.proposta.piano);
        return {
          ...a,
          stima: {
            kwp: r?.kwp ?? 0,
            totale: r?.totale ?? null,
            ...r,
            produzione: stimaProduzione?.(a.proposta.piano) ?? r?.produzione,
          },
        };
      }),
    [alternative, riepilogoProposta, stimaProduzione],
  );
  const { righe, criterio } = classificaPose(stime, quota, obiettivo);
  const prima = righe[0],
    attiva = righe.find((r) => r.key === scelta) ?? prima,
    visibile = attiva?.proposta,
    attuale = firmaPosa(piano),
    piuModuli = Math.max(...righe.map((r) => r.moduli), 0);
  const criteri = {
    energia: t("Produzione annua"),
    risparmio: t("Risparmio annuo"),
    rendimento: t("Risparmio per euro investito"),
    moduli: t("Numero di moduli"),
  };
  return (
    <section
      className="fv-roof-comparison rounded-2xl border border-emerald-100 bg-white p-4 sm:p-6"
      aria-label={t("Confronto disposizioni pannelli")}
    >
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
        {t("Scegli la posa sulla copertura")}
      </p>
      <h2 className="mt-2 text-xl font-bold text-slate-800">
        {t("Confronta le disposizioni")}
      </h2>
      <p className="mt-2 text-sm text-slate-600">
        {t(
          "Le alternative rispettano contorno, bordo impostato e zone escluse. Cambia l’anteprima, poi usa la posa scelta per aggiornare quantità e preventivo. I moduli sulle altre falde restano conservati.",
        )}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        {!faldaFissa && (
          <label className="text-sm">
            {t("Falda")}
            <UniformSelect
              className="ml-2 rounded-lg border p-2"
              aria-label={t("Falda per confronto pose")}
              value={faldaId}
              onChange={(e) => {
                setFalda(e.target.value);
                confronta(false);
                setScelta(null);
                setNota("");
              }}
            >
              {piano.falde.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </UniformSelect>
          </label>
        )}
        <label className="text-sm">
          {t("Moduli desiderati sulla falda")}
          <input
            className="ml-2 w-20 rounded-lg border p-2"
            aria-label={t("Moduli desiderati confronto")}
            type="number"
            min={1}
            max={500}
            step={1}
            value={richiesti}
            onChange={(e) => {
              setRichiesti(Number(e.target.value));
              setScelta(null);
              setNota("");
            }}
          />
        </label>
        <span className="self-center text-xs text-slate-500">
          {t("Bordo {valore} cm · intermodulo {valore2} cm", {
            valore: String(num(piano.distanzaBordo * 100) ?? ""),
            valore2: String(num(piano.spazioModuli * 100) ?? ""),
          })}
        </span>
      </div>
      <div className="my-4 space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-4">
          <label>
            {t("Ottimizza per")}
            <UniformSelect
              className="ml-2 rounded-lg border p-2"
              value={obiettivo}
              onChange={(e) => {
                imposta(e.target.value as ObiettivoPosa);
                setScelta(null);
              }}
            >
              {Object.entries(criteri).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </UniformSelect>
          </label>
          <label>
            {t("Autoconsumo ipotizzato")} · {quota}%{" "}
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={quota}
              onChange={(e) => {
                cambiaQuota(+e.target.value);
                setScelta(null);
              }}
            />
          </label>
          {confrontabili && (
            <label>
              <input
                type="checkbox"
                checked={tutte}
                onChange={(e) => {
                  confronta(e.target.checked);
                  setScelta(null);
                }}
              />{" "}
              {t("Confronta tutte le falde libere")}
            </label>
          )}
        </div>
        {prima && (
          <p role="status" className="font-semibold text-emerald-800">
            {criteri[criterio]} · {prima.f.nome} · {prima.proposta.titolo}{" "}
            {prima.energia != null && (
              <>
                {" "}
                · {num(Math.round(prima.energia))} kWh/{t("anno")}
              </>
            )}
            {prima.risparmio != null && (
              <>
                {" "}
                · {eur(prima.risparmio)}/{t("anno")}
              </>
            )}
          </p>
        )}
        {prima && criterio !== obiettivo && (
          <p className="text-orange-800">
            {t(
              "Dati incompleti per il criterio richiesto. Confronto basato su",
            )}{" "}
            {criteri[criterio].toLowerCase()}.
          </p>
        )}
        <p className="text-xs text-slate-600">
          {t(
            "Solo per il confronto: il risparmio usa il consumo annuo e il costo evitabile, senza valorizzare l’energia ceduta. La quota ipotizzata non cambia il preventivo.",
          )}
        </p>
      </div>
      <div
        className="fv-roof-comparison-grid"
        role="group"
        aria-label={t("Alternative di posa")}
      >
        {righe.map((r) => {
          const geometria = piano.mappa?.falde.find((f) => f.id === r.f.id);
          const p = r.proposta,
            selezionata = r.key === attiva?.key,
            applicata = firmaPosa(p.piano) === attuale,
            riepilogo = r.stima,
            produzione = r.energia,
            kwp = (p.piano.pannelli.length * potenzaModuloW) / 1000;
          return (
            <button
              key={r.key}
              aria-pressed={selezionata}
              aria-label={
                t("Anteprima {titolo}", { titolo: String(p.titolo ?? "") }) +
                (tutte ? " · " + r.f.nome : "")
              }
              onClick={() => {
                setScelta(r.key);
                setNota("");
              }}
              className={`fv-roof-proposal rounded-xl border-2 p-3 text-left transition-colors ${selezionata ? "border-emerald-700 bg-emerald-50" : "border-slate-200 bg-white"}`}
            >
              <div className="mb-2 flex min-h-6 justify-between gap-2 text-xs font-semibold">
                <span className="text-emerald-800">
                  {applicata
                    ? t("Nella bozza")
                    : r.key === prima?.key
                      ? t("Prima per criterio")
                      : t("Alternativa")}
                </span>
                <span className="text-slate-500">
                  {t("{moduliFalda} / {richiesti} richiesti", {
                    moduliFalda: String(p.moduliFalda ?? ""),
                    richiesti: String(p.richiesti ?? ""),
                  })}
                </span>
              </div>
              <FotoProposta
                runtime={runtime}
                piano={p.piano}
                faldaId={r.f.id}
              />
              <h3 className="mt-3 text-base font-bold">
                {r.f.nome} · {p.titolo}
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                {p.descrizione}
              </p>
              <p className="mt-3 text-lg font-bold text-emerald-800">
                {potenzaModuloW > 0
                  ? `${num(kwp)} kWp`
                  : t("Potenza da definire")}{" "}
                <span className="text-xs font-normal text-slate-500">
                  {t("· {n} moduli totali", { n: p.piano.pannelli.length })}
                </span>
              </p>
              <div className="mt-2 border-t border-slate-200 pt-2 text-xs leading-6 text-slate-600">
                {geometria && (
                  <p>
                    {t("Azimut")} {num(geometria.azimut)}° · {t("Inclinazione")}{" "}
                    {num(geometria.inclinazione)}°{" "}
                    {geometria.inclinazioneStimata ? t("(stimata)") : ""}
                  </p>
                )}
                {riepilogo.ombra != null && produzione != null && (
                  <p>
                    {t("Perdita per ombre inclusa")} ·{" "}
                    {num(Math.min(0.6, Math.max(0, riepilogo.ombra)) * 100)}%
                  </p>
                )}
                <p>
                  {t("Produzione:")}{" "}
                  <strong>
                    {produzione !== null
                      ? t("{valore} kWh/anno", {
                          valore: String(num(Math.round(produzione)) ?? ""),
                        })
                      : t("da ricalcolare nella bozza")}
                  </strong>
                </p>
                <p>
                  {t("Risparmio stimato")} ·{" "}
                  <strong>
                    {r.risparmio != null
                      ? eur(r.risparmio) + "/" + t("anno")
                      : "—"}
                  </strong>
                </p>
                <p>
                  {t("Risparmio annuo / prezzo")} ·{" "}
                  {r.rendimento != null ? num(r.rendimento * 100) + "%" : "—"}
                </p>
                <p>
                  {t("Totale IVA inclusa:")}{" "}
                  <strong>
                    {riepilogo?.totale != null
                      ? eur(riepilogo.totale)
                      : t("da definire")}
                  </strong>
                </p>
              </div>
              {p.moduliFalda < richiesti && (
                <p className="mt-2 text-xs text-orange-800">
                  {t(
                    "Questa proposta inserisce {moduliFalda} dei {richiesti} moduli desiderati.",
                    {
                      moduliFalda: String(p.moduliFalda ?? ""),
                      richiesti: String(richiesti ?? ""),
                    },
                  )}
                </p>
              )}
            </button>
          );
        })}
      </div>
      {!righe.length ? (
        <p role="status" className="mt-4 text-sm text-orange-800">
          {t(
            "Nessuna posa disponibile con questi dati. Scegli da 1 a 500 moduli e verifica falda, misure e ingombri. Per file inclinate usa la funzione Capannone.",
          )}
        </p>
      ) : (
        visibile && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-800 p-4 text-white">
            <div>
              <strong>
                {attiva.f.nome} ·{" "}
                {t("{titolo} · {moduliFalda} moduli sulla falda", {
                  titolo: String(visibile.titolo ?? ""),
                  moduliFalda: String(visibile.moduliFalda ?? ""),
                })}
              </strong>
              <p className="mt-1 text-xs text-slate-200">
                {firmaPosa(visibile.piano) === attuale
                  ? t("Questa geometria è già nella bozza.")
                  : t(
                      "Stai confrontando un’anteprima: la bozza resta invariata fino all’applicazione.",
                    )}{" "}
                {visibile.moduliFalda === piuModuli
                  ? t("È tra le proposte con più moduli di questo confronto.")
                  : visibile.id === "compatta"
                    ? t(
                        "Privilegia la regolarità rispetto al numero di moduli.",
                      )
                    : t(
                        "Questa alternativa dispone meno moduli della proposta più capiente del confronto.",
                      )}
              </p>
            </div>
            <button
              className="rounded-lg bg-emerald-500 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50"
              disabled={!modificabile || firmaPosa(visibile.piano) === attuale}
              onClick={() => {
                onChange(visibile.piano);
                setNota(firmaPosa(visibile.piano));
              }}
            >
              {t("Usa questa disposizione")}
            </button>
          </div>
        )
      )}
      {nota === attuale && (
        <p
          role="status"
          className="mt-3 text-sm font-semibold text-emerald-800"
        >
          {t(
            "Disposizione applicata: foto, quantità, potenza e preventivo aggiornati.",
          )}
        </p>
      )}
      <p className="mt-3 text-xs leading-5 text-slate-500">
        {t(
          "Sulla stessa falda, a parità di moduli, verticale e orizzontale hanno la stessa stima energetica. La perdita per ombre impostata è comune all’impianto. Le ombre sui singoli moduli richiedono un rilievo dedicato. Il numero ottenuto è una proposta geometrica, non una capacità certificata.",
        )}
      </p>
    </section>
  );
}
