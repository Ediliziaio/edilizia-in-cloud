import {
  periodoSal,
  imponibileFattura,
} from "@/lib/subappaltatori/controlloFatturaSubappalto";
import "./dettaglioSub.css";
import { useState } from "react";
import {
  useConfrontoSubappalto,
  type DestinazioneSub,
} from "@/hooks/useConfrontoSubappalto";
import {
  confrontoCommessa,
  importoFacoltativo,
} from "@/lib/subappaltatori/confrontoCommessa";
import { quantitaSub } from "@/lib/subappaltatori/lavoriMisure";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const prezzo = (n: number | null) =>
  n == null ? "Da indicare" : formatCurrency(n);

export function ConfrontoSubappalto(
  props: DestinazioneSub & {
    titolo: string;
    modifica: boolean;
    chiudi: () => void;
  },
) {
  const { query, salva } = useConfrontoSubappalto(props);
  const [errore, setErrore] = useState("");
  const [esteso,espandi]=useState(false);
  const dati = query.data;
  const risultato = dati && confrontoCommessa(dati);
  const c = risultato?.conto;
  const base = dati?.storico[0];
  return (
    <Dialog
      open
      onOpenChange={(aperto) => {
        if (!aperto) props.chiudi();
      }}
    >
      <DialogContent className={"ce-drawer "+(esteso?"ce-esteso":"")}>
        <DialogHeader id="ce-inizio">
          <DialogTitle className="pr-6">{props.titolo}</DialogTitle>
          <DialogDescription>
            Importi IVA esclusa, oneri di sicurezza inclusi. Le misure e le
            fatture documentano lo stesso lavoro e non si sommano ai SAL.
          </DialogDescription>
          <nav aria-label="Sezioni del contratto">
            {c && [["Sintesi","inizio"],["Storico","base"],["SAL e fatture","doc"],["Misure","misure"],["Varianti","varianti"]].map(([label,id])=><button type="button" key={id} onClick={()=>{
              const el=document.getElementById("ce-"+id);
              if(el instanceof HTMLDetailsElement)el.open=true;
              el?.scrollIntoView({block:"start"});
            }}>{label}</button>)}
            <button type="button" aria-pressed={esteso} onClick={()=>espandi(!esteso)}>{esteso?"Riduci":"Espandi"}</button>
          </nav>
        </DialogHeader>
        {query.isError ? (
          <p role="alert">
            Confronto non disponibile.{" "}
            <Button variant="outline" onClick={() => void query.refetch()}>
              Riprova
            </Button>
          </p>
        ) : !dati || !risultato || !c ? (
          <p role="status">Caricamento del contratto…</p>
        ) : (
          <>
            <div className="rounded-xl border bg-slate-50 p-4 dark:bg-muted">
              <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {(
                  [
                    ["Contratto attuale", c.valore],
                    ["Scarto sul budget", risultato.deltaBudget],
                    ["Approvato", c.approvato],
                    ["Residuo su approvato", c.residuoSuApprovato],
                  ] as const
                ).map(([nome, valore]) => (
                  <div key={nome} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{nome}</dt>
                    <dd
                      className={
                        "mt-1 break-words text-lg font-semibold tabular-nums " +
                        (nome === "Scarto sul budget" && valore !== null
                          ? valore > 0
                            ? "text-destructive"
                            : valore < 0
                              ? "text-emerald-700"
                              : ""
                          : "")
                      }
                    >
                      {nome === "Scarto sul budget" &&
                      valore !== null &&
                      valore > 0
                        ? "+"
                        : ""}
                      {prezzo(valore)}
                    </dd>
                  </div>
                ))}
              </dl>
              {c.valore > 0 && (
                <div className="mt-3 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width:
                          Math.min(100, (c.approvato * 100) / c.valore) + "%",
                      }}
                    />
                  </div>
                  <span className="text-xs font-medium">
                    {(c.approvato / c.valore).toLocaleString("it-IT", {
                      style: "percent",
                      maximumFractionDigits: 1,
                    })}{" "}
                    approvato
                  </span>
                </div>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {(
                [
                  [
                    "Affidamento",
                    [
                      ["Budget interno", base?.budget ?? null],
                      ["Offerta della ditta", base?.offerta ?? null],
                      ["Scarto sull’offerta", risultato.deltaOfferta],
                      [
                        dati.varianti.length
                          ? "Prima delle varianti"
                          : "Contratto registrato",
                        risultato.iniziale,
                      ],
                      ["Variazione", risultato.varianti],
                    ],
                  ],
                  [
                    "Avanzamento lavori",
                    [
                      ["SAL presentati", c.eseguito],
                      ["Da verificare", risultato.daVerificare],
                      [
                        "Maturato da fatturare",
                        risultato.imponibiliCompleti
                          ? c.maturatoNonFatturato
                          : null,
                      ],
                      ["Ritenute trattenute", c.ritenuteTrattenute],
                      ["Ritenute svincolate", c.ritenuteSvincolate],
                    ],
                  ],
                  [
                    "Fatture e pagamenti",
                    [
                      [
                        "Fatturato netto",
                        risultato.imponibiliCompleti ? c.fatturato : null,
                      ],
                      ["Pagato sui SAL", c.pagato],
                      ["Acconto previsto", c.acconto],
                      ["Acconto recuperato", c.accontoRecuperato],
                      ["Da recuperare", c.accontoDaRecuperare],
                    ],
                  ],
                ] as const
              ).map(([titolo, righe]) => (
                <section key={titolo} className="min-w-0 rounded-lg border p-3">
                  <h3 className="mb-2 text-sm font-semibold">{titolo}</h3>
                  <dl className="space-y-1.5 text-xs">
                    {righe.map(([nome, valore]) => (
                      <div
                        key={nome}
                        className="flex flex-wrap justify-between gap-1"
                      >
                        <dt className="text-muted-foreground">{nome}</dt>
                        <dd className="font-medium tabular-nums">
                          {prezzo(valore)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              SAL contestati esclusi. Gli scarti confrontano il contratto
              attuale con il budget e l’offerta selezionati. La tabella dei
              pagamenti può includere l’IVA.
            </p>
            {risultato.extra > 0 && (
              <p role="alert">
                Approvato oltre contratto di {prezzo(risultato.extra)}
              </p>
            )}
            {!risultato.imponibiliCompleti && (
              <p role="alert">
                Imponibile mancante su una fattura. Riconciliazione da
                verificare.
              </p>
            )}
            {risultato.imponibiliCompleti &&
              c.avvisi.map((a) => (
                <p key={a} className="text-sm text-amber-800">
                  {a}
                </p>
              ))}
            <details id="ce-base" open={!base} className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">
                Budget e offerta ·{" "}
                {base ? "versione " + base.versione : "riferimenti da inserire"}
              </summary>
              {props.modifica && (
                <form
                  key={base?.versione ?? 0}
                  className="mt-3 grid gap-2 text-sm sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (salva.isPending) return;
                    const form = new FormData(event.currentTarget);
                    setErrore("");
                    try {
                      const budget = importoFacoltativo(
                        String(form.get("budget")),
                      );
                      const offerta = importoFacoltativo(
                        String(form.get("offerta")),
                      );
                      const motivo = String(form.get("motivo")).trim();
                      if (
                        motivo.length < 3 ||
                        (budget == null && offerta == null && !base)
                      )
                        throw new Error(
                          "Indica un riferimento economico e il documento o motivo.",
                        );
                      salva.mutate({
                        budget,
                        offerta,
                        motivo,
                        versione: (base?.versione ?? 0) + 1,
                      });
                    } catch (e) {
                      setErrore((e as Error).message);
                    }
                  }}
                >
                  {(["budget", "offerta"] as const).map((k) => (
                    <label key={k}>
                      {k === "budget"
                        ? "Budget interno (€)"
                        : "Offerta ditta (€)"}
                      <input
                        name={k}
                        defaultValue={base?.[k] ?? ""}
                        inputMode="decimal"
                        placeholder="Non disponibile"
                        className="block w-full rounded-md border p-2"
                      />
                    </label>
                  ))}
                  <label className="sm:col-span-2">
                    Documento di riferimento o motivo della revisione
                    <input
                      name="motivo"
                      required
                      maxLength={400}
                      className="block w-full rounded-md border p-2"
                    />
                  </label>
                  <p>
                    Un campo vuoto indica un valore sconosciuto. Le versioni
                    precedenti restano nello storico.
                  </p>
                  <Button disabled={salva.isPending || query.isFetching}>
                    Salva versione
                  </Button>
                  {(errore || salva.error) && (
                    <p role="alert">{errore || salva.error?.message}</p>
                  )}
                  {salva.isError && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void query.refetch()}
                    >
                      Ricarica
                    </Button>
                  )}
                </form>
              )}
              {dati.storico.length > 0 && (
                <p className="mt-3 text-xs">Ultime 50 versioni manuali</p>
              )}
              {dati.storico.map((v) => (
                <p className="py-1 text-sm" key={v.versione}>
                  v{v.versione} ·{" "}
                  {new Date(v.inserito_il).toLocaleDateString("it-IT")} · Budget{" "}
                  {prezzo(v.budget)} · Offerta {prezzo(v.offerta)} · {v.motivo}
                </p>
              ))}
            </details>
            <details id="ce-doc" className="rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer font-medium">
                Documenti · {dati.sal.length} SAL · {dati.fatture.length}{" "}
                {dati.fatture.length === 1
                  ? "documento fiscale"
                  : "documenti fiscali"}
              </summary>
              {dati.sal.map((s) => (
                <p key={s.id} className="border-b py-2">
                  SAL {s.numero_sal} · {s.data_emissione} · {s.stato} · Periodo{" "}
                  {prezzo(periodoSal(s))} · Ritenuta{" "}
                  {prezzo(s.ritenuta_importo)} · Pagato{" "}
                  {prezzo(
                    s.pagato_registrato ??
                      (s.stato === "pagato" ? s.importo_netto : 0),
                  )}
                </p>
              ))}
              {dati.fatture.map((f) => (
                <p key={f.id} className="border-b py-2">
                  {f.tipo_documento === "TD04" ? "Nota di credito" : "Fattura"}{" "}
                  {f.numero_fattura} · {f.stato} ·{" "}
                  {f.subappalto_acconto
                    ? "Acconto"
                    : f.sal_subappaltatore_id
                      ? "SAL " +
                        (dati.sal.find((s) => s.id === f.sal_subappaltatore_id)
                          ?.numero_sal ?? "da verificare")
                      : "Senza SAL"}{" "}
                  ·{" "}
                  {f.imponibile_totale == null
                    ? "Imponibile mancante"
                    : prezzo(imponibileFattura(f))}
                </p>
              ))}
            </details>
            <h3 id="ce-misure" className="font-semibold">
              Lavorazioni{" "}
              {dati.quadri[0]
                ? "· revisione " + dati.quadri[0].revisione
                : "· allegato contrattuale"}
            </h3>
            {!risultato.righe.length ? (
              <p>
                Elenco delle lavorazioni mancante o non riconciliato con il
                contratto.
              </p>
            ) : (
              <div
                className="min-w-0 overflow-x-auto"
                tabIndex={0}
                role="region"
                aria-label="Quantità e costi per lavorazione"
              >
                <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
                  <thead>
                    <tr>
                      {[
                        "Lavorazione",
                        "Prevista",
                        "Prezzo",
                        "Pattuito",
                        "Dichiarata",
                        "Riconosciuta",
                        "Scarto verificato",
                        "Valore scarto",
                        "Residua",
                        "Valore riconosciuto",
                        "Fuori SAL",
                      ].map((t) => (
                        <th key={t} className="p-2 first:text-left">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {risultato.righe.map(
                      ({
                        voce: v,
                        esito: e,
                        previsto,
                        dichiarata,
                        scarto,
                        valoreScarto,
                        eccedenza,
                        misure,
                      }) => (
                        <tr key={v.id} className="border-t [&>td]:p-2">
                          <td className="max-w-64 whitespace-normal text-left">
                            <strong>{v.descrizione}</strong>
                            {misure.length > 0 && (
                              <details>
                                <summary className="cursor-pointer">
                                  {misure.length}{" "}
                                  {misure.length === 1 ? "rilievo" : "rilievi"}
                                </summary>
                                {misure.map((m) => (
                                  <p key={m.id}>
                                    {m.data_rilievo
                                      .split("-")
                                      .reverse()
                                      .join("/")}{" "}
                                    · {m.riferimento} ·{" "}
                                    {quantitaSub(m.quantita_dichiarata, v)} ·{" "}
                                    {m.stato}
                                    {m.sal_id
                                      ? " · SAL " +
                                        (dati.sal.find((s) => s.id === m.sal_id)
                                          ?.numero_sal ?? "da verificare")
                                      : ""}
                                  </p>
                                ))}
                              </details>
                            )}
                            {!!eccedenza && (
                              <p className="text-destructive">
                                Oltre contratto {quantitaSub(eccedenza, v)}
                              </p>
                            )}
                          </td>
                          <td>{quantitaSub(v.quantita, v)}</td>
                          <td>{prezzo(v.prezzo)}</td>
                          <td>{prezzo(previsto)}</td>
                          <td>
                            {dichiarata == null
                              ? "—"
                              : quantitaSub(dichiarata, v)}
                          </td>
                          <td>{e ? quantitaSub(e.riconosciuta, v) : "—"}</td>
                          <td>
                            {scarto == null ? "—" : quantitaSub(scarto, v)}
                          </td>
                          <td
                            className={
                              valoreScarto ? "font-medium text-amber-700" : ""
                            }
                          >
                            {prezzo(valoreScarto)}
                          </td>
                          <td>{e ? quantitaSub(e.residua, v) : "—"}</td>
                          <td>{e ? prezzo(e.importoRiconosciuto) : "—"}</td>
                          <td>{e ? prezzo(e.nonContabilizzato) : "—"}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {dati.quadri.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Lo scarto confronta dichiarato e riconosciuto sui soli rilievi
                verificati, al prezzo del quadro. Non genera costi.
              </p>
            )}
            {!dati.quadri.length && (
              <p>
                Quadro misure assente. Le quantità eseguite non sono
                disponibili.
              </p>
            )}
            {risultato.fuoriQuadro.length > 0 && (
              <p role="alert">
                {risultato.fuoriQuadro.length} rilievi di revisioni precedenti o
                senza voce. Verificare prima di usare i residui.
              </p>
            )}
            <h3 id="ce-varianti" className="font-semibold">Varianti · {dati.varianti.length}</h3>
            {dati.varianti.map((v) => (
              <p className="text-sm" key={v.id}>
                {new Date(v.created_at).toLocaleDateString("it-IT")} ·{" "}
                {v.motivo} ·{" "}
                {prezzo(Number(v.importo_prima) + Number(v.oneri_prima ?? 0))} →{" "}
                {prezzo(Number(v.importo_dopo) + Number(v.oneri_dopo ?? 0))}
              </p>
            ))}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
