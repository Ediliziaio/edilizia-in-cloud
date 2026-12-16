import { UniformSelect } from "@/components/ui/uniform-select";
import { modificaNota } from "@/lib/programmazione/modificheNota";
import { supabase } from "@/integrations/supabase/client";
import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  creaRiconoscitore,
  dettaturaDisponibile,
  type Riconoscitore,
} from "@/lib/planimetrie/dettatura";
import {
  analizza,
  prepara,
  type Proposta,
} from "@/lib/programmazione/analisiNota";
import { useCercaCommesse } from "@/hooks/useProgrammazioneGiornata";
import type { Props } from "./BloccoNote";
export function Dettatura({ aggiungi }: { aggiungi: (t: string) => void }) {
  const ref = useRef<Riconoscitore | null>(null);
  const [voce, ascolta] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ricevi = useRef(aggiungi);
  useEffect(() => {
    ricevi.current = aggiungi;
  });
  function stop() {
    clearTimeout(timer.current);
    const r = ref.current;
    ref.current = null;
    if (r) {
      r.onend = r.onresult = r.onerror = null;
      r.stop();
    }
  }
  useEffect(() => () => stop(), []);
  if (!dettaturaDisponibile())
    return <p>Per dettare usa il microfono della tastiera.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (voce) {
            stop();
            ascolta(false);
            return;
          }
          try {
            const r = creaRiconoscitore();
            if (!r) return;
            ref.current = r;
            r.lang = "it-IT";
            r.continuous = true;
            r.interimResults = false;
            r.onresult = (e) => {
              const parti: string[] = [];
              for (let i = e.resultIndex; i < e.results.length; i++)
                if (e.results[i].isFinal)
                  parti.push(e.results[i][0].transcript);
              if (parti.length) ricevi.current(parti.join(" "));
            };
            r.onend = () => {
              clearTimeout(timer.current);
              ascolta(false);
              ref.current = null;
            };
            r.onerror = () => {
              stop();
              ascolta(false);
              toast.error("Dettatura interrotta. Verifica microfono e rete.");
            };
            r.start();
            ascolta(true);
            timer.current = setTimeout(() => {
              stop();
              ascolta(false);
            }, 60000);
          } catch {
            ascolta(false);
            toast.error("Microfono non disponibile");
          }
        }}
      >
        {voce ? "Ferma dettatura" : "Detta in italiano"}
      </Button>
      <small>
        Massimo 60 s. Il browser può inviare la voce al proprio servizio.
      </small>
    </div>
  );
}
export function AnteprimaNota(
  p: Props & {
    testo: string;
    pronta: boolean;
    versioneNota: number;
    conferma?: { nota: number; giornata: number; comando: boolean };
  },
) {
  const [righe, set] = useState<Proposta[]>([]);
  const [ricerca, cerca] = useState("");
  const [termine, filtra] = useState("");
  const [extra, aggiungi] = useState<Props["commesse"]>([]);
  const [base, snapshot] = useState("");
  const [ultima, applicata] = useState<{ testo: string; firma: string }>();
  const firma = JSON.stringify(p.giornata.interventi);
  const q = useCercaCommesse(termine, { enabled: !!termine });
  const c = {
    ...p,
    commesse: [
      ...new Map([...p.commesse, ...extra].map((x) => [x.id, x])).values(),
    ],
  };
  const [estratti, memorizzaEstratti] = useState(
    () => new Map<string, string>(),
  );
  const [analisi, inCorso] = useState(false);
  const esito = prepara(p.giornata, righe, c);
  const [originale, ricorda] = useState("");
  const [revisione, memorizza] = useState("");
  const revisioneAttuale = JSON.stringify([
    p.versioneNota,
    p.versioneGiornata,
    p.alias,
  ]);
  const valida =
    originale === p.testo && base === firma && revisione === revisioneAttuale;
  const [azione, proponi] = useState(false);
  const [accettata, accetta] = useState(false);
  const modifica =
    azione && valida ? modificaNota(originale, p.giornata, c, p.alias) : null;
  const giaEseguita = p.conferma?.comando && p.conferma.nota === p.versioneNota;
  function conferma(nuova: Props["giornata"], comando: boolean) {
    if (!valida || !p.pronta || nuova === p.giornata || giaEseguita) return;
    const completa = { ...nuova, parziale: false };
    p.cambia((g) => (JSON.stringify(g.interventi) === firma ? completa : g), {
      conferma: {
        nota: p.versioneNota,
        versione: p.versioneGiornata ?? 0,
        comando,
      },
    });
    applicata({ testo: p.testo, firma: JSON.stringify(completa.interventi) });
    set([]);
    proponi(false);
    accetta(false);
  }
  return (
    <div className="space-y-3">
      <Button
        disabled={analisi || !p.pronta || !p.testo.trim()}
        onClick={() => {
          try {
            const cambio = modificaNota(p.testo, p.giornata, c, p.alias);
            proponi(!!cambio);
            accetta(false);
            memorizza(revisioneAttuale);
            const r = cambio
              ? []
              : analizza(p.testo, c, p.giornata.giorno, p.alias, p.oggi);
            set(r);
            snapshot(firma);
            ricorda(p.testo);
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      >
        Analizza programmazione
      </Button>
      {p.importaEccezioni && /\bcome oggi\b/i.test(p.testo) && (
        <Button className="ml-1" variant="outline" onClick={p.importaEccezioni}>
          Scegli cosa mantenere di oggi
        </Button>
      )}
      {p.conferma && (
        <p role="status">
          {p.conferma.nota !== p.versioneNota || !p.pronta
            ? "Nota modificata o in attesa di sincronizzazione"
            : p.conferma.giornata !== p.versioneGiornata
              ? "Giornata modificata dopo la conferma della nota"
              : "Conferma salvata per la nota v" + p.conferma.nota}
        </p>
      )}
      {azione && !valida && (
        <p role="alert">Dati cambiati. Ripeti l’analisi.</p>
      )}
      {modifica && (
        <div className="space-y-3 rounded-lg border p-3">
          <h3 className="font-semibold">Modifica del {p.giornata.giorno}</h3>
          {giaEseguita ? (
            <p>Questa modifica è già stata confermata.</p>
          ) : modifica.errore ? (
            <p role="alert">{modifica.errore}</p>
          ) : (
            <>
              <p className="whitespace-pre-line">{modifica.descrizione}</p>
              {modifica.avvisi.map((a) => (
                <p key={a} role="alert">
                  {a}
                </p>
              ))}
              <label className="block">
                <input
                  type="checkbox"
                  checked={accettata}
                  onChange={(e) => accetta(e.target.checked)}
                />{" "}
                Ho verificato la modifica
              </label>
              <Button
                disabled={!accettata || !p.pronta}
                onClick={() => conferma(modifica.giornata, true)}
              >
                Conferma modifica nella bozza
              </Button>
            </>
          )}
        </div>
      )}
      {ultima && !p.conferma && (
        <p role="status">
          {ultima.testo !== p.testo
            ? "Nota modificata dopo la conferma"
            : ultima.firma !== firma
              ? "Assegnazioni cambiate dopo la conferma"
              : "Verifica lo stato di salvataggio della giornata"}
        </p>
      )}
      {!!righe.length &&
        (!valida ? (
          <p role="alert">Nota o assegnazioni cambiate. Ripeti l’analisi.</p>
        ) : (
          <>
            <p>
              Anteprima per {p.giornata.giorno}. Verifica anche le parole non
              riconosciute. Vengono trasferiti solo i campi selezionati.
            </p>
            <input
              aria-label="Cerca altro cantiere"
              className="rounded border p-2"
              value={ricerca}
              onChange={(e) => cerca(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={ricerca.trim().length < 2}
              onClick={() => filtra(ricerca.trim())}
            >
              Cerca altro cantiere
            </Button>
            {q.isError && <span>Ricerca non disponibile</span>}
            {termine &&
              q.data?.map((x) => (
                <Button
                  variant="outline"
                  key={x.id}
                  onClick={() => {
                    aggiungi([...extra, x]);
                    filtra("");
                    cerca("");
                  }}
                >
                  + {x.cliente} {x.codice} {x.indirizzo}
                </Button>
              ))}
            {righe.map((r, k) => {
              const patch = (delta: Partial<Proposta>) =>
                set((old) =>
                  old.map((row, i) => (i === k ? { ...row, ...delta } : row)),
                );
              return (
                <fieldset
                  key={k}
                  disabled={analisi}
                  className="grid min-w-0 gap-2 rounded-lg border p-3"
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={r.includi}
                      onChange={(e) => patch({ includi: e.target.checked })}
                    />{" "}
                    Includi nella giornata del {p.giornata.giorno}
                  </label>
                  <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">
                    {r.originale}
                    {righe.length>1 && <button type="button" disabled={!valida || analisi} className="ml-2 rounded-md bg-orange-50 px-2 py-1 text-xs font-medium text-orange-800" onClick={()=>set([r])}>Prepara solo questa scheda</button>}
                  </blockquote>
                  {p.ai &&
                    r.dubbi.length > 0 &&
                    r.originale.length <= 1500 &&
                    !r.nota && (
                      <Button
                        variant="outline"
                        type="button"
                        className="h-auto whitespace-normal"
                        onClick={async () => {
                          const chiave = JSON.stringify([
                            p.company,
                            p.utente,
                            r.originale,
                          ]);
                          const salvato = estratti.get(chiave);
                          if (salvato) {
                            patch({ nota: salvato, includi: false });
                            return;
                          }
                          inCorso(true);
                          try {
                            const { data, error } =
                              await supabase.functions.invoke(
                                "programmazione-interpreta",
                                {
                                  body: {
                                    company: p.company,
                                    testo: r.originale,
                                  },
                                  signal: AbortSignal.timeout(18000),
                                },
                              );
                            const parti: unknown = data?.istruzioni;
                            if (
                              error ||
                              !Array.isArray(parti) ||
                              !parti.length ||
                              parti.length > 10 ||
                              !parti.every(
                                (t) =>
                                  typeof t === "string" &&
                                  t.trim() &&
                                  r.originale.includes(t),
                              ) ||
                              parti.join("\n").length > 1000
                            )
                              throw Error();
                            memorizzaEstratti((prima) =>
                              new Map(prima.size >= 50 ? [] : prima).set(
                                chiave,
                                parti.join("\n"),
                              ),
                            );
                            patch({ nota: parti.join("\n"), includi: false });
                          } catch {
                            toast.error(
                              "AI non disponibile. La nota è salva, puoi completare la scheda a mano.",
                            );
                          } finally {
                            inCorso(false);
                          }
                        }}
                      >
                        {estratti.has(
                          JSON.stringify([p.company, p.utente, r.originale]),
                        )
                          ? "Riusa istruzioni senza nuovi crediti"
                          : "Invia solo questo blocco all’AI per estrarre le istruzioni · usa crediti"}
                      </Button>
                    )}
                  {r.dubbi.map((d) => (
                    <p key={d} className="text-amber-800">
                      {d}
                    </p>
                  ))}
                  <UniformSelect
                    aria-label="Cantiere"
                    className="min-w-0 rounded border p-2"
                    value={r.cantiere}
                    onChange={(e) =>
                      patch({ cantiere: e.target.value, faseId: undefined })
                    }
                  >
                    <option value="">Scegli cantiere</option>
                    <option value="libero">Attività senza commessa</option>
                    {c.commesse
                      .filter((x) => !x.chiusa)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.cliente || x.descrizione} {x.codice} {x.indirizzo}
                        </option>
                      ))}
                  </UniformSelect>
                  {p.fasi?.some((f) => f.orderId === r.cantiere) && (
                    <UniformSelect
                      aria-label="Lavorazione"
                      className="min-w-0 rounded border p-2"
                      value={r.faseId ?? ""}
                      onChange={(e) => patch({ faseId: e.target.value })}
                    >
                      <option value="">Mantieni la fase attuale</option>
                      {p.fasi
                        .filter((f) => f.orderId === r.cantiere)
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nome}
                          </option>
                        ))}
                    </UniformSelect>
                  )}
                  {r.cantiere === "libero" && (
                    <input
                      className="rounded border p-2"
                      aria-label="Titolo attività"
                      placeholder="Es. Carico in magazzino"
                      maxLength={120}
                      value={r.attivita ?? ""}
                      onChange={(e) => patch({ attivita: e.target.value })}
                    />
                  )}
                  <div className="flex flex-wrap gap-3">
                    {(["inizio", "fine"] as const).map((f) => (
                      <label key={f}>
                        {f}{" "}
                        <input
                          type="time"
                          value={r[f]}
                          onChange={(e) => patch({ [f]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  {p.notte&&r.inizio&&r.fine&&r.inizio>r.fine&&r.fine!=="00:00"&&<Button type="button" variant="outline" disabled={!p.pronta||!valida||analisi||!!giaEseguita}
                    onClick={()=>{
                      const proposta=prepara({giorno:p.giornata.giorno,interventi:[]},[{...r,includi:true,fine:"24:00"}],c);
                      const turno=proposta.giornata.interventi[0];
                      if(!turno||proposta.errori.length){toast.error(proposta.errori.join(" · ")||"Verifica la scheda");return;}
                      p.notte?.({...turno,fine:r.fine});
                    }}>Verifica turno su due giorni</Button>}
                  {(["persone", "mezzi"] as const).map((f) => (
                    <details key={f}>
                      <summary className="cursor-pointer capitalize">
                        {f} ·{" "}
                        {r[f]
                          .map((id) => c[f].find((x) => x.id === id))
                          .map((x) =>
                            x
                              ? x.nome +
                                " " +
                                ("cognome" in x ? x.cognome : (x.targa ?? ""))
                              : "Da verificare",
                          )
                          .join(", ") || "Nessuno"}
                      </summary>
                      <div className="max-h-44 overflow-y-auto">
                        {c[f].map((x) => (
                          <label key={x.id} className="block p-1">
                            <input
                              type="checkbox"
                              checked={r[f].includes(x.id)}
                              onChange={(e) =>
                                patch({
                                  [f]: e.target.checked
                                    ? [...r[f], x.id]
                                    : r[f].filter((id) => id !== x.id),
                                })
                              }
                            />{" "}
                            {x.nome} {"cognome" in x ? x.cognome : x.targa}{" "}
                            {"assenza" in x && x.assenza}
                          </label>
                        ))}
                      </div>
                    </details>
                  ))}
                  <textarea
                    className="rounded border p-2"
                    aria-label="Istruzioni da pubblicare"
                    placeholder="Istruzioni da pubblicare sulla scheda (facoltative)"
                    maxLength={1000}
                    value={r.nota}
                    onChange={(e) => patch({ nota: e.target.value })}
                  />
                </fieldset>
              );
            })}
            <p>{esito.esiti.join(" · ")}</p>
            <p role="alert">{[...esito.errori, ...esito.avvisi].join(" · ")}</p>
            <Button
              disabled={analisi || !p.pronta || esito.giornata === p.giornata}
              onClick={() => conferma(esito.giornata, false)}
            >
              Conferma nella bozza
            </Button>
          </>
        ))}
    </div>
  );
}
