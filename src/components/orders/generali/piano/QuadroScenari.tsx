import { eImmobiliare, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { ALIQUOTE_IVA, riepilogoIvaVendite } from "@/lib/orders/generali/pianoIva";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { viste, type Scelte, type usePreferenzeQuadro } from "@/hooks/usePreferenzeQuadro";
import { usePianoInVista } from "@/hooks/useIvaPiano";
import type { PianoCalcolato, Confronto } from "@/lib/orders/generali/pianoConti";
import { nomeMese, percento } from "./formato";

const valuta = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });
const eur = valuta.format;
type Preferenze = ReturnType<typeof usePreferenzeQuadro>;
type Scenario = "previsto" | "stima" | "reale";

export function Scomposizione({
  netto,
  lordo,
  scenario,
}: {
  netto: Confronto;
  lordo: Confronto;
  scenario: Scenario;
}) {
  const base = netto.totali.ricavi[scenario];
  const aliquote = new Set(
    lordo.ricavi
      .filter((r) => scenario !== "reale" && Math.abs(scenario === "previsto" ? r.previsto : r.aFinire) > 0.004)
      .map((r) => r.aliquota),
  );
  const [unica] = aliquote;
  const mostra =
    unica != null && aliquote.size === 1 && (scenario === "previsto" || !lordo.ricavi.some((r) => r.righe.length));
  return (
    <span className="block text-xs">
      {eur(base)} + IVA {mostra && unica + "% "}
      {eur(lordo.totali.ricavi[scenario] - base)}
    </span>
  );
}

