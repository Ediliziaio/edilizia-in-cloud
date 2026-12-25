import { useMemo, useState } from "react";
import type { ForecastDataset } from "@/hooks/useForecastLedger";
import {
  annoCassa,
  annoEconomico,
  prove,
  type Prova,
} from "@/lib/finance/scenariAnno";
import { formatCurrency } from "@/lib/formatters";
const euro = (n: number) => formatCurrency(n / 100);
const data = (s: string) => s.split("-").reverse().join("/");
const tabella =
  "w-full whitespace-nowrap text-right text-xs tabular-nums [&_td]:p-2 [&_th]:p-2 [&_tr]:border-b [&_th:first-child]:text-left";
const mesi = "Gen Feb Mar Apr Mag Giu Lug Ago Set Ott Nov Dic".split(" ");
function Valore({ titolo, n }: { titolo: string; n: number | null }) {
  return (
    <div className="min-w-0">
      <span className="block text-xs text-muted-foreground">{titolo}</span>
      <strong className={n != null && n < 0 ? "text-red-700" : ""}>
        {n == null ? "Non stimabile" : euro(n)}
      </strong>
    </div>
  );
}

export function ProvaMargine({
  righe,
  paghe,
}: {
  righe: Parameters<typeof annoEconomico>[0];
  paghe: Parameters<typeof annoEconomico>[1];
}) {
  const r = annoEconomico(righe, paghe);
  const [mese, cambia] = useState(0);
  const m = r.righe[mese];
  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Valore titolo="Margine su vendite prima del personale" n={r.margine} />
        <Valore titolo="Vendite mensili di pareggio stimate" n={r.pareggio} />
        <Valore titolo="MOL registrato nell’anno" n={r.mol} />
      </div>
      <p className="text-xs">
        Stima provvisoria sui costi registrati. Il pareggio usa il rapporto tra
        costo del venduto e vendite, con personale e altre spese operative
        costanti. Esclude variazioni dei lavori in corso e paghe in bozza.
      </p>
      <label className="flex flex-wrap items-center gap-2 font-medium">
        Mese senza vendite
        <select
          value={mese}
          className="rounded-md border bg-background px-2 py-1"
          onChange={(e) => cambia(+e.target.value)}
        >
          {mesi.map((nome, i) => (
            <option value={i} key={nome}>
              {nome}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <Valore titolo="Vendite perse" n={m.ricavi} />
        <Valore titolo="MOL del mese senza vendite" n={m.meseFermo} />
        <Valore titolo="MOL annuo dopo il fermo" n={m.senzaVendite} />
      </div>
      <p className="text-xs">
        Un mese alla volta, mantenendo tutti i costi e le variazioni di
        magazzino e lavori in corso. Le altre mensilità restano invariate.
      </p>
      <details>
        <summary className="cursor-pointer">
          Confronta i 12 possibili fermi
        </summary>
        <div className="overflow-auto">
          <table className={tabella}>
            <thead>
              <tr>
                <th>Mese</th>
                <th>MOL registrato</th>
                <th>MOL del mese fermo</th>
                <th>MOL annuo con fermo</th>
                {paghe && <th>MOL mensile con sole bozze aggiunte</th>}
              </tr>
            </thead>
            <tbody>
              {r.righe.map((v, i) => (
                <tr key={i}>
                  <th>{mesi[i]}</th>
                  <td>{euro(v.mol)}</td>
                  <td>{euro(v.meseFermo)}</td>
                  <td>{euro(v.senzaVendite)}</td>
                  {paghe && (
                    <td>
                      {v.conBozze != null
                        ? euro(v.conBozze)
                        : paghe[i].bozze
                          ? "Verifica sovrapposizioni"
                          : "—"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {paghe && (
          <p className="text-xs">
            La prova paghe è indipendente dal fermo. Nessuna somma automatica se
            sono già presenti costi del personale, cedolini definitivi o bozze
            incomplete.
          </p>
        )}
      </details>
    </div>
  );
}

export function ProvaCassa({
  cassa,
  struttura,
}: {
  cassa: ForecastDataset;
  struttura: number;
}) {
  const [scaduti, includi] = useState(true);
  const [id, scegli] = useState<Prova>("base");
  const [costo, imposta] = useState(3500);
  const [volume, setVolume] = useState(400000);
  const saldo = cassa.opening.cents;
  const prova = useMemo(
    () =>
      saldo != null
        ? annoCassa(
            cassa.movements,
            saldo,
            cassa.today,
            scaduti,
            costo * 100,
            volume * 100,
          )
        : null,
    [saldo, cassa, scaduti, costo, volume],
  );
  if (saldo == null)
    return <p>Saldo iniziale assente. Simulazione di cassa sospesa.</p>;
  const r = prova?.risultati.find((x) => x.id === id);
  const base = prova?.risultati[0];
  return (
    <div className="mb-3 rounded-lg border p-3 text-sm">
      {r && prova && base && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label>
              Scenario{" "}
              <select
                className="rounded-md border bg-background p-1.5"
                value={id}
                onChange={(e) => scegli(e.target.value as Prova)}
              >
                {prova.risultati.map((x) => (
                  <option key={x.id} value={x.id}>
                    {prove[x.id]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={scaduti}
                onChange={(e) => includi(e.target.checked)}
              />{" "}
              Includi uscite scadute
            </label>
            <button
              type="button"
              className="rounded-md border px-2 py-1"
              onClick={() => {
                scegli("base");
                includi(true);
                imposta(3500);
                setVolume(400000);
              }}
            >
              Ripristina
            </button>
          </div>
          {base.righe.some((g) => !g.entrate) && (
            <p className="rounded-md bg-orange-50 p-2 text-orange-950">
              Nelle scadenze attuali{" "}
              {base.righe.filter((g) => !g.entrate).length} periodi su 12 non
              hanno incassi previsti. Il saldo riflette solo le scadenze
              disponibili. Confronta gli scenari con nuovi ordini.
            </p>
          )}
          {(id === "ciclo" || id === "fermo") && (
            <div className="space-y-1">
              <label>
                Nuovi ordini netti al mese{" "}
                <select
                  className="rounded border bg-background p-1"
                  value={volume}
                  onChange={(e) => setVolume(+e.target.value)}
                >
                  {[50000, 100000, 200000, 300000, 400000, 500000, 600000].map(
                    (n) => (
                      <option value={n} key={n}>
                        {euro(n * 100)}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <p>
                Nuovi contratti ·{" "}
                {euro(volume * 100 * (id === "fermo" ? 11 : 12))} netti. Flussi
                aggiuntivi netti di uscite oltre i 365 giorni · {euro(r.oltre)}{" "}
                lordi IVA inclusa.
              </p>
            </div>
          )}
          {!scaduti && (
            <p className="text-orange-800">
              Arretrati esclusi solo da questa prova. Le scadenze restano
              aperte.
            </p>
          )}
          <div className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Valore titolo={"Saldo al " + data(cassa.today)} n={saldo} />
            <Valore titolo={"Minimo al " + data(r.quando!)} n={r.minimo} />
            <Valore titolo="Fabbisogno massimo" n={r.fabbisogno} />
            <Valore titolo="Saldo finale" n={r.finale} />
          </div>
          <p
            role="status"
            className={r.prima ? "font-medium text-red-700" : "font-medium"}
          >
            {r.prima
              ? "Prima data sotto zero · " + data(r.prima)
              : "Saldo sempre non negativo"}{" "}
            · Differenza finale dalla base {euro(r.finale - base.finale)}
          </p>
          {r.riservaIva > 0 && (
            <div className="rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Valore
                  titolo="Riserva IVA sulle nuove commesse"
                  n={r.riservaIva}
                />
                <Valore
                  titolo="Saldo finale dopo la riserva"
                  n={r.finale - r.riservaIva}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Ipotesi di accantonamento a fine prova sul saldo positivo dei
                soli flussi aggiunti con IVA al 22%. Esclude personale e
                scadenze esistenti. Non calcola la liquidazione fiscale e lascia
                invariata la curva di cassa.
              </p>
            </div>
          )}
          {struttura > 0 && (
            <p>
              Il saldo iniziale coprirebbe{" "}
              {Math.max(0, saldo / struttura).toLocaleString("it-IT", {
                maximumFractionDigits: 1,
              })}{" "}
              mesi di sola struttura a {euro(struttura)} al mese, senza altre
              entrate o uscite.
            </p>
          )}
          {(id === "assunzione" || id === "combinato") && (
            <label className="block">
              Costo aziendale mensile della nuova assunzione{" "}
              <select
                value={costo}
                className="rounded border bg-background p-1"
                onChange={(e) => imposta(+e.target.value)}
              >
                {[2500, 3000, 3500, 4000, 5000].map((n) => (
                  <option value={n} key={n}>
                    {euro(n * 100)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            Prova locale su 365 giorni dal {data(cassa.today)}. Stime incluse
            salvo IVA previsionale. Incassi scaduti esclusi. Fuori dal calcolo
            anche {prova.senzaData} movimenti senza data e {prova.duplicati}{" "}
            possibili duplicati. I periodi lontani possono avere scadenze
            incomplete.
          </p>
          <details>
            <summary className="cursor-pointer font-medium">
              Confronta tutti i 10 scenari
            </summary>{" "}
            <div className="overflow-auto">
              <table className={tabella}>
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>Prima data sotto zero</th>
                    <th>Minimo</th>
                    <th>Saldo finale</th>
                  </tr>
                </thead>
                <tbody>
                  {prova.risultati.map((v) => (
                    <tr
                      key={v.id}
                      className={id === v.id ? "bg-blue-50 text-blue-950" : ""}
                    >
                      <th>
                        <button
                          type="button"
                          aria-pressed={id === v.id}
                          onClick={() => scegli(v.id)}
                        >
                          {prove[v.id]}
                        </button>
                      </th>
                      <td>{v.prima ? data(v.prima) : "—"}</td>
                      <td>{euro(v.minimo)}</td>
                      <td>{euro(v.finale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>{" "}
          <details>
            <summary className="cursor-pointer font-medium">
              Flussi dei 12 periodi · {prove[id]}
            </summary>
            <div className="overflow-auto">
              <table className={tabella}>
                <thead>
                  <tr>
                    <th>Periodo</th>
                    <th>Entrate</th>
                    <th>Uscite</th>
                    <th>Minimo giornaliero</th>
                    <th>Saldo finale</th>
                    <th>Eventi simulati</th>
                  </tr>
                </thead>
                <tbody>
                  {r.righe.map((v) => (
                    <tr key={v.dal}>
                      <th>
                        {data(v.dal)} – {data(v.al)}
                      </th>
                      <td>{euro(v.entrate)}</td>
                      <td>{euro(v.uscite)}</td>
                      <td>{euro(v.minimo)}</td>
                      <td>{euro(v.saldo)}</td>
                      <td className="max-w-60 whitespace-normal">
                        {v.eventi.join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details className="space-y-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium">
              Ipotesi e tempi di pagamento
            </summary>
            <p>
              Insoluto ·{" "}
              {prova.maggiore
                ? euro(prova.maggiore.cents) +
                  " del " +
                  data(prova.maggiore.date!) +
                  " esclusi per tutto l’orizzonte."
                : "Nessun incasso da escludere."}{" "}
              Assunzione · 9 mensilità da {euro(costo * 100)} dal quarto
              periodo.
            </p>
            <p>
              Nuova commessa · 100.000 € netti, costi netti 70.000 €, IVA
              ipotizzata 22%. Flussi lordi con acconto del 20%, uscite nei
              periodi 2 e 3, SAL del 50% nel 4° o nel 6° e saldo del 30% alla
              chiusura nel 9°. Nessuna liquidazione IVA aggiuntiva simulata.
            </p>
            <p>
              Ordini mensili aggiuntivi da {euro(volume * 100)} netti, con o
              senza un fermo nel sesto periodo. Ogni lotto incassa 20%
              all’avvio, 50% al SAL nel periodo successivo e 30% alla chiusura
              nel terzo. Uscite del 30% e del 40% nei primi due periodi. IVA
              ipotizzata 22%, senza versamento aggiuntivo. Le commesse già
              avviate proseguono anche durante il fermo.
            </p>
            <p>
              Prova combinata · insoluto, altri incassi esistenti a +60 giorni,
              assunzione e nuova commessa con SAL ritardato. I risultati non
              modificano contabilità, contratti o scadenze.
            </p>
          </details>
        </div>
      )}
    </div>
  );
}
