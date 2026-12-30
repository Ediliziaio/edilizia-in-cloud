import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  budgetServizi,
  proiezioniCosto,
  type VoceBudget,
} from "@/lib/admin/budgetServizi";
import type { Salute } from "./data";
import { indirizzoSalute, type Problema } from "./problemi";

const valuta = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const euro = (cent: number | null) =>
  cent === null ? "Non disponibile" : valuta.format(cent / 100);
const max = 500_000;
const esempio: VoceBudget[] = [
  {
    azienda: "A",
    servizio: "AI",
    unita: 500,
    incluse: 100,
    microEuro: 10000,
    fissiCent: 100,
    budgetCent: 1000,
  },
  {
    azienda: "A",
    servizio: "SMS",
    unita: 80,
    incluse: 0,
    microEuro: 50000,
    fissiCent: 0,
    budgetCent: 500,
  },
  {
    azienda: "B",
    servizio: "OCR",
    unita: 200,
    incluse: 100,
    microEuro: 10000,
    fissiCent: 0,
    budgetCent: 100,
  },
  {
    azienda: "B",
    servizio: "Storage",
    unita: 200,
    incluse: 10,
    microEuro: null,
    fissiCent: 0,
    budgetCent: 3000,
  },
];
const box = "rounded-xl border bg-card p-4";
const button =
  "rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:ring-2";
