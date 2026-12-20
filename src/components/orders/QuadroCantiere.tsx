import { useState, useMemo, type ReactNode } from "react";
import {
  ArrowUpRight,
  ArrowDownRight,
  ReceiptText,
  Wallet,
  ChartNoAxesCombined,
  HardHat,
  Search,
  SlidersHorizontal,
  Printer,
  Download,
  Calculator,
  ChevronRight,
  TriangleAlert,
  ArrowUpDown,
  Scale,
  Info,
} from "lucide-react";
import type { ContoEconomico } from "@/lib/orders/contoEconomicoCommessa";
import {
  cent,
  scenario,
  type Lotto,
} from "@/lib/subappaltatori/quadroCantiere";
import "./quadroCantiere.css";

const fmt = new Intl.NumberFormat("de-DE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const euro = (n: number | null) => (n == null ? "—" : fmt.format(n) + " €");
const pct = (n: number | null) => (n == null ? "—" : fmt.format(n) + "%");
const signed = (n: number | null) => (n != null && n > 0 ? "+" : "") + euro(n);
const colonne = {
  budget: "Budget",
  offerta: "Offerta",
  contratto: "Contratto",
  approvato: "Approvato",
  fatturato: "Fatturato",
  pagato: "Pagato SAL",
  daPagare: "Da pagare",
  delta: "Δ budget",
};
type K = keyof typeof colonne;
const keys = Object.keys(colonne) as K[];
const somma = (righe: Lotto[], k: K) =>
  righe.some((r) => r[k] == null)
    ? null
    : cent(righe.reduce((s, r) => s + (r[k] ?? 0), 0));
function Proiezione({ ricavi, costi }: { ricavi: number; costi: number }) {
  const [fase, setFase] = useState(100);
  const [anticipo, setAnticipo] = useState(0);
  // Curva quadratica monotona. A metà lavoro lo scarto fra i due avanzamenti è esattamente il valore impostato.
  const stadio = (x: number) => {
    const r = cent(ricavi * x),
      c = cent(costi * (x + ((4 * anticipo) / 100) * x * (1 - x)));
    return [r, c, cent(r - c)];
  };
  const serie = Array.from({ length: 101 }, (_, i) => stadio(i / 100));
  const min = Math.min(0, ...serie.flat()),
    max = Math.max(1, ...serie.flat());
  const y = (n: number) => 10 + (140 * (max - n)) / (max - min);
  return (
    <section className="ce-proiezione">
      <h4>Andamento simulato per avanzamento</h4>
      <p>
        Ricavi proporzionali ai lavori. Imposta la quota di costi sostenuti a
        metà cantiere per simulare acquisti anticipati o posticipati. Le curve
        sono ipotesi, separate dai SAL.
      </p>
      <div>
        {["Ricavi", "Costi diretti", "Margine diretto"].map((l, i) => (
          <span key={l}>
            <i style={{ background: ["#2563eb", "#d97706", "#08755a"][i] }} />
            {l} <b>{euro(serie[fase][i])}</b>
          </span>
        ))}
      </div>
      <svg
        role="img"
        aria-label="Ricavi, costi e margine diretti simulati da inizio a fine lavori"
        viewBox="0 0 640 160"
        preserveAspectRatio="none"
      >
        {[0, 25, 50, 75, 100].map((n) => (
          <path key={n} d={"M" + n * 6.4 + " 0v160"} stroke="#e1e9f4" />
        ))}
        <path
          d={"M0 " + y(0) + "h640"}
          stroke="#9eafbf"
          strokeDasharray="4 3"
        />
        {["#2563eb", "#d97706", "#08755a"].map((color, i) => (
          <g key={color}>
            <polyline
              stroke={color}
              fill="none"
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
              points={serie.map((s, x) => x * 6.4 + "," + y(s[i])).join(" ")}
            />
            <circle cx={fase * 6.4} cy={y(serie[fase][i])} r="4" fill={color} />
          </g>
        ))}
        <path
          d={"M" + fase * 6.4 + " 0v160"}
          stroke="#53657e"
          strokeDasharray="3 4"
        />
      </svg>
      <label>
        Avanzamento simulato · {fase}%
        <input
          aria-label="Avanzamento simulato"
          type="range"
          min="0"
          max="100"
          value={fase}
          onChange={(e) => setFase(+e.target.value)}
        />
      </label>
      <label>
        Costi a metà lavori · {50 + anticipo}%
        <input
          aria-label="Costi a metà lavori"
          type="range"
          min="25"
          max="75"
          value={50 + anticipo}
          onChange={(e) => setAnticipo(+e.target.value - 50)}
        />
      </label>
    </section>
  );
}

function Simula({
  ricavi,
  costi,
  sub,
  quota,
  materiali,
}: {
  materiali: number;
  ricavi: number;
  costi: number;
  sub: number;
  quota: number | null;
}) {
  const init = [
    "1",
    String(ricavi),
    String(sub),
    String(materiali),
    String(cent(costi - sub - materiali)),
    String(quota ?? ""),
  ];
  const [v, set] = useState(init);
  const [reset, azzera] = useState(0);
  const [variazione, sposta] = useState(0);
  const [q, p, s, m, a, g] = v.map((x) =>
    !/^\d+([.,]\d{1,6})?$/.test(x.trim()) ? NaN : Number(x.replace(",", ".")),
  );
  const risultato = scenario(q, p, s, m, a, g);
  return (
    <div className="ce-sim">
      <strong>Simulazione a fine lavori</strong>
      <p>
        Parti dall’intero cantiere come unica unità. Per simulare una singola
        lavorazione sostituisci quantità e valori unitari. Le modifiche restano
        in questa finestra.
      </p>
      <div>
        {[
          "Quantità",
          "Vendita / unità",
          "Subappalto / unità",
          "Materiali / unità",
          "Altri costi / unità",
          "Struttura totale",
        ].map((l, i) => (
          <label key={l}>
            {l}
            <input
              inputMode="decimal"
              value={v[i]}
              onChange={(e) =>
                set(v.map((x, j) => (i === j ? e.target.value : x)))
              }
            />
          </label>
        ))}
      </div>
      <output aria-live="polite">
        {risultato ? (
          <>
            {[
              ["Ricavi", euro(risultato.ricavi)],
              ["Costi", euro(risultato.costi)],
              ["Margine diretto", euro(risultato.margine)],
              ["Marginalità", pct(risultato.pct)],
              ["Dopo struttura", euro(risultato.netto)],
            ].map(([l, x]) => (
              <span key={l}>
                {l}
                <b>{x}</b>
              </span>
            ))}
          </>
        ) : (
          "Completa gli importi con valori non negativi e una quantità positiva. Indica la struttura anche se è zero."
        )}
      </output>
      {risultato && (
        <div className="ce-prezzi">
          {[
            ["Venduto", p],
            ["Subappalto", s],
            ["Materiali", m],
            ["Altri costi", a],
            ["Margine unitario", cent(p - s - m - a)],
          ].map(([label, n]) => (
            <span key={label}>
              {label}
              <b>{euro(Number(n))}</b>
            </span>
          ))}
        </div>
      )}
      {risultato && (
        <div className="ce-variazione">
          <label>
            Variazione prevista dei costi diretti · {variazione > 0 ? "+" : ""}
            {variazione}%
            <input
              aria-label="Variazione prevista dei costi diretti"
              type="range"
              min="-30"
              max="50"
              step="1"
              value={variazione}
              onChange={(e) => sposta(Number(e.target.value))}
            />
          </label>
          <span>
            Costi a fine lavori
            <b>{euro(cent(risultato.costi * (1 + variazione / 100)))}</b>
          </span>
          <span>
            Margine diretto finale
            <b>
              {euro(
                cent(risultato.margine - (risultato.costi * variazione) / 100),
              )}
            </b>
          </span>
          <span>
            Risultato dopo struttura
            <b>
              {euro(
                cent(risultato.netto - (risultato.costi * variazione) / 100),
              )}
            </b>
          </span>
        </div>
      )}
      {risultato && (
        <Proiezione
          key={reset}
          ricavi={risultato.ricavi}
          costi={cent(risultato.costi * (1 + variazione / 100))}
        />
      )}
      <button
        onClick={() => {
          azzera((n) => n + 1);
          set(init);
          sposta(0);
        }}
        type="button"
      >
        Ripristina valori
      </button>
    </div>
  );
}

export function QuadroCantiere({
  conto,
  base,
  etichetta,
  preferenze,
  compatto=false,
  children,
}: {
  conto: ContoEconomico;
  base: number | null;
  etichetta: string;
  preferenze: string;
  compatto?:boolean;
  children?: ReactNode;
}) {
  const [sim, mostra] = useState(false);
  const costi = conto.costiConsuntivo,
    margine = base == null ? null : cent(base - costi),
    quota = conto.struttura.consuntivo;
  const netto = margine == null || quota == null ? null : cent(margine - quota);
  const sub = conto.righe.find((r) => r.key === "subappalti")?.consuntivo ?? 0;
  const materiali =
    conto.righe.find((r) => r.key === "materiali")?.consuntivo ?? 0;
  const schede = [
    {
      nome: "Contratto",
      val: euro(conto.ricavi),
      nota: "Varianti incluse",
      Icon: ReceiptText,
    },
    {
      nome: "Budget costi",
      val: euro(conto.haPreventivo ? conto.costiPreventivo : null),
      nota: conto.haPreventivo ? "Preventivo interno" : "Da completare",
      Icon: HardHat,
    },
    {
      nome: "Costi commessa",
      val: euro(costi),
      nota: conto.haPreventivo
        ? signed(cent(costi - conto.costiPreventivo)) + " sul budget"
        : "Inclusi impegni",
      Icon: Wallet,
    },
    {
      nome: "Margine diretto",
      val: euro(margine),
      nota: etichetta,
      Icon: ChartNoAxesCombined,
    },
    {
      nome: "Marginalità",
      val: pct(
        margine != null && base && base > 0 ? (100 * margine) / base : null,
      ),
      nota: "Prima della struttura",
      Icon: Scale,
    },
  ];
  const passaggi: [string, number | null, number | null][] = [
    ["Ricavi di riferimento", base, 0],
    ["Costi della commessa", costi, margine],
    ["Margine diretto", margine, 0],
    ["Quota struttura", quota, netto],
    ["Dopo la struttura", netto, 0],
  ];
  const punti = passaggi.flatMap(([, n, start]) =>
    n == null || start == null ? [] : [start, start + n],
  );
  const minimo = Math.min(0, ...punti),
    scala = Math.max(1, Math.max(0, ...punti) - minimo);
  return (
    <section className="ce23" aria-label="Sintesi economica">
      {!compatto && <div className="ce-kpi">
        {schede.map(({ nome, val, nota, Icon }, i) => (
          <div key={nome} className={i === 3 ? "ce-accent" : ""}>
            <span>
              <Icon />
              {nome}
            </span>
            <b>{val}</b>
            <small
              className={
                i === 2 && conto.haPreventivo && costi > conto.costiPreventivo
                  ? "ce-red"
                  : ""
              }
            >
              {nota}
            </small>
          </div>
        ))}
      </div>}
      <div className="ce-panel ce-bridge">
        <div>
          <h3>Dal ricavo al risultato</h3>
          <p>{etichetta} · IVA esclusa</p>
          <button
            type="button"
            aria-expanded={sim}
            onClick={() => mostra(!sim)}
          >
            <Calculator />
            {sim ? "Chiudi simulazione" : "Simula margine"}
          </button>
          <details>
            <summary>
              <Info /> Come viene calcolato?
            </summary>
            Il margine sottrae i costi della commessa, inclusi gli impegni
            presenti nel conto. La struttura segue la quota aziendale attribuita
            ai mesi del cantiere. I pagamenti restano separati. Un trattino
            indica un dato mancante.
          </details>
        </div>
        <div>
          {passaggi.map(([nome, n, start], i) => (
            <div className="ce-step" key={nome}>
              <span>{nome}</span>
              <div>
                {n != null && start != null && (
                  <i
                    style={{
                      left:
                        (100 * (Math.min(start, start + n) - minimo)) / scala +
                        "%",
                      width: (Math.abs(n) * 100) / scala + "%",
                      background:
                        n < 0
                          ? "#c33041"
                          : [
                              "#2661ce",
                              "#ee8b39",
                              "#119681",
                              "#a999da",
                              "#0c7467",
                            ][i],
                    }}
                  />
                )}
              </div>
              <b className={n != null && n < 0 ? "ce-red" : ""}>
                {i % 2 && n != null ? signed(-n) : euro(n)}
              </b>
            </div>
          ))}
        </div>
      </div>
      {sim && (
        <Simula
          key={preferenze}
          ricavi={conto.ricavi}
          costi={costi}
          sub={sub}
          quota={quota}
          materiali={materiali}
        />
      )}
      {children}
    </section>
  );
}

export function TabellaLotti({
  lotti,
  apri,
  preferenze,
  fattura,
}: {
  fattura?: (id: string) => void;
  lotti: Lotto[];
  apri: (r: Lotto) => void;
  preferenze: string;
}) {
  const [filtro, setFiltro] = useState(""),
    [solo, setSolo] = useState(false),
    [menu, setMenu] = useState(false);
  const [sort, ordina] = useState<{ k: K; segno: number }>({
    k: "delta",
    segno: -1,
  });
  const [errore, setErrore] = useState("");
  const [visibili, cambia] = useState<K[]>(() => {
    try {
      const p = JSON.parse(
        localStorage.getItem("ce-col-" + preferenze) ?? "null",
      );
      if (Array.isArray(p) && keys.some((k) => p.includes(k)))
        return keys.filter((k) => p.includes(k));
    } catch {
      /* Memoria locale disattivata, usa le colonne standard. */
    }
    return keys.filter((k) => k !== "daPagare");
  });
  const critici = lotti.filter((r) => r.avvisi.length || (r.delta ?? 0) > 0);
  const righe = useMemo(
    () =>
      lotti
        .filter(
          (r) =>
            (!solo || r.avvisi.length || (r.delta ?? 0) > 0) &&
            r.nome.toLowerCase().includes(filtro.trim().toLowerCase()),
        )
        .sort((a, b) => {
          const x = a[sort.k],
            y = b[sort.k];
          return x == null
            ? y == null
              ? 0
              : 1
            : y == null
              ? -1
              : (x - y) * sort.segno || a.nome.localeCompare(b.nome, "it");
        }),
    [lotti, filtro, solo, sort],
  );
  async function excel() {
    try {
      setErrore("");
      const { Workbook } = await import("exceljs");
      const book = new Workbook(),
        sheet = book.addWorksheet("Subappalti");
      sheet.addRow(["Lavorazione", ...visibili.map((k) => colonne[k])]).font = {
        bold: true,
      };
      for (const r of righe)
        sheet.addRow([r.nome, ...visibili.map((k) => r[k])]);
      sheet.addRow([
        "Totale selezione",
        ...visibili.map((k) => somma(righe, k)),
      ]).font = { bold: true };
      sheet.columns.forEach((c, i) => {
        c.width = i ? 19 : 36;
        if (i) c.numFmt = "#,##0.00";
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
      a.download = "subappalti.xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      setErrore("Esportazione non riuscita. Riprova.");
    }
  }
  const cella = (k: K, v: number | null, r?: Lotto) => (
    <td
      key={k}
      className={k === "delta" && v ? (v > 0 ? "ce-red" : "ce-green") : ""}
    >
      {k === "approvato" && r && r.contratto > 0 && (
        <progress
          title={Math.round((100 * r.approvato) / r.contratto) + "% approvato"}
          aria-label={"Approvato " + r.nome}
          value={Math.max(0, r.approvato)}
          max={r.contratto}
        />
      )}
      {k === "delta" ? signed(v) : euro(v)}
    </td>
  );
  return (
    <div className="ce-panel ce-lotti">
      <div className="ce-row">
        <h3>
          Subappalti <em>{lotti.length}</em>
        </h3>
        <button
          type="button"
          onClick={() => void excel()}
          disabled={!righe.length}
        >
          <Download />
          Excel
        </button>
        <button
          type="button"
          onClick={(e) => {
            const panel = e.currentTarget.closest(".ce-lotti");
            panel?.classList.add("ce-print");
            try {
              window.print();
            } finally {
              panel?.classList.remove("ce-print");
            }
          }}
        >
          <Printer />
          Stampa / PDF
        </button>
      </div>
      <div className="ce-row">
        <label>
          <Search />
          <input
            aria-label="Cerca subappalto"
            placeholder="Cerca lavorazione…"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
        </label>
        <button
          type="button"
          aria-pressed={solo}
          onClick={() => setSolo(!solo)}
        >
          <TriangleAlert />
          Da verificare · {critici.length}
        </button>
        <button
          type="button"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <SlidersHorizontal />
          Colonne
        </button>
      </div>
      {menu && (
        <div className="ce-row">
          {keys.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={visibili.includes(k)}
                disabled={visibili.length === 1 && visibili.includes(k)}
                onChange={() => {
                  const nuovi = keys.filter((x) =>
                    x === k ? !visibili.includes(x) : visibili.includes(x),
                  );
                  cambia(nuovi);
                  try {
                    localStorage.setItem(
                      "ce-col-" + preferenze,
                      JSON.stringify(nuovi),
                    );
                  } catch {
                    setErrore("Preferenze valide solo in questa sessione.");
                  }
                }}
              />
              {colonne[k]}
            </label>
          ))}
        </div>
      )}
      {errore && <p role="alert">{errore}</p>}
      {righe[0] && (
        <p className="ce-suggerimento">
          {(() => {
            const top = righe.reduce((a, b) =>
              (b.delta ?? 0) > (a.delta ?? 0) ? b : a,
            );
            return (top.delta ?? 0) > 0 ? (
              <>
                <TriangleAlert /> Maggiore superamento del budget{" "}
                <button type="button" onClick={() => apri(top)}>
                  {top.nome} · {signed(top.delta)} <ChevronRight />
                </button>
              </>
            ) : null;
          })()}
        </p>
      )}
      <div
        className="ce-scroll"
        tabIndex={0}
        role="region"
        aria-label="Confronto economico dei contratti"
      >
        <table>
          <thead>
            <tr>
              <th>Lavorazione</th>
              {visibili.map((k) => (
                <th
                  key={k}
                  aria-sort={
                    k !== sort.k
                      ? "none"
                      : sort.segno < 0
                        ? "descending"
                        : "ascending"
                  }
                >
                  <button
                    type="button"
                    onClick={() =>
                      ordina({ k, segno: sort.k === k ? -sort.segno : -1 })
                    }
                  >
                    {colonne[k]}
                    {k !== sort.k ? (
                      <ArrowUpDown />
                    ) : sort.segno > 0 ? (
                      <ArrowUpRight />
                    ) : (
                      <ArrowDownRight />
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {righe.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  <button type="button" onClick={() => apri(r)} title={r.nome}>
                    <ChevronRight />
                    <span>{r.nome}</span>
                    {!!r.avvisi.length && <TriangleAlert />}
                  </button>
                </th>
                {visibili.map((k) => cella(k, r[k], r))}
              </tr>
            ))}
          </tbody>
          {!!righe.length && (
            <tfoot>
              <tr>
                <th>Totale · {righe.length}</th>
                {visibili.map((k) => cella(k, somma(righe, k)))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {!righe.length && <p>Nessun contratto trovato.</p>}
      <p>
        Δ budget = contratto − budget. Apri la lavorazione per controllare
        misure e documenti. Pagamenti SAL separati dai costi.
      </p>
      {fattura &&
        righe.flatMap((r) =>
          r.daClassificare.map((f) => (
            <button
              type="button"
              className="ce-warn"
              key={f.id}
              onClick={() => fattura(f.id)}
            >
              Verifica classificazione · Apri fattura {f.numero}
              <ChevronRight />
            </button>
          )),
        )}
      {righe
        .filter((r) => r.avvisi.length)
        .map((r) => (
          <button
            type="button"
            className="ce-warn"
            key={r.id}
            onClick={() => apri(r)}
          >
            {r.nome} · {r.avvisi.join(" ")}
          </button>
        ))}
    </div>
  );
}