export function Rendimenti({
  piano,
  base,
  capitale,
}: {
  piano: PianoCalcolato;
  base?: Scelte["base"];
  capitale: boolean;
}) {
  const { costi, ricavi, margine } = piano.confronto.totali;
  const valori = [
    {
      id: "capitale",
      nome: "Margine sul capitale massimo",
      valore: capitale ? piano.capitale.massimoStima : null,
    },
    { id: "costi", nome: "ROI (margine sui costi)", valore: costi.stima },
    { id: "ricavi", nome: "Margine sui ricavi", valore: ricavi.stima },
  ];
  return (
    <div className={capitale ? "grid gap-2 sm:grid-cols-3" : "grid gap-2 sm:grid-cols-2"}>
      {valori.filter(v => capitale || v.id !== "capitale").map((v) => (
        <div
          key={v.id}
          className={"rounded-lg border p-3 " + (base === v.id ? "border-primary bg-primary/10" : "bg-muted/40")}
        >
          <span className="text-xs">
            {v.nome}
            <strong className="block text-xl">{v.valore > 0 ? percento(margine.stima / v.valore) : "—"}</strong>
          </span>
          {v.valore > 0 && (
            <span className="text-xs">
              {eur(margine.stima)} / {eur(v.valore)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function FiltriQuadro({ pref, modello, compatto = false, ivaFuori = false }: {
  pref: Preferenze; modello: ModelloGenerale; compatto?: boolean;
  /** L'interruttore «Con IVA / Senza IVA» sta già in vista nella testata. */
  ivaFuori?: boolean;
}) {
  const { scelte: s, cambia } = pref;
  const [salva, setSalva] = useState(false);
  const stile = compatto ? "w-full rounded-md border bg-background p-2 text-sm" : "min-h-10 max-w-full py-2 rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div className={compatto ? "grid gap-3 text-sm" : "flex flex-wrap items-center gap-2 px-4 py-2 text-sm"}>
      {compatto ? <label>Confronta con il reale
        <select className={stile} value={s.vista === "stima" ? "stima" : "classica"}
          onChange={e => cambia({ vista: e.target.value === "stima" ? "stima" : "classica" })}>
          <option value="classica">Preventivo · Budget</option>
          <option value="stima">Stima finale</option>
        </select>
      </label> :
      <select
        className={stile}
        aria-label="Vista della commessa"
        value={s.vista}
        onChange={(e) => cambia({ vista: e.target.value as Scelte["vista"] })}
      >
        {Object.entries(viste).map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>}
      {!compatto && s.vista === "classica" && (
        <button
          type="button"
          className="min-h-10 underline"
          onClick={() =>
            cambia(
              modello === "appalto"
                ? { vista: "tutte", base: "ricavi", iva: false, picco: false }
                : { vista: "tutte", base: "costi", iva: true, picco: true },
            )
          }
        >
          {modello === "appalto" ? "Usa vista impresa" : "Usa vista immobiliare"}
        </button>
      )}
      {(compatto || s.vista !== "classica") && (
        <>
          {!ivaFuori && <select
            className={stile}
            aria-label="Importi della commessa"
            value={Number(s.iva)}
            onChange={(e) => cambia({ iva: e.target.value === "1" })}
          >
            <option value="1">{compatto ? "Vendite previste con IVA" : "Con IVA"}</option>
            <option value="0">Senza IVA</option>
          </select>}
          <select
            className={stile}
            aria-label="Base del margine"
            value={s.base}
            onChange={(e) => cambia({ base: e.target.value as Scelte["base"] })}
          >
            <option value="costi">Margine sui costi</option>
            <option value="ricavi">Margine sui ricavi</option>
          </select>
          {!ivaFuori && s.iva && eImmobiliare(modello) && (
            <select
              className={stile}
              aria-label="Simulazione IVA sulle vendite senza aliquota di questa commessa"
              value={s.simulazione ?? ""}
              onChange={(e) => cambia({ simulazione: e.target.value === "" ? null : Number(e.target.value) })}
            >
              <option value="">Solo aliquote inserite</option>
              {ALIQUOTE_IVA.map((a) => (
                <option key={a} value={a}>
                  Simula IVA vendite {a}%
                </option>
              ))}
            </select>
          )}
          {(!compatto || modello !== "sviluppo") && <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.picco} onChange={(e) => cambia({ picco: e.target.checked })} />
            Fabbisogno
          </label>}
        </>
      )}
      {pref.personale && (
        <button type="button" className="hover:underline" onClick={() => cambia(null)}>
          Ripristina vista aziendale
        </button>
      )}
      {pref.admin && (
        <button
          type="button"
          className={compatto ? "rounded-md border px-3 py-2 font-medium hover:bg-muted" : "underline"}
          disabled={salva}
          onClick={async () => {
            if (
              !window.confirm(
                "Usare questa vista iniziale per tutte le commesse di tipo " +
                  modello +
                  " dell’azienda? Le preferenze personali restano valide.",
              )
            )
              return;
            setSalva(true);
            try {
              await pref.pubblica();
              toast.success("Vista aziendale salvata");
            } catch {
              toast.error("Vista aziendale non salvata. Verifica i permessi e la configurazione.");
            } finally {
              setSalva(false);
            }
          }}
        >
          Imposta per l’azienda
        </button>
      )}
    </div>
  );
}

export function QuadroScenari({
  piano,
  id,
  scelte: s,
  link,
  riferimento,
}: {
  piano: PianoCalcolato;
  id: string;
  scelte: Scelte;
  link: string;
  riferimento: number | null;
}) {
  const iva = usePianoInVista(piano, id, s.iva);
  const netto = piano.confronto;
  const c = iva.conIva ? riepilogoIvaVendite(iva.conIva, s.simulazione) : netto;
  const incompleto = piano.budgetCompleto === false;
  const picco = piano.capitale.meseMassimoStima;
  const finoAlPicco = picco ? piano.cassa.stima.filter(m => m.mese <= picco) : [];
  const scenari: Scenario[] = ["previsto", "stima", "reale"];
  const dati = netto.totali;
  const residuo = c.totali.costi.daPagare + c.totali.costi.aFinire;
  return (
    <div className="space-y-2 px-4 pb-4 pt-2 text-sm tabular-nums">
      {(s.vista === "tutte" || s.vista === "previsto") && (
        <p className="text-xs">Il preventivo corrisponde al budget del piano economico.</p>
      )}
      {s.iva && !iva.conIva && (
        <p role="status">
          {iva.errore ? (
            <>
              IVA non disponibile. Importi netti.{" "}
              <button type="button" className="underline" onClick={iva.riprova}>
                Riprova
              </button>
            </>
          ) : (
            "Lettura IVA · importi temporaneamente netti"
          )}
        </p>
      )}
      {iva.conIva && c !== iva.conIva && (
        <p className="font-semibold">
          Simulazione IVA {s.simulazione}% sulle sole vendite previste senza aliquota. Documenti invariati.
        </p>
      )}
      {iva.conIva && (
        <p>
          {[...c.costi, ...c.ricavi].some((r) => r.ivaMancante && r.aliquota == null)
            ? "IVA incompleta · le altre voci senza aliquota restano nette."
            : "Costi e ricavi con IVA."}{" "}
          Margine e fabbisogno senza IVA.
        </p>
      )}
      {incompleto && <p>Budget da completare · importi provvisori</p>}
      {scenari
        .filter((k) => s.vista === "tutte" || k === s.vista)
        .map((k) => {
          const noto = k === "reale" ? piano.chiusa || dati.ricavi.reale !== 0 : !incompleto;
          const den = dati[s.base][k];
          return (
            <div
              key={k}
              className={
                "grid items-center gap-2 rounded-lg p-3 sm:grid-cols-3 lg:grid-cols-[1fr_1.4fr_1.4fr_1.4fr] " +
                (k === "stima" ? "bg-muted" : "bg-muted/50")
              }
            >
              <h3 className="font-semibold sm:col-span-3 lg:col-span-1">
                {k === "stima" && piano.chiusa ? "Consuntivo" : viste[k]}
              </h3>
              <div>
                <small>Ricavi</small>
                <strong className="block text-base">{eur(c.totali.ricavi[k])}</strong>
                {iva.conIva && <Scomposizione netto={netto} lordo={c} scenario={k} />}
              </div>
              <div>
                <small>
                  {k === "previsto"
                    ? "Costi totali previsti"
                    : k === "stima"
                      ? "Costi finali stimati"
                      : "Costi registrati"}
                </small>
                <strong className="block text-base">{eur(c.totali.costi[k])}</strong>
                {iva.conIva && <small>Netto {eur(dati.costi[k])}</small>}
              </div>
              <div>
                <small>Margine senza IVA</small>
                <strong className="block text-base">{noto ? eur(dati.margine[k]) : "—"}</strong>
                <small>
                  {noto
                    ? (den > 0 ? percento(dati.margine[k] / den) : "—") + " sui " + s.base
                    : k === "reale"
                      ? "Nessun ricavo registrato"
                      : "Stime parziali"}
                </small>
              </div>
            </div>
          );
        })}
      {s.vista !== "reale" && s.vista !== "previsto" && !incompleto && (
        <p>
          Variazione del margine sul preventivo <b>{eur(dati.margine.scostamento)}</b>
        </p>
      )}
      {iva.conIva &&
        (s.vista === "tutte" || s.vista === "stima") &&
        !incompleto &&
        ![...c.costi, ...c.ricavi].some((r) => r.ivaMancante) && (
          <p>
            Differenza lorda stimata {eur(c.totali.margine.stima)} · include IVA vendite{" "}
            {eur(iva.conIva.iva.vendite)} e IVA acquisti {eur(iva.conIva.iva.acquisti)}
          </p>
        )}
      {riferimento != null && Math.abs(riferimento - dati.ricavi.previsto) >= 0.005 && (
        <p>
          Ricavi dal piano {eur(dati.ricavi.previsto)} · riferimento commessa {eur(riferimento)} (netti)
        </p>
      )}
      {piano.pagatoNoto === false && <p>Pagamenti e residui non disponibili</p>}
      {piano.pagatoNoto !== false && (
        <details>
          <summary className="piano-apri cursor-pointer">
            Residuo stimato da pagare {eur(residuo)} ·{" "}
            {iva.conIva ? "IVA secondo disponibilità" : "equivalente netto"}
          </summary>
          <p>
            Già saldato {eur(c.totali.costi.pagato)} · registrato da saldare {eur(c.totali.costi.daPagare)} + costi
            futuri {eur(c.totali.costi.aFinire)}
          </p>
          <p>
            Incassato {eur(c.totali.ricavi.pagato)} · registrato da incassare {eur(c.totali.ricavi.daPagare)}
          </p>
        </details>
      )}
      {s.picco && (incompleto || piano.calendarioCompleto === false) && (
        <p>Completa date e budget per verificare il fabbisogno.</p>
      )}
      {s.picco && !incompleto && piano.calendarioCompleto !== false && !picco && (
        <p>Nessun fabbisogno nel calendario del piano.</p>
      )}
      {s.picco && !incompleto && piano.calendarioCompleto !== false && picco && (
        <details>
          <summary className="piano-apri cursor-pointer">
            Fabbisogno massimo {eur(piano.capitale.massimoStima)} · {nomeMese(picco)} · Come si calcola?
          </summary>
          <p>Massima differenza cumulata tra uscite ed entrate prima dei finanziamenti, IVA esclusa.</p>
          <p className="my-2">Al picco · uscite {eur(finoAlPicco.reduce((a,m)=>a+m.uscite,0))} − entrate {eur(finoAlPicco.reduce((a,m)=>a+m.entrate,0))}</p>
          <div className="max-h-80 overflow-auto rounded-lg bg-white p-2">
            <table className="w-full whitespace-nowrap text-right text-xs text-slate-900 [&_th]:px-2 [&_td]:px-2 [&_td]:py-1">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  <th>Mese</th>
                  <th>Entrate</th>
                  <th>Uscite</th>
                  <th>Saldo cumulato</th>
                </tr>
              </thead>
              <tbody>
                {piano.cassa.stima.map((m) => (
                  <tr key={m.mese} className={m.mese === picco ? "bg-orange-100 font-bold text-orange-950" : "border-b"}>
                    <th>{nomeMese(m.mese)}</th>
                    <td>{eur(m.entrate)}</td>
                    <td>{eur(m.uscite)}</td>
                    <td>{eur(m.cumulato)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <Link className="inline-block underline" to={link}>
        Apri il dettaglio del piano →
      </Link>
    </div>
  );
}