function Simulatore() {
  const [voci, setVoci] = useState<VoceBudget[]>([]);
  const [origine, setOrigine] = useState("");
  const [errore, setErrore] = useState(false);
  const [azienda, seleziona] = useState("");
  const [indice, cambia] = useState(0);
  const [limite, mostra] = useState(20);
  const versione = useRef(0);
  function carica(righe: VoceBudget[], fonte: string) {
    versione.current++;
    setErrore(false);
    setVoci(righe);
    setOrigine(fonte);
    seleziona("");
    cambia(0);
    mostra(20);
  }
  async function importa(file: File) {
    carica([], "Lettura in corso…");
    const corrente = versione.current;
    try {
      if (file.size > max) throw Error();
      const testo = await file.text();
      if (corrente !== versione.current) return;
      carica(budgetServizi.parse(JSON.parse(testo)), "File locale");
    } catch {
      if (corrente === versione.current) {
        carica([], "");
        setErrore(true);
      }
    }
  }
  const aziende = useMemo(
    () => Array.from(new Set(voci.map((v) => v.azienda))).sort(),
    [voci],
  );
  const righe = useMemo(
    () =>
      voci
        .filter((v) => !azienda || v.azienda === azienda)
        .map((v) => ({ ...v, ...proiezioniCosto(v)[indice] }))
        .sort((a, b) => (b.livello ?? 0) - (a.livello ?? 0)),
    [voci, azienda, indice],
  );
  const totale = righe.reduce<number | null>(
    (somma, r) =>
      somma === null || r.costoCent === null ? null : somma + r.costoCent,
    0,
  );
  const allarmi = righe.filter((r) => r.livello !== null);
  return (
    <section className={box + " space-y-4"} aria-label="Simulazione dei costi">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Budget per azienda e servizio</h2>
        <Link to="/admin/consumi" className="text-sm underline">
          Apri i consumi registrati
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">
        Simulazione mensile in sola lettura. Avvisi al 50%, 80% e 100%. I dati
        restano in memoria in questa scheda. Nessun blocco o invio automatico.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={button}
          onClick={() => carica(esempio, "Esempio con valori fittizi")}
        >
          Prova con A e B
        </button>
        <label className={button + " cursor-pointer focus-within:ring-2"}>
          Importa JSON locale
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void importa(file);
            }}
          />
        </label>
        {origine && (
          <button
            type="button"
            className={button}
            onClick={() => carica([], "")}
          >
            Svuota
          </button>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">Formato e calcolo</summary>
        <p className="my-2">
          Massimo 500 kB e 2.000 righe. Una riga per azienda e servizio dello
          stesso mese. Usa alias, senza dati personali. Indica il prezzo in
          microeuro per unità extra e i costi fissi e il budget in centesimi.
          Usa null per prezzo o budget sconosciuto. Le quote incluse e i costi
          fissi restano invariati. Evita di conteggiare due volte lo stesso
          costo.
        </p>
        <pre className="whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
          {JSON.stringify([esempio[0]], null, 2)}
        </pre>
      </details>
      {errore && (
        <p role="alert">
          File non valido. Controlla formato, dimensione e duplicati per azienda
          e servizio.
        </p>
      )}
      <p role="status" className="text-sm font-medium">
        {origine}
      </p>
      {voci.length > 0 && (
        <>
          <div className="flex flex-wrap gap-3">
            <label className="min-w-0 text-sm">
              Azienda
              <select
                className="ml-2 max-w-52 rounded border bg-background p-2"
                value={azienda}
                onChange={(e) => {
                  seleziona(e.target.value);
                  mostra(20);
                }}
              >
                <option value="">Tutte</option>
                {aziende.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <div
              role="group"
              aria-label="Volume mensile"
              className="flex gap-1"
            >
              {[1, 3, 10].map((x, i) => (
                <button
                  type="button"
                  key={x}
                  className={button + " aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"}
                  aria-pressed={i === indice}
                  onClick={() => cambia(i)}
                >
                  {x}×
                </button>
              ))}
            </div>
          </div>
          <div aria-live="polite" className="text-sm">
            Costo mensile stimato · <strong>{euro(totale)}</strong>
            <br />
            {allarmi.length === 1 ? "Una voce in soglia" : allarmi.length + " voci in soglia"}
            {totale === null ? " · Manca almeno un prezzo" : ""}
          </div>
          <ul className="divide-y">
            {righe.slice(0, limite).map((r) => (
              <li
                className="grid items-center gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-3"
                key={JSON.stringify([r.azienda, r.servizio])}
              >
                <span className="break-all font-medium">
                  {r.azienda} · {r.servizio}
                </span>
                <span>
                  {euro(r.costoCent)} /{" "}
                  {r.budgetCent === null ? "Nessun budget" : euro(r.budgetCent)}
                </span>
                <strong className={r.livello === 100 ? "text-red-800 dark:text-red-300" : ""}>
                  {r.costoCent === null
                    ? "Prezzo mancante"
                    : r.budgetCent === null
                      ? "Da configurare"
                      : r.livello
                        ? "Soglia " + r.livello + "% raggiunta"
                        : "Sotto soglia"}
                </strong>
              </li>
            ))}
          </ul>
          {righe.length > limite && (
            <button
              type="button"
              className={button}
              onClick={() => mostra(limite + 20)}
            >
              Mostra altre voci
            </button>
          )}
        </>
      )}
    </section>
  );
}

export default function Continuita({
  salute,
  problemi,
  parziale,
}: {
  salute?: Salute;
  problemi: Problema[];
  parziale: boolean;
}) {
  const r = salute?.riepilogo;
  const azioni = problemi.filter((p) => p.gravita !== "da-osservare");
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Continuità del servizio</h2>
      {(!r || parziale) && (
        <p role="status">
          Verifica incompleta. Alcuni dati possono mancare o non essere
          aggiornati.
        </p>
      )}
      {r && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["Errori delle funzioni · 24 ore", r.errori_edge_24h],
            ["Lavori con errori", r.job_con_errori],
            ["Aziende attive · 24 ore", r.aziende_attive_24h],
          ].map(([label, n]) => (
            <div key={label} className={box}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="text-2xl font-semibold tabular-nums">{n ?? "—"}</p>
            </div>
          ))}
        </div>
      )}
      {r && (
        <section className={box}>
          <h2 className="font-semibold">Interventi prioritari</h2>
          {!parziale && !azioni.length && (
            <p className="text-sm">Nessun intervento urgente o da sistemare.</p>
          )}
          <ul className="divide-y">
            {azioni.slice(0, 5).map((p) => (
              <li key={p.id} className="space-y-1 py-3 text-sm">
                <strong>
                  {p.gravita === "urgente" ? "Urgente" : "Da sistemare"} ·{" "}
                  {p.titolo}
                </strong>
                <p>{p.effetto}</p>
                {p.rimedio && <p>{p.rimedio}</p>}
                {p.vai && (
                  <Link className="underline" to={indirizzoSalute(p.vai)}>
                    Apri dettaglio · {p.titolo}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          {azioni.length > 5 && (
            <Link to="/admin/salute" className="text-sm underline">
              Vedi tutti gli interventi
            </Link>
          )}
        </section>
      )}
      <Simulatore />
    </div>
  );
}
