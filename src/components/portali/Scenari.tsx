import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrency as euro } from "@/lib/formatters";
import { creaCsv } from "@/lib/periodoReport";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { economia, importo, simulazioneCassa } from "@/lib/portali/analisi";
import type { RigaPercorso } from "@/lib/agenzia/kpi";

const pannello = "rounded-xl border bg-card p-4 text-sm print:hidden";
const campo = "mt-1 h-10 min-w-0 text-base tabular-nums sm:text-sm";
const mostra = (n: number | null) => (n === null ? "—" : euro(n));
function Risultato({ titolo, importo, nota }: { titolo: string; importo: number; nota: string }) {
  return (
    <div
      role="status"
      className={`my-3 break-words rounded-lg border-l-4 px-3 py-2 ${importo < 0 ? "border-destructive bg-destructive/5" : "border-primary bg-primary/5"}`}
    >
      <p className="text-xs font-medium">{titolo}</p>
      <p className="text-xl font-semibold tabular-nums">{euro(importo)}</p>
      <p className="text-xs text-muted-foreground">{nota}</p>
    </div>
  );
}

export function Cassa() {
  const [v, cambia] = useState(Array<string>(7).fill(""));
  const [ritardo, ritarda] = useState(false);
  const valori = v.map(importo);
  const validi = valori.every((n, i) => n !== null && (!i || n >= 0));
  const righe = validi
    ? simulazioneCassa(
        Number(valori[0]),
        [1, 3, 5].map((i) => ({
          entrate: Number(valori[i]),
          uscite: Number(valori[i + 1]),
        })),
        ritardo,
      )
    : [];
  const minimo = righe.length ? righe.reduce((a, b) => (a.cassa <= b.cassa ? a : b)) : null;
  const scoperto = righe.find((r) => r.cassa < 0);
  function input(i: number, label: string) {
    return (
      <label className="block min-w-0 text-xs">
        {label}
        <Input
          inputMode="decimal"
          className={campo}
          placeholder="€"
          value={v[i]}
          aria-invalid={!!v[i] && (valori[i] === null || (i > 0 && Number(valori[i]) < 0))}
          onChange={(e) => cambia(v.map((x, j) => (i === j ? e.target.value : x)))}
        />
      </label>
    );
  }
  return (
    <details className={pannello}>
      <summary className="cursor-pointer font-semibold">Simula la liquidità a 30, 60 e 90 giorni</summary>
      <p className="my-3 text-muted-foreground">
        Inserisci il saldo disponibile e le previsioni di ogni intervallo in euro, senza separatori delle migliaia.
        Scrivi 0 se non prevedi movimenti. I dati restano in questa schermata.
      </p>
      {input(0, "Saldo iniziale")}
      {[0, 1, 2].map((i) => (
        <div key={i} className="mt-3 grid grid-cols-2 items-end gap-2 sm:grid-cols-3">
          {input(2 * i + 1, `Incassi giorni ${30 * i + 1}–${30 * i + 30}`)}
          {input(2 * i + 2, `Uscite giorni ${30 * i + 1}–${30 * i + 30}`)}
          <span className="col-span-2 break-words py-1 sm:col-span-1">
            Saldo a {30 * i + 30} gg{" "}
            <b className={righe[i]?.cassa < 0 ? "text-destructive" : ""}>{mostra(righe[i]?.cassa ?? null)}</b>
          </span>
        </div>
      ))}
      <label className="mt-3 flex items-center gap-2">
        <input type="checkbox" checked={ritardo} onChange={(e) => ritarda(e.target.checked)} />
        Ritarda tutti gli incassi di 30 giorni
      </label>
      {ritardo && <p className="mt-1 text-xs">Gli incassi dell’ultimo intervallo slittano oltre i 90 giorni.</p>}
      {minimo ? (
        <Risultato
          titolo={`Saldo minimo tra le tre scadenze · giorno ${minimo.giorni}`}
          importo={minimo.cassa}
          nota={
            scoperto
              ? `Primo saldo negativo a ${scoperto.giorni} giorni. Per coprire lo scoperto massimo servono ${euro(-minimo.cassa)}.`
              : "Nessun saldo negativo alle tre scadenze."
          }
        />
      ) : (
        <p className="my-2 text-muted-foreground">Completa gli importi. Solo il saldo può essere negativo.</p>
      )}
      <Button
        variant="outline"
        disabled={!validi}
        onClick={() =>
          scaricaCsv(
            "simulazione-liquidita.csv",
            creaCsv(
              ["Giorni", "Saldo iniziale", "Ritardo giorni", "Incassi", "Uscite", "Saldo finale"],
              righe.map((r, i) => [
                r.giorni,
                i ? righe[i - 1].cassa : valori[0],
                ritardo ? 30 : 0,
                r.incasso,
                r.uscite,
                r.cassa,
              ]),
            ),
          )
        }
      >
        Esporta simulazione
      </Button>
      <Button
        className="mt-1 sm:ml-2"
        variant="ghost"
        disabled={!v.some(Boolean) && !ritardo}
        onClick={() => {
          cambia(Array<string>(7).fill(""));
          ritarda(false);
        }}
      >
        Azzera
      </Button>
    </details>
  );
}

