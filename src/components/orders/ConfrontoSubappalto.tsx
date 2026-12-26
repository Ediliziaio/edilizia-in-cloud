import { TabellaASchede } from "@/components/common/TabellaASchede";
import {
  periodoSal,
  imponibileFattura,
} from "@/lib/subappaltatori/controlloFatturaSubappalto";
import "./dettaglioSub.css";
import { Fragment, lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Maximize2, Minimize2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useConfrontoSubappalto,
  type DestinazioneSub,
} from "@/hooks/useConfrontoSubappalto";
import {
  confrontoCommessa,
  type DatiConfronto,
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

type Confronto = ReturnType<typeof confrontoCommessa>;
type Riga = Confronto["righe"][number];

const dataBreve = (data?: string) =>
  data ? data.slice(0, 10).split("-").reverse().join("/") : "—";

function Scarto({ valore }: { valore: number | null }) {
  if (valore == null) return <>Da indicare</>;
  return (
    <span className={valore > 0 ? "text-destructive" : valore < 0 ? "text-emerald-700" : ""}>
      {valore > 0 && "+"}{prezzo(valore)}
    </span>
  );
}

function Indicatori({ valori }: { valori: [string, ReactNode][] }) {
  return (
    <dl className="ce-indicatori">
      {valori.map(([nome, valore]) => (
        <div key={nome}><dt>{nome}</dt><dd>{valore}</dd></div>
      ))}
    </dl>
  );
}

function Tabella({ titolo, colonne, children }: {
  titolo: string;
  colonne: string[];
  children: ReactNode;
}) {
  return (
    <div className="ce-tabella" role="region" aria-label={titolo} tabIndex={0}>
      <TabellaASchede aria-label={titolo}>
        <thead><tr>{colonne.map(nome => <th key={nome} scope="col">{nome}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </TabellaASchede>
    </div>
  );
}

function Celle({ colonne, valori }: { colonne: string[]; valori: ReactNode[] }) {
  return <>{valori.map((valore, i) => i === 0
    ? <th scope="row" key={colonne[i]}>{valore}</th>
    : <td key={colonne[i]} data-campo={colonne[i]}>{valore}</td>
  )}</>;
}

const lavori = ["Lavorazione", "Prevista", "Dichiarata", "Riconosciuta", "Residua", "Scarto verificato", "Valore riconosciuto"];
const rilievi = ["Data e riferimento", "Stato", "Dichiarata", "Riconosciuta", "Scarto", "SAL", "Importo riconosciuto"];
const stati = ["SAL", "Data", "Stato", "Importo periodo", "Ritenuta", "Netto", "Pagato"];
const documenti = ["Documento", "Stato", "Abbinamento", "Imponibile"];
const revisioni = ["Versione", "Data", "Budget", "Offerta", "Riferimento"];
const varianti = ["Data e motivo", "Prima", "Dopo", "Variazione"];

function RigaLavorazione({ riga, numeri, unica }: {
  riga: Riga;
  numeri: Map<string, number>;
  unica: boolean;
}) {
  const { voce: v, esito, misure, dichiarata, scarto, valoreScarto, previsto, eccedenza } = riga;
  const [aperta, setAperta] = useState(unica && misure.length <= 3);
  const q = (n: number | null | undefined) => n == null ? "—" : quantitaSub(Number(n), v);
  const ordinate = useMemo(() => misure.slice().sort((a, b) =>
    a.data_rilievo.localeCompare(b.data_rilievo) || a.riferimento.localeCompare(b.riferimento, "it", { numeric: true })
  ), [misure]);
  const titolo = misure.length === 0 ? v.descrizione : (
    <button type="button" className="ce-voce" aria-expanded={aperta} onClick={() => setAperta(!aperta)}>
      <ChevronRight size={15} aria-hidden />
      <span>{v.descrizione}</span>
      <span className="ce-numero">{misure.length} {misure.length === 1 ? "rilievo" : "rilievi"}</span>
    </button>
  );
  return (
    <>
      <tr className="ce-lavoro">
        <Celle colonne={lavori} valori={[
          <Fragment key="titolo">{titolo}
            {!!eccedenza && <small className="block text-destructive">Oltre contratto {q(eccedenza)}</small>}
          </Fragment>,
          q(v.quantita), q(dichiarata), <strong key="ric">{q(esito?.riconosciuta)}</strong>,
          q(esito?.residua),
          <span key="scarto" className={scarto ? "ce-differenza" : ""}>
            {q(scarto)}{!!valoreScarto && <small className="block">{prezzo(valoreScarto)}</small>}
          </span>,
          <strong key="valore">{esito ? prezzo(esito.importoRiconosciuto) : "—"}</strong>,
        ]} />
      </tr>
      {(aperta || !misure.length) && (
        <tr className="ce-rilievi">
          <td colSpan={lavori.length}>
            <div className="ce-condizioni">
              <span>Prezzo unitario <b>{prezzo(v.prezzo)}</b></span>
              <span>Importo pattuito <b>{prezzo(previsto)}</b></span>
              {esito && <span>Riconosciuto fuori SAL <b>{prezzo(esito.nonContabilizzato)}</b></span>}
            </div>
            {scarto != null && scarto !== 0 && valoreScarto != null && (
              <p className="ce-calcolo">
                <strong>Scarto sui rilievi verificati</strong>
                <span>{q(scarto)} × {prezzo(v.prezzo)} = <b>{prezzo(valoreScarto)}</b></span>
                <span>Escluso dai costi</span>
              </p>
            )}
            {misure.length > 0 && (
              <Tabella titolo={"Rilievi di " + v.descrizione} colonne={rilievi}>
                {ordinate.map(m => {
                  const riconosciuta = m.stato === "riconosciuta" ? m.quantita_riconosciuta : null;
                  const differenza = riconosciuta == null ? null : Number(m.quantita_dichiarata) - Number(riconosciuta);
                  return (
                    <tr key={m.id}>
                      <Celle colonne={rilievi} valori={[
                        <Fragment key="rif">{dataBreve(m.data_rilievo)} · {m.riferimento}</Fragment>,
                        riconosciuta == null ? "Da verificare" : "Verificato",
                        q(m.quantita_dichiarata), q(riconosciuta),
                        <span key="delta" className={differenza ? "ce-differenza" : ""}>{q(differenza)}</span>,
                        m.sal_id ? "SAL " + (numeri.get(m.sal_id) ?? "da verificare") : "—",
                        riconosciuta == null || m.importo_riconosciuto == null ? "—" : prezzo(m.importo_riconosciuto),
                      ]} />
                    </tr>
                  );
                })}
              </Tabella>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function Documenti({ dati, risultato, numeri }: {
  dati: DatiConfronto;
  risultato: Confronto;
  numeri: Map<string, number>;
}) {
  const c = risultato.conto;
  return (
    <>
      <Indicatori valori={[
        ["Fatturato netto", risultato.imponibiliCompleti ? prezzo(c.fatturato) : "Da verificare"],
        ["Maturato da fatturare", risultato.imponibiliCompleti ? prezzo(c.maturatoNonFatturato) : "Da verificare"],
        ["Pagato sui SAL", prezzo(c.pagato)],
        ["Residuo pagamenti SAL", prezzo(c.daPagare)],
      ]} />
      <h3>Stati di avanzamento · {dati.sal.length}</h3>
      {dati.sal.length > 0 && (
        <Tabella titolo="Stati di avanzamento" colonne={stati}>
          {dati.sal.slice().sort((a,b) => (a.numero_sal ?? 0) - (b.numero_sal ?? 0)).map(s => (
            <tr key={s.id}>
              <Celle colonne={stati} valori={[
                "SAL " + (s.numero_sal ?? "—"), dataBreve(s.data_emissione),
                s.stato === "contestato" ? "Contestato · escluso" : s.stato,
                prezzo(periodoSal(s)), prezzo(s.ritenuta_importo), prezzo(s.importo_netto),
                prezzo(s.pagato_registrato ?? (s.stato === "pagato" ? s.importo_netto : 0)),
              ]} />
            </tr>
          ))}
        </Tabella>
      )}
      <div className="ce-condizioni">
        <span>Presentati <b>{prezzo(c.eseguito)}</b></span>
        <span>Da verificare <b>{prezzo(risultato.daVerificare)}</b></span>
        <span>Ritenute trattenute <b>{prezzo(c.ritenuteTrattenute)}</b></span>
        <span>Svincolate <b>{prezzo(c.ritenuteSvincolate)}</b></span>
      </div>
      <h3>Fatture e note di credito · {dati.fatture.length}</h3>
      {dati.fatture.length > 0 && (
        <Tabella titolo="Documenti fiscali" colonne={documenti}>
          {dati.fatture.map(f => (
            <tr key={f.id}>
              <Celle colonne={documenti} valori={[
                (f.tipo_documento === "TD04" ? "Nota di credito " : "Fattura ") + (f.numero_fattura ?? "—"),
                f.stato === "rifiutata" ? "Rifiutata · esclusa" : f.stato ?? "—",
                f.subappalto_acconto ? "Acconto" : f.sal_subappaltatore_id
                  ? "SAL " + (numeri.get(f.sal_subappaltatore_id) ?? "da verificare") : "Senza SAL",
                f.imponibile_totale == null ? "Imponibile mancante" : prezzo(imponibileFattura(f)),
              ]} />
            </tr>
          ))}
        </Tabella>
      )}
      <p className="ce-nota">Le fatture documentano il lavoro già maturato sui SAL. I pagamenti possono includere l’IVA.</p>
      <details>
        <summary>Acconti · {prezzo(c.accontoDaRecuperare)} da recuperare</summary>
        <div className="ce-condizioni">
          <span>Previsto <b>{prezzo(c.acconto)}</b></span>
          <span>Fatturato <b>{prezzo(c.accontoFatturato)}</b></span>
          <span>Recuperato <b>{prezzo(c.accontoRecuperato)}</b></span>
        </div>
      </details>
    </>
  );
}

const AnalisiAffidamento = lazy(() => import("./AnalisiAffidamento"));

export function ConfrontoSubappalto(
  props: DestinazioneSub & {
    titolo: string;
    mostraMargine?: boolean;
    modifica: boolean;
    chiudi: () => void;
  },
) {
  const { query, salva } = useConfrontoSubappalto(props);
  const [errore, setErrore] = useState("");
  const [analisi, apriAnalisi] = useState(false);
  const [esteso, espandi] = useState(false);
  const dati = query.data;
  const risultato = useMemo(() => dati && confrontoCommessa(dati), [dati]);
  const c = risultato?.conto;
  const base = dati?.storico[0];
  const percentuale = c && c.valore > 0 ? c.approvato / c.valore : null;
  const numeri = useMemo(() => {
    const indice = new Map<string, number>();
    for (const sal of dati?.sal ?? []) {
      if (sal.id && sal.numero_sal != null) indice.set(sal.id, sal.numero_sal);
    }
    return indice;
  }, [dati?.sal]);
  return (
    <Dialog open onOpenChange={aperto => { if (!aperto) props.chiudi(); }}>
      <DialogContent className={"ce-drawer p-0" + (esteso ? " ce-esteso" : "")}>
        <DialogHeader className="ce-testata">
          <DialogTitle>{props.titolo}</DialogTitle>
          <DialogDescription>Subappalto · Importi senza IVA, inclusi gli oneri di sicurezza</DialogDescription>
          <button type="button" className="ce-espandi" onClick={() => espandi(!esteso)}
            aria-label={esteso ? "Riduci finestra" : "Espandi finestra"} title={esteso ? "Riduci" : "Espandi"}>
            {esteso ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
          </button>
        </DialogHeader>
        {query.isError ? (
          <p className="p-5" role="alert">
            Confronto non disponibile.{" "}
            <Button variant="outline" onClick={() => void query.refetch()}>Riprova</Button>
          </p>
        ) : !dati || !risultato || !c ? (
          <p className="p-5" role="status">Caricamento del contratto…</p>
        ) : (
          <Tabs defaultValue="lavori" className="ce-sezioni">
            <TabsList aria-label="Sezioni del contratto" className="ce-scelta">
              <TabsTrigger value="lavori">Lavorazioni</TabsTrigger>
              <TabsTrigger value="doc">SAL e fatture</TabsTrigger>
              <TabsTrigger value="base">Contratto</TabsTrigger>
            </TabsList>
            <TabsContent value="lavori" forceMount className="ce-corpo">
              <Indicatori valori={[
                ["Budget interno", prezzo(base?.budget ?? null)],
                ["Offerta della ditta", prezzo(base?.offerta ?? null)],
                ["Contratto attuale", prezzo(c.valore)],
                ["Scarto sul budget", <Scarto key="budget" valore={risultato.deltaBudget} />],
              ]} />
              <div className="ce-stato">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>SAL approvati <strong>{prezzo(c.approvato)}</strong>
                    {percentuale != null && <> · {percentuale.toLocaleString("it-IT", {style:"percent", maximumFractionDigits:1})}</>}
                  </span>
                  <span>Residuo contrattuale <strong>{prezzo(c.residuoSuApprovato)}</strong></span>
                </div>
                {percentuale != null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{width: Math.min(100, Math.max(0, percentuale * 100)) + "%"}} />
                </div>}
              </div>
              {risultato.extra > 0 && <p role="alert">Approvato oltre contratto di {prezzo(risultato.extra)}</p>}
              {!risultato.imponibiliCompleti && <p role="alert">Imponibile mancante su una fattura. Verifica la riconciliazione.</p>}
              {risultato.imponibiliCompleti && c.avvisi.map(a => <p role="alert" key={a}>{a}</p>)}
              <h3>Quantità e importi <small>{dati.quadri[0] ? "Revisione " + dati.quadri[0].revisione : "Allegato contrattuale"}</small></h3>
              {!risultato.righe.length ? (
                <p>Elenco delle lavorazioni mancante o non riconciliato con il contratto.</p>
              ) : (
                <Tabella titolo="Quantità e costi per lavorazione" colonne={lavori}>
                  {risultato.righe.map(r => <RigaLavorazione key={r.voce.id} riga={r} numeri={numeri} unica={risultato.righe.length === 1} />)}
                </Tabella>
              )}
              {dati.quadri.length > 0 ? (
                <p className="ce-nota">Lo scarto confronta le quantità dichiarate e riconosciute dei soli rilievi verificati. I SAL contestati sono esclusi dall’avanzamento.</p>
              ) : <p className="ce-nota">Quadro misure assente. Le quantità eseguite non sono disponibili.</p>}
              {risultato.fuoriQuadro.length > 0 && (
                <p role="alert">{risultato.fuoriQuadro.length} rilievi di revisioni precedenti o senza voce. Verifica i residui.</p>
              )}
            </TabsContent>
            <TabsContent value="doc" className="ce-corpo">
              <Documenti dati={dati} risultato={risultato} numeri={numeri} />
            </TabsContent>
            <TabsContent value="base" forceMount className="ce-corpo">
              <Indicatori valori={[
                ["Contratto iniziale", prezzo(risultato.iniziale)],
                ["Lavori extra", <Scarto key="varianti" valore={risultato.varianti} />],
                ["Contratto attuale", prezzo(c.valore)],
                ["Scarto sull’offerta", <Scarto key="offerta" valore={risultato.deltaOfferta} />],
              ]} />
              {props.mostraMargine && <>
                <button type="button" className="text-sm font-medium text-primary" aria-expanded={analisi}
                  onClick={()=>apriAnalisi(!analisi)}>{analisi ? "Chiudi analisi" : "Margine e storico aziendale"}</button>
                {analisi && <Suspense fallback={<p role="status">Apertura analisi…</p>}>
                  <AnalisiAffidamento key={props.contrattoId} companyId={props.companyId} contrattoId={props.contrattoId}
                    orderId={props.orderId} contratto={c.valore} voci={risultato.righe.map(r=>r.voce)}/>
                </Suspense>}
              </>}
              <h3>Lavori extra · {dati.varianti.length}</h3>
              {dati.varianti.length > 0 && (
                <Tabella titolo="Lavori extra contrattuali" colonne={varianti}>
                  {dati.varianti.map(v => {
                    const prima = Number(v.importo_prima) + Number(v.oneri_prima ?? 0);
                    const dopo = Number(v.importo_dopo) + Number(v.oneri_dopo ?? 0);
                    return <tr key={v.id}><Celle colonne={varianti} valori={[
                      new Date(v.created_at).toLocaleDateString("it-IT") + " · " + v.motivo,
                      prezzo(prima), prezzo(dopo), <Scarto key="delta" valore={Math.round((dopo-prima)*100)/100} />,
                    ]}/></tr>;
                  })}
                </Tabella>
              )}
              <h3>Budget e offerte <small>Ultime 50 versioni</small></h3>
              {dati.storico.length > 0 ? (
                <Tabella titolo="Storico delle revisioni" colonne={revisioni}>
                  {dati.storico.map(v => <tr key={v.versione}><Celle colonne={revisioni} valori={[
                    "v" + v.versione, new Date(v.inserito_il).toLocaleDateString("it-IT"),
                    prezzo(v.budget), prezzo(v.offerta), v.motivo,
                  ]}/></tr>)}
                </Tabella>
              ) : <p className="ce-nota">Budget e offerta da inserire.</p>}
              {props.modifica && (
                <details open={!base}>
                  <summary>{base ? "Registra una nuova versione" : "Inserisci budget e offerta"}</summary>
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
                </details>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
