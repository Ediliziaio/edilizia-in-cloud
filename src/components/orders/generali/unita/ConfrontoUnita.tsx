import { useState } from "react";
import type { UnitaGenerale } from "@/lib/orders/generali/unita";
import {
  NOMI_CRITERIO,
  type ContiUnita,
} from "@/lib/orders/generali/unitaConti";
import {
  confrontoUnita,
  lordoScenario,
} from "@/lib/orders/generali/confrontoUnita";
import "./confrontoUnita.css";

const formato = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const eur = (v?: number | null) => (v == null ? "—" : formato.format(v));
const percentuale = (v?: number | null, p?: number | null) =>
  v == null || !p
    ? ""
    : (v / p).toLocaleString("it-IT", {
        style: "percent",
        maximumFractionDigits: 1,
      });
interface Props {
  unita: UnitaGenerale[];
  conti: ContiUnita;
  budget: number | null;
  origine: string;
}

export function ConfrontoUnita({ unita, conti, budget, origine }: Props) {
  const [minimi, setMinimi] = useState<Record<string, string>>({});
  const [iva, setIva] = useState("scheda");
  const [scelta, setScelta] = useState("");
  const righe = confrontoUnita(unita, conti, budget);
  const r = righe.find((x) => x.u.orderId === scelta) ?? righe[0];
  if (!r || conti.costiComuni == null) return null;
  const aliquota = (u: UnitaGenerale) =>
    iva === "scheda" ? (u.aliquotaIva ?? null) : Number(iva);
  const vendute = righe.filter((x) => x.vendita != null);
  const tot = vendute.reduce((s, x) => s + x.vendita!, 0);
  const lordo = vendute.some((x) => aliquota(x.u) == null)
    ? null
    : vendute.reduce((s, x) => s + lordoScenario(x.vendita, aliquota(x.u))!, 0);
  const c = r.c;
  return (
    <section
      className="eic-confronto"
      aria-label="Confronto economico delle unità"
    >
      <div className="ec-head">
        <strong>Costi e margini · {righe.length} unità</strong>
        <label>
          Simula IVA{" "}
          <select value={iva} onChange={(e) => setIva(e.target.value)}>
            <option value="scheda">Da scheda</option>
            <option value="0">Esente (ipotesi)</option>
            <option value="4">4%</option>
            <option value="10">10%</option>
            <option value="22">22%</option>
          </select>
        </label>
      </div>
      <p>
        {origine} · Riparto {NOMI_CRITERIO[conti.criterio]}. La stima ripartisce
        l’intero costo del piano con gli stessi pesi dei costi comuni. È una
        simulazione, anche se il piano contiene costi specifici di una singola
        unità.
      </p>
      <p>
        <b>Vendite confermate</b> {vendute.length} su {righe.length} · Netto{" "}
        {eur(tot)} · Con IVA {eur(lordo)}. Le unità libere e prenotate restano
        escluse.
      </p>
      <div className="ec-detail" aria-live="polite">
        <strong>
          {r.u.sigla} ·{" "}
          {r.u.rogito != null
            ? "Rogito"
            : r.u.trattato != null
              ? "Trattativa"
              : "Listino"}{" "}
          {eur(r.prezzo)} {c?.varianti ? "(varianti incluse)" : ""}
        </strong>
        <p>
          Costi diretti {eur(c?.costoDiretto)} + ereditati{" "}
          {eur(c?.costoEreditato)} + provvigioni {eur(c?.provvigione)} + quota
          comune {eur(c?.quotaComuni)} ({percentuale(c?.peso, conti.pesoTotale)}{" "}
          di {eur(conti.costiComuni)}).
        </p>
        <p>
          Con i costi attribuiti oggi · {eur(r.prezzo)} − {eur(r.registrato)} ={" "}
          <b>
            {eur(c?.margine)} {percentuale(c?.margine, r.prezzo)}
          </b>
        </p>
        <p>
          Con il costo del piano · {eur(r.prezzo)} − {eur(r.stimato)} ={" "}
          <b>
            {eur(r.margine)} {percentuale(r.margine, r.prezzo)}
          </b>
        </p>
        <p>
          Il margine percentuale si calcola sul prezzo netto. Gli incassi non
          entrano nel calcolo.{" "}
          {conti.criterio === "prezzo" &&
            "Se tutti i costi sono comuni, il riparto per prezzo produce percentuali uguali a parità di condizioni."}
        </p>
      </div>
      <p>
        Seleziona un’unità per vedere il calcolo. Minimi e IVA sono prove
        temporanee. Chiudendo il confronto si azzerano. Gli importi sono netti
        salvo l’ultima colonna.
      </p>
      <div className="ec-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Unità",
                "Listino",
                "Minimo di prova",
                "Costi attribuiti",
                "Costo da piano",
                "Vendita confermata",
                "Margine oggi",
                "Margine da piano",
                "Prezzo con IVA",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {righe.map((x) => {
              const id = x.u.orderId,
                m = minimi[id] ?? "";
              const err = m !== "" && !/^\d{1,10}([,.]\d{1,2})?$/.test(m);
              const min = Number(m.replace(",", "."));
              return (
                <tr key={id} data-scelta={id === r.u.orderId}>
                  <td>
                    <button
                      type="button"
                      onClick={() => setScelta(id)}
                      aria-pressed={id === r.u.orderId}
                    >
                      {x.u.sigla}
                    </button>
                  </td>
                  <td>{eur(x.u.listino)}</td>
                  <td>
                    <input
                      aria-label={"Minimo di prova " + x.u.sigla}
                      value={m}
                      inputMode="decimal"
                      aria-invalid={err}
                      placeholder="—"
                      onFocus={() => setScelta(id)}
                      onChange={(e) =>
                        setMinimi({ ...minimi, [id]: e.target.value })
                      }
                    />
                    {err ? (
                      <small>Importo non valido</small>
                    ) : m && x.prezzo != null && min > x.prezzo ? (
                      <small>Sotto il minimo</small>
                    ) : m && x.stimato != null && min < x.stimato ? (
                      <small>Minimo sotto costo</small>
                    ) : null}
                  </td>
                  <td>{eur(x.registrato)}</td>
                  <td>{eur(x.stimato)}</td>
                  <td>{eur(x.vendita)}</td>
                  <td>{eur(x.c?.margine)}</td>
                  <td>{eur(x.margine)}</td>
                  <td>
                    {eur(lordoScenario(x.prezzo, aliquota(x.u)))}{" "}
                    <span>
                      {aliquota(x.u) != null
                        ? aliquota(x.u) + "%"
                        : "IVA da verificare"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