export function Rendimento({
  righe,
  totale,
  periodo,
}: {
  righe: RigaPercorso[];
  totale: RigaPercorso;
  periodo: string;
}) {
  const [scelta, scegli] = useState("0");
  const [v, cambia] = useState(["", "", ""]);
  const r = righe[Number(scelta) - 1] ?? totale;
  const [m, a, c] = v.map(importo);
  const errori = [
    m === null || m > 100,
    a === null || !Number.isInteger(a) || a < 0 || a > r.preventivi,
    c === null || !Number.isInteger(c) || c < 0 || c > r.ordini,
  ];
  const x = economia(r, errori[0] ? null : m, errori[1] ? null : a, errori[2] ? null : c);
  const dati: [string, number | null][] = [
    ["Costo per cliente con preventivo accettato", x.preventivo],
    ["Costo per cantiere acquisito", x.cantiere],
    ["Margine stimato prima della pubblicità", x.lordo],
    ["Margine stimato dopo la pubblicità", x.netto],
  ];
  return (
    <details className={pannello}>
      <summary className="cursor-pointer font-semibold">Dal preventivo al margine di cantiere</summary>
      <p className="my-3 text-muted-foreground">
        Simulazione con i dati del percorso selezionato. Conferma quanti preventivi e ordini hanno avuto esito
        positivo. Le ipotesi non vengono salvate.
      </p>
      <select
        aria-label="Campagna da simulare"
        className="h-11 w-full rounded-md border bg-background px-2"
        value={scelta}
        onChange={(e) => {
          scegli(e.target.value);
          cambia(["", "", ""]);
        }}
      >
        {[totale, ...righe].map((r, i) => (
          <option key={i} value={i}>
            {r.campagna}
          </option>
        ))}
      </select>
      <p className="my-3">
        Spesa <b>{mostra(r.spesa || null)}</b> · Valore ordini <b>{mostra(r.valore_ordini)}</b>
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          "Margine sugli ordini (%)",
          `Clienti con accettazione su ${r.preventivi} lead con preventivo`,
          `Cantieri su ${r.ordini} ordini`,
        ].map((t, i) => (
          <label key={i}>
            {t}
            <Input
              className={campo}
              disabled={!i && !r.valore_ordini}
              inputMode={i ? "numeric" : "decimal"}
              value={v[i]}
              aria-invalid={!!v[i] && errori[i]}
              onChange={(e) => cambia(v.map((s, j) => (i === j ? e.target.value : s)))}
            />
            {v[i] && errori[i] && (
              <span className="text-xs text-destructive">
                {i ? "Inserisci un numero intero entro il totale." : "Inserisci una percentuale fino a 100."}
              </span>
            )}
          </label>
        ))}
      </div>
      {x.netto !== null && (
        <Risultato
          titolo="Margine stimato dopo la pubblicità"
          importo={x.netto}
          nota={
            x.netto < 0
              ? "Con queste ipotesi il margine non copre la pubblicità."
              : x.netto === 0
                ? "La campagna è in pareggio."
                : `Rimane il ${((100 * x.netto) / Number(r.valore_ordini)).toLocaleString("it-IT", { maximumFractionDigits: 2 })}% del valore degli ordini.`
          }
        />
      )}
      <dl className="my-3 divide-y" aria-live="polite">
        {dati.slice(0, -1).map(([k, n]) => (
          <div key={k} className="flex flex-wrap justify-between gap-2 py-2">
            <dt>{k}</dt>
            <dd className="font-semibold tabular-nums">{mostra(n)}</dd>
          </div>
        ))}
      </dl>
      <p className="mb-3 text-xs">
        {x.pareggio === null
          ? "Per il pareggio servono spesa e valore ordini positivi e condivisi."
          : `Margine minimo per coprire la pubblicità ≈ ${x.pareggio.toLocaleString("it-IT")}%. Usa importi omogenei per IVA e periodo.`}
      </p>
      <Button
        variant="outline"
        disabled={!dati.some(([, n]) => n !== null) || v.some((s, i) => s && errori[i])}
        onClick={() =>
          scaricaCsv(
            "scenario-campagna.csv",
            creaCsv(
              [
                "Periodo",
                "Campagna",
                "Spesa",
                "Valore ordini",
                "Margine %",
                "Accettati",
                "Cantieri",
                ...dati.map(([k]) => k),
              ],
              [[periodo, r.campagna, r.spesa, r.valore_ordini, m, a, c, ...dati.map(([, n]) => n)]],
            ),
          )
        }
      >
        Esporta simulazione
      </Button>
      <Button
        className="mt-1 sm:ml-2"
        variant="ghost"
        disabled={!v.some(Boolean)}
        onClick={() => cambia(["", "", ""])}
      >
        Azzera
      </Button>
    </details>
  );
}
