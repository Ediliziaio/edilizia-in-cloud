import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiCostiRapportini } from "@/lib/campo/colonneRapportino";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { progressiviGrafico, serieGrafico, type PuntoConto } from "@/lib/orders/graficoConto";

export type FontiAndamento = {
  azienda: string;
  ordine: string;
  ambito: string;
  personale: boolean;
  sal: PuntoConto[];
  ordini?: PuntoConto[];
};

export function AndamentoConto({ fonti, previsione }: { fonti: FontiAndamento; previsione: number | null }) {
  const t = useT();
  const { azienda, ordine, ambito, personale, sal } = fonti;
  const [mensile, imposta] = useState(true);
  const [scelta, scegli] = useState<string>();
  const storico = useQuery({
    queryKey: ["commessa-margini-settimana", azienda, ordine, ambito],
    staleTime: 60000,
    gcTime: 0,
    retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc("commessa_margini_settimanali" as never, { p_company: azienda, p_order: ordine } as never)
        .setHeader("x-azienda-scheda", azienda)
        .abortSignal(signal);
      if (error) throw error;
      return data as unknown as { giorno: string; margine: number | null }[];
    },
  });
  const ore = useQuery({
    queryKey: ["grafico-rapportini", azienda, ordine, ambito],
    enabled: personale,
    staleTime: 30000,
    gcTime: 0,
    retry: 1,
    queryFn: async ({ signal }) =>
      (await leggiCostiRapportini({ orderId: ordine }, signal))
        .filter((r) => r.stato === "approvato" && r.order_id === ordine)
        .map((r) => ({ giorno: r.data_lavoro, valore: r.costo_manodopera })),
  });
  const osservazioni = [
    { nome: t("SAL confermato"), col: "#235fa5", dati: serieGrafico(sal, mensile) },
    {
      nome: t("Ordini di acquisto") + " · " + t("Cumulato"),
      col: "#8060ba",
      cumulato: true,
      dati: serieGrafico(fonti.ordini ?? [], mensile, true),
    },
    {
      nome: t("Costo manodopera") + " · " + t("Cumulato"),
      col: "#d47323",
      cumulato: true,
      dati: serieGrafico(personale ? (ore.data ?? []) : [], mensile, true),
    },
    {
      nome: t("Contratto meno costi e impegni"),
      col: "#098575",
      dati: serieGrafico(
        (storico.data ?? []).map((r) => ({ giorno: r.giorno, valore: r.margine })),
        mensile,
      ),
    },
  ].filter((s) => s.dati.size);
  const periodi = [...new Set(osservazioni.flatMap((s) => Array.from(s.dati.keys())))].sort();
  const serie = osservazioni.map((s) => (s.cumulato ? { ...s, dati: progressiviGrafico(s.dati, periodi) } : s));
  const attivo = scelta && periodi.includes(scelta) ? scelta : periodi.at(-1);
  const unita = mensile ? t("Mese") : t("Settimana");
  const data = (k: string) =>
    new Date(k + (mensile ? "-01" : "") + "T12:00:00").toLocaleDateString(intlCampo(), {
      day: mensile ? undefined : "2-digit",
      month: "short",
      year: "2-digit",
    });
  const valori = serie.flatMap((s) => Array.from(s.dati.values(), (r) => r.valore ?? 0));
  const sopra = Math.max(0, ...valori, previsione ?? 0);
  const sotto = Math.min(0, ...valori, previsione ?? 0);
  const y = (n: number) => 118 - (105 * (n - sotto)) / (sopra - sotto || 1);
  const tempo = (k: string) => Date.parse(mensile ? k + "-01" : k);
  const x = (k: string) =>
    periodi.length === 1
      ? 260
      : 14 + (492 * (tempo(k) - tempo(periodi[0]))) / (tempo(periodi.at(-1)!) - tempo(periodi[0]));
  const vicini = (a: string, b: string) => tempo(b) - tempo(a) <= (mensile ? 31 : 7) * 86400000;
  return (
    <div className="text-xs">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          {[false, true].map((m) => (
            <button
              type="button"
              className="min-h-9 rounded-md px-3 aria-pressed:bg-muted aria-pressed:font-bold"
              key={String(m)}
              aria-pressed={mensile === m}
              onClick={() => {
                imposta(m);
                scegli(undefined);
              }}
            >
              {m ? t("Mese") : t("Settimana")}
            </button>
          ))}
        </div>
        {attivo && (
          <b>
            {unita} · {data(attivo)}
          </b>
        )}
      </div>
      {(storico.isPending || (personale && ore.isPending)) && <p role="status">{t("Aggiornamento in corso…")}</p>}
      {storico.isError && (
        <button type="button" className="underline" onClick={() => void storico.refetch()}>
          {t("Storico")} · {t("Riprova")}
        </button>
      )}
      {personale && ore.isError && (
        <button type="button" className="underline" onClick={() => void ore.refetch()}>
          {t("Rapportini")} · {t("Riprova")}
        </button>
      )}
      {!attivo && !storico.isPending && (!personale || !ore.isPending) && (
        <p className="py-4 text-center text-muted-foreground">{t("Nessun dato")}</p>
      )}
      {attivo && (
        <div className="grid items-center gap-4 md:grid-cols-[minmax(0,3fr)_minmax(180px,2fr)]">
          <div className="min-w-0">
            <div className="text-[11px] tabular-nums text-muted-foreground">{formatCurrency(sopra)}</div>
            <svg viewBox="0 0 520 132" className="w-full" aria-hidden="true">
              {[13, 65, 118, y(0)].map((h, i) => (
                <path key={i} d={`M14 ${h} H506`} stroke="currentColor" opacity={i === 3 ? 0.3 : 0.1} />
              ))}
              {previsione != null && (
                <path d={`M14 ${y(previsione)} H506`} stroke="#64748b" strokeWidth="2" strokeDasharray="6 5" />
              )}
              <path d={`M${x(attivo)} 4 V126`} stroke="currentColor" strokeDasharray="3 4" opacity=".45" />
              {serie.map((s) =>
                Array.from(s.dati.entries()).map(([k, p], i, righe) => {
                  if (p.valore == null) return null;
                  const prev = righe[i - 1];
                  return (
                    <g key={s.nome + k}>
                      {prev && prev[1].valore != null && vicini(prev[0], k) && (
                        <line
                          x1={x(prev[0])}
                          y1={y(prev[1].valore)}
                          x2={x(k)}
                          y2={y(p.valore)}
                          stroke={s.col}
                          strokeWidth="3"
                        />
                      )}
                      <circle
                        cx={x(k)}
                        cy={y(p.valore)}
                        r={k === attivo ? 6 : 4}
                        fill={s.col}
                        stroke="white"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                }),
              )}
              {periodi.map((k, i) => {
                const a = i ? (x(periodi[i - 1]) + x(k)) / 2 : 0;
                const b = i === periodi.length - 1 ? 520 : (x(periodi[i + 1]) + x(k)) / 2;
                return (
                  <rect
                    key={k}
                    x={a}
                    width={b - a}
                    height={132}
                    fill="transparent"
                    onPointerEnter={() => scegli(k)}
                    onClick={() => scegli(k)}
                  />
                );
              })}
            </svg>
            <div className="text-[11px] tabular-nums text-muted-foreground">{formatCurrency(sotto)}</div>
            {periodi.length > 1 && (
              <>
                <input
                  className="w-full accent-blue-800"
                  type="range"
                  min="0"
                  max={periodi.length - 1}
                  aria-label={unita}
                  aria-valuetext={data(attivo)}
                  value={periodi.indexOf(attivo)}
                  onChange={(e) => scegli(periodi[Number(e.target.value)])}
                />
                <div className="flex justify-between">
                  <span>{data(periodi[0])}</span>
                  <span>{data(periodi.at(-1)!)}</span>
                </div>
              </>
            )}
          </div>
          <dl className="space-y-2 tabular-nums" aria-live="polite">
            {serie.map((s) => (
              <div key={s.nome} className="flex flex-wrap justify-between gap-1">
                <dt>
                  <i className="mr-2 inline-block size-2 rounded-full" style={{ background: s.col }} />
                  {s.nome}
                </dt>
                <dd className="font-semibold">
                  {s.dati.get(attivo)?.valore == null ? "—" : formatCurrency(s.dati.get(attivo)!.valore!)}
                </dd>
              </div>
            ))}
            {previsione != null && (
              <div className="flex flex-wrap justify-between gap-1">
                <dt>
                  <i className="mr-2 inline-block w-4 border-t-2 border-dashed border-slate-500 align-middle" />
                  {t("Margine diretto")} · {t("Fine lavori")}
                </dt>
                <dd>{formatCurrency(previsione)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
