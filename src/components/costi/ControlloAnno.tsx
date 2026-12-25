import { ProvaMargine } from "./ScenariAnno";
import { usePagheVerifica } from "@/hooks/usePagheVerifica";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { cgRpc } from "@/hooks/controlloGestione/cgRpc";
import type { CEriclassificato } from "@/hooks/controlloGestione/useCEriclassificato";
import { useCostiPersonale } from "@/hooks/useCostiPersonale";
import {
  type CedolinoVerifica,
  coperturaCedolini,
  molConBozze,
  verificaConsuntivo,
} from "@/lib/finance/controlloAnno";

import { formatCurrency } from "@/lib/formatters";
const euro = (n: number) => formatCurrency(n / 100);
const mesi = [
  "Gen",
  "Feb",
  "Mar",
  "Apr",
  "Mag",
  "Giu",
  "Lug",
  "Ago",
  "Set",
  "Ott",
  "Nov",
  "Dic",
];
function Copertura({
  company,
  anno,
  mese,
  righe,
}: {
  company: string;
  anno: number;
  mese: number;
  righe: CedolinoVerifica[];
}) {
  const persone = useCostiPersonale(company, new Date(anno, mese - 1, 1, 12));
  if (persone.isError || persone.isLoading)
    return <p>Copertura anagrafica da verificare.</p>;
  const dati = coperturaCedolini(persone.dipendenti, righe, mese);
  return (
    <>
      {dati.senza > 0 ? (
        <p className="font-medium text-orange-800">
          {dati.senza} dipendenti su {persone.dipendenti.length} senza cedolino
          visibile nel mese.
          {dati.senzaImporto > 0 && (
            <>
              {" "}
              Di questi, {dati.senzaImporto} non hanno il lordo in anagrafica.
            </>
          )}
        </p>
      ) : (
        persone.dipendenti.length > 0 && (
          <p>
            Copertura completa · {persone.dipendenti.length} dipendenti con
            cedolino nel periodo.
          </p>
        )
      )}
      {dati.doppi > 0 && (
        <p className="font-medium">
          {dati.doppi} lordi in bozza pari al doppio del mensile in anagrafica.
          Verifica le mensilità aggiuntive prima di confermare.
        </p>
      )}
    </>
  );
}
export function ControlloAnno({
  company,
  anno,
  mese,
  amministra,
  consuntivo,
}: {
  company: string;
  anno: number;
  mese: number;
  amministra: boolean;
  consuntivo: CEriclassificato;
}) {
  const { user } = useAuth();
  const [aperto, apri] = useState(false);
  const paghe = usePagheVerifica(company, anno, amministra);
  const report = useQuery({
    queryKey: ["cg", "verifica-12-mesi", company, anno, user?.id],
    enabled: aperto && !!user,
    staleTime: 60000,
    retry: false,
    queryFn: async ({ signal }) => {
      const righe = [];
      for (let m = 1; m <= 12; m++) {
        signal.throwIfAborted();
        const { data, error } = await cgRpc<CEriclassificato>(
          "cg_get_ce_safe",
          { p_anno: anno, p_mese_da: m, p_mese_a: m },
          signal,
        );
        if (error || !data) {
          righe.push(null);
          continue;
        }
        righe.push(verificaConsuntivo(data, company, anno, m));
      }
      return righe;
    },
  });
  const pagamenti =
    amministra && !paghe.isError && !paghe.isFetching
      ? paghe.data?.mesi
      : undefined;
  const p = pagamenti?.[mese - 1];
  let corrente;
  try {
    corrente = verificaConsuntivo(consuntivo, company, anno, mese);
  } catch {
    corrente = null;
  }
  const scenario =
    p && corrente && !corrente.scarti.length
      ? molConBozze(corrente.mol, corrente.personale, p)
      : null;
  const dati = report.data;
  const pronto =
    dati?.length === 12 && dati.every((r) => r && r.scarti.length === 0);
  return (
    <section className="my-3 space-y-2 rounded-lg border p-3">
      {!corrente && (
        <p role="alert">Voci incomplete o periodo non verificabile.</p>
      )}
      {corrente && corrente.scarti.length > 0 && (
        <p role="alert">
          Subtotali da verificare · {corrente.scarti.join(", ")}
        </p>
      )}
      {amministra && paghe.isError && (
        <p>Cedolini non disponibili per il confronto.</p>
      )}
      {corrente &&
        corrente.personale === 0 &&
        (!p?.bozze || p.definitivi > 0) && (
          <p
            role="status"
            className="rounded-md bg-orange-50 p-2 text-orange-950"
          >
            Personale a zero nel conto economico. Controlla cedolini e
            classificazione prima di usare il margine.
          </p>
        )}
      {p && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>
            {p.bozze > 0 && p.definitivi === 0
              ? "Personale ancora in bozza"
              : "Cedolini del periodo"}{" "}
            · {p.definitivi} emessi o pagati · {p.bozze} in bozza
          </strong>
          <a
            className="rounded-md border px-3 py-1.5"
            href={
              "/azienda/personale?tab=cedolini&anno=" + anno + "&mese=" + mese
            }
          >
            Apri cedolini ↗
          </a>
        </div>
      )}
      {p && paghe.data && (
        <Copertura
          company={company}
          anno={anno}
          mese={mese}
          righe={paghe.data.righe}
        />
      )}
      {p && p.bozze > 0 && (
        <div className="rounded-md bg-muted p-2">
          {p.stima == null ? (
            <p>
              Verifica importi e possibili duplicati prima di simulare le bozze.
            </p>
          ) : (
            <>
              <p>
                Bozze escluse dal consuntivo · Lordo {euro(p.lordo)} +
                contributi aziendali {euro(p.oneri)} + quota TFR {euro(p.tfr)} ={" "}
                <b>{euro(p.stima)}</b>
              </p>
              {scenario != null ? (
                <p>
                  MOL simulato dopo le bozze <b>{euro(scenario)}</b>. Le bozze
                  non modificano il consuntivo. La simulazione esclude la
                  rivalutazione del TFR e le eventuali paghe mancanti.
                </p>
              ) : (
                <p>
                  Controlla le quote già registrate prima di aggiungere le
                  bozze.
                </p>
              )}
            </>
          )}
        </div>
      )}
      {p && p.bozze > 0 && corrente && corrente.personale !== 0 && (
        <p>
          Nel consuntivo ci sono già {euro(corrente.personale)} di personale.
          Verifica i movimenti prima di integrare altre paghe.
        </p>
      )}
      <button
        type="button"
        className="rounded-md border bg-background px-3 py-1.5"
        aria-expanded={aperto}
        onClick={() => apri(!aperto)}
      >
        {aperto ? "Chiudi verifica" : "Verifica i 12 mesi"} · {anno}
      </button>
      {aperto &&
        (report.isFetching ? (
          <p role="status">Controllo i dodici consuntivi mensili…</p>
        ) : report.isError || !dati ? (
          <p role="alert">
            Controllo annuale non disponibile.{" "}
            <button onClick={() => void report.refetch()}>Riprova</button>
          </p>
        ) : (
          <>
            <div className="overflow-auto">
              <table className="w-full whitespace-nowrap text-right text-xs tabular-nums [&_td]:p-2 [&_th]:p-2">
                <thead>
                  <tr>
                    <th>Mese</th>
                    <th>Vendite</th>
                    <th>Personale CE</th>
                    <th>Da classificare</th>
                    <th>MOL registrato</th>
                    {pagamenti && <th>Bozze</th>}
                    <th>Subtotali</th>
                  </tr>
                </thead>
                <tbody>
                  {dati.map((r, i) => (
                    <tr className="border-t" key={i}>
                      <th>{mesi[i]}</th>
                      {r ? (
                        <>
                          <td>{euro(r.ricavi)}</td>
                          <td>{euro(r.personale)}</td>
                          <td>{euro(r.sospesi)}</td>
                          <td>{euro(r.mol)}</td>
                          {pagamenti && <td>{pagamenti[i].bozze}</td>}
                          <td>
                            {r.scarti.length
                              ? r.scarti.join(", ")
                              : pagamenti?.[i].bozze
                                ? "Quadrano · paghe in bozza"
                                : "Quadrano"}
                          </td>
                        </>
                      ) : (
                        <td colSpan={6}>Mese non disponibile</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pronto && (
              <ProvaMargine righe={dati.map((r) => r!)} paghe={pagamenti} />
            )}
            {pronto ? (
              <p>
                Vendite {euro(dati.reduce((s, r) => s + r!.ricavi, 0))} · Costi
                da classificare {euro(dati.reduce((s, r) => s + r!.sospesi, 0))}{" "}
                · Somma dei MOL mensili{" "}
                <b>{euro(dati.reduce((s, r) => s + r!.mol, 0))}</b>. La
                quadratura aritmetica non garantisce che tutte le spese siano
                state registrate.
              </p>
            ) : (
              <button onClick={() => void report.refetch()}>
                Mesi incompleti o scostamenti · Riprova
              </button>
            )}
          </>
        ))}
    </section>
  );
}
