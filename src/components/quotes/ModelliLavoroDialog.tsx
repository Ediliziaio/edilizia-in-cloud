import {
  fasiDelModello,
  giorniTotali,
} from "../../../shared/silvio-commessa/modelliLavoro";
import { calcolaSconto, type ScontoComputo } from "@/lib/computo/scontoComputo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useRiferimentiCostiPreventivo } from "@/hooks/useRiferimentiCostiPreventivo";
import {
  confrontaStorico,
  metadatiStorico,
  stimaLavorazione,
  unitaVerificata,
} from "@/lib/preventivi/stimaCostiStorici";
import { soldi, centesimiCosto } from "@/lib/preventivi/analisiCosti";
import {
  base,
  calcola,
  daPreventivo,
  modelli,
  modi,
  prepara,
  regole,
  type Riga,
  type Politica,
  type Misure,
} from "@/lib/preventivi/modelliLavoro";
import type { QuoteItemPro } from "@/types/quoteItem";

const valuta = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const euro = (n: number) => (Number.isFinite(n) ? valuta.format(n) : "—");
const stile =
  "block w-full min-w-0 rounded-md border bg-background p-2 text-sm";
function Numero({
  nome,
  n,
  cambia,
  placeholder,
}: {
  nome: string;
  n?: number;
  cambia: (n: number) => void;
  placeholder?: string;
}) {
  return (
    <label className="text-xs">
      {nome}
      <input
        className={stile}
        type="number"
        step="any"
        min={0}
        placeholder={placeholder}
        value={Number.isFinite(n) ? n : ""}
        onChange={(e) => cambia(e.target.valueAsNumber)}
      />
    </label>
  );
}
type Props = {
  company: string;
  preventivo?: string;
  items: QuoteItemPro[];
  iva: number;
  politica: Politica;
  chiudi: () => void;
  documento?: { lordo: number; sicurezza: number; sconto?: ScontoComputo };
  aggiungi: (r: QuoteItemPro[]) => void | false;
};
function useListinoModello(company: string, righe: Riga[]) {
  const nomi = [...new Set(righe.map((r) => r.nome))];
  const settore = righe[0]?.settore;
  return useQuery({
    queryKey: ["listino-modello", company, settore, nomi],
    enabled:
      !!settore &&
      nomi.length > 0 &&
      nomi.length <= 20 &&
      righe.every((r) => r.settore === settore) &&
      nomi.join("").length < 1600,
    retry: false,
    staleTime: 60000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from(`${settore}_listino_voci` as const)
        .select(
          "id,company_id,descrizione,unita_misura,costo_materiali,costo_manodopera,prezzo_unitario",
        )
        .eq("company_id", company)
        .in("descrizione", nomi)
        .limit(201)
        .abortSignal(signal);
      if (error || data.length > 200)
        throw new Error("Listino non disponibile o troppi risultati");
      return data.filter((v) => v.company_id === company);
    },
  });
}
type Prezzo = NonNullable<ReturnType<typeof useListinoModello>["data"]>[number];
function corrispondenze(r: Riga, dati: Prezzo[] | undefined) {
  const um = unitaVerificata(r.um);
  return dati?.filter(
    (v) =>
      um && v.descrizione === r.nome && unitaVerificata(v.unita_misura) === um,
  );
}
function daListino(v: Prezzo): Partial<Riga> {
  return {
    venditaAziendale: v.prezzo_unitario,
    costo: undefined,
    materiali: v.costo_materiali,
    lavoro: v.costo_manodopera,
    vendita: v.prezzo_unitario > 0 ? v.prezzo_unitario : undefined,
    fonte: "Listino aziendale",
    origine: v.id,
  };
}
function Confronto({
  listino,
  company,
  preventivo,
  r,
  q,
  patch,
}: {
  listino: { data?: Prezzo[]; isLoading: boolean; isError: boolean };
  company: string;
  preventivo?: string;
  r: Riga;
  q: number;
  patch: (p: Partial<Riga>) => void;
}) {
  const voce: import("@/lib/preventivi/analisiCosti").VoceAnalisi = {
    id: r.nome,
    descrizione: r.nome,
    quantita: q,
    unita: r.um,
    prezzo: null,
    vendita: null,
    costoUnitario: null,
    fase: "",
    inclusa: true,
  };
  const storico = useRiferimentiCostiPreventivo(company, voce, preventivo);
  const campione = confrontaStorico(voce, storico.data ?? [], {
    esecuzione: r.modo === "cliente" || r.modo === "posa" ? "interna" : r.modo,
    al: new Date().toISOString(),
  });
  const stima = stimaLavorazione(campione, q, r.um);
  const costo = stima && q > 0 ? soldi(Math.round(stima.costo / q)) : 0;
  const v = listino.data?.length === 1 ? listino.data[0] : null;
  return (
    <div className="space-y-2 border-l-2 pl-3 text-xs">
      {r.modo === "interna" && (
        <div>
          {listino.isLoading ? (
            "Ricerca nel listino…"
          ) : listino.isError ? (
            "Listino non disponibile"
          ) : v ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-auto whitespace-normal"
              onClick={() => patch(daListino(v))}
            >
              Usa listino · materiali {euro(v.costo_materiali)} · lavoro{" "}
              {euro(v.costo_manodopera)} · vendita{" "}
              {v.prezzo_unitario > 0 ? euro(v.prezzo_unitario) : "da obiettivo"}
            </Button>
          ) : listino.data?.length ? (
            "Più voci compatibili, verifica il listino"
          ) : (
            "Nessuna corrispondenza esatta nel listino di settore"
          )}
        </div>
      )}
      {storico.isLoading ? (
        "Confronto con i lavori chiusi…"
      ) : storico.isError ? (
        "Consuntivi non disponibili"
      ) : costo > 0 && stima ? (
        <>
          <p>
            {metadatiStorico(campione).riepilogo} ·{" "}
            {stima.ore?.toFixed(1) ?? "—"} ore stimate · trasporto escluso
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              patch({
                costo,
                vendita: undefined,
                fonte: "Storico aziendale",
                origine: campione.map((c) => c.commessaId).join(","),
              })
            }
          >
            Usa costo storico {euro(costo)}/{r.um}
          </Button>
        </>
      ) : (
        "Nessun consuntivo confrontabile"
      )}
    </div>
  );
}
const etichette = {
  lunghezza: "Lunghezza m",
  larghezza: "Larghezza m",
  altezza: "Altezza m",
  rivestimento: "Altezza rivestita m",
  aperture: "Aperture totali m²",
  vaniRivestiti: "Di cui rivestite da detrarre m²",
  sfrido: "Sfrido materiali %",
};
export default function ModelliLavoroDialog({
  company,
  preventivo,
  items,
  iva,
  politica,
  documento,
  chiudi,
  aggiungi,
}: Props) {
  const copia = daPreventivo(items);
  const elenco = copia.righe.length ? [copia, ...modelli] : modelli;
  const [mod, setMod] = useState(modelli[1]);
  const [m, setM] = useState<Misure>(mod.misure ?? base);
  const [p, setP] = useState(politica);
  const [annui, setAnnui] = useState([0, 0]);
  const [ok, setOk] = useState(false);
  const [aperta, apri] = useState(-1);
  const gruppo = useListinoModello(company, mod.righe);
  const proposte = mod.righe.map((r) => {
    const v = corrispondenze(r, gruppo.data);
    return r.inclusa &&
      r.modo === "interna" &&
      (!r.fonte || r.fonte === "Copia da preventivo") &&
      r.vendita === undefined &&
      v?.length === 1 &&
      v[0].costo_materiali + v[0].costo_manodopera > 0
      ? v[0]
      : undefined;
  });
  const quanti = proposte.filter(Boolean).length;
  const risultati = mod.righe.map((r) => calcola(r, m, p));
  const scelte = risultati.filter((_, i) => mod.righe[i].inclusa);
  const costo = soldi(
    centesimiCosto(scelte.reduce((s, a) => s + a.q * a.costo, 0)),
  );
  const pieno =
    costo +
    soldi(centesimiCosto((costo * p.struttura) / 100)) +
    soldi(centesimiCosto((costo * p.riserva) / 100));
  const vendita = soldi(
    scelte.reduce((s, a) => s + centesimiCosto(a.importo), 0),
  );
  const imponibile = (documento?.lordo ?? 0) + vendita;
  const globale = calcolaSconto(
    imponibile,
    documento?.sconto,
    documento?.sicurezza,
  );
  const baseSconto = imponibile - (documento?.sicurezza ?? 0);
  const quota =
    baseSconto > 0
      ? soldi(centesimiCosto((globale.importo * vendita) / baseSconto))
      : 0;
  const netto = vendita - quota,
    margine = netto - pieno;
  const sottoMinimo = netto <= 0 || margine + 1e-8 < (netto * p.minimo) / 100;
  const valido =
    !globale.errore &&
    !sottoMinimo &&
    scelte.length > 0 &&
    scelte.every((a) => a.valido && a.netto >= a.minimo);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) chiudi();
      }}
    >
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-5xl flex-col gap-3 p-4">
        <DialogHeader>
          <DialogTitle>Modelli di lavoro</DialogTitle>
          <DialogDescription>
            Prepara nuove righe. Le quantità e i costi iniziali sono indicativi.
            Controlla inclusioni, impianti, trasporti e condizioni del
            contratto.
          </DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 space-y-3 overflow-y-auto pr-2"
          onChangeCapture={() => setOk(false)}
        >
          <select
            aria-label="Modello"
            className={stile}
            value={mod.nome}
            onChange={(e) => {
              const t = elenco.find((x) => x.nome === e.target.value)!;
              setMod(t);
              setM(t.misure ?? base);
              apri(-1);
            }}
          >
            {elenco.map((t) => (
              <option key={t.nome}>{t.nome}</option>
            ))}
          </select>
          {quanti > 0 && (
            <div className="rounded-md border p-3 text-sm">
              <p>
                {quanti} corrispondenze esatte nel listino aziendale. Verifica
                le variazioni prima di aggiungere le righe.
              </p>
              {proposte.map(
                (v, i) =>
                  v && (
                    <p key={i}>
                      {v.descrizione} · costo {euro(risultati[i].costo)} →{" "}
                      {euro(
                        calcola({ ...mod.righe[i], ...daListino(v) }, m, p)
                          .costo,
                      )}{" "}
                      · vendita {euro(risultati[i].listino)} →{" "}
                      {euro(
                        calcola({ ...mod.righe[i], ...daListino(v) }, m, p)
                          .listino,
                      )}
                    </p>
                  ),
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setOk(false);
                  setMod({
                    ...mod,
                    righe: mod.righe.map((r, i) => {
                      const v = proposte[i];
                      return v ? { ...r, ...daListino(v) } : r;
                    }),
                  });
                }}
              >
                Usa prezzi aziendali nell’anteprima
              </Button>
            </div>
          )}
          {mod.nome === copia.nome && (
            <p className="text-sm">
              Copia semplice di nome, unità, quantità e prezzi lordi. Sconti,
              configurazioni, allegati e vincoli contrattuali restano sulla riga
              originale.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(m) as (keyof Misure)[]).map((k) => (
              <Numero
                key={k}
                nome={etichette[k]}
                n={m[k]}
                cambia={(n) => setM({ ...m, [k]: n })}
              />
            ))}
          </div>
          {mod.nome.startsWith("Bagno ") &&
            m.larghezza * m.lunghezza > 0 &&
            m.larghezza * m.lunghezza < 10000 && (
              <p className="text-sm">
                Durata indicativa del bagno completo secondo il piano standard ·{" "}
                {giorniTotali(
                  fasiDelModello("bagno", m.larghezza * m.lunghezza),
                )}{" "}
                giorni lavorativi
              </p>
            )}
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              Struttura {p.struttura}% · imprevisti {p.riserva}% · margine{" "}
              {p.obiettivo}% · sconto {p.sconto}%
            </summary>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(Object.keys(p) as (keyof Politica)[]).map((k) => (
                <Numero
                  key={k}
                  nome={k + " %"}
                  n={p[k]}
                  cambia={(n) => setP({ ...p, [k]: n })}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              {["Spese annue €", "Costi diretti annui €"].map((x, i) => (
                <Numero
                  key={x}
                  nome={x}
                  n={annui[i]}
                  cambia={(n) =>
                    setAnnui(annui.map((a, j) => (j === i ? n : a)))
                  }
                />
              ))}
              <Button
                type="button"
                disabled={!(annui[1] > 0 && annui[0] >= 0)}
                onClick={() => {
                  setP({
                    ...p,
                    struttura: Number(((100 * annui[0]) / annui[1]).toFixed(2)),
                  });
                  setOk(false);
                }}
              >
                Calcola incidenza
              </Button>
            </div>
            <p className="text-xs">
              La simulazione incide sul prezzo proposto. Il costo salvato è
              diretto. La struttura del preventivo segue le impostazioni
              aziendali. Lo sconto del documento è ripartito sulle voci soggette
              a ribasso.
            </p>
          </details>
          {mod.righe.map((r, i) => {
            const a = risultati[i];
            function patch(delta: Partial<Riga>) {
              setOk(false);
              setMod({
                ...mod,
                righe: mod.righe.map((v, j) =>
                  i === j ? { ...v, ...delta } : v,
                ),
              });
            }
            const manuale: Partial<Riga> = {
              fonte: "Manuale",
              origine: undefined,
            };
            return (
              <div
                key={mod.nome + i}
                className="space-y-2 rounded-lg border p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={r.inclusa}
                      onChange={(e) => patch({ inclusa: e.target.checked })}
                    />
                    {r.nome}
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-expanded={aperta === i}
                    onClick={() => apri(aperta === i ? -1 : i)}
                  >
                    {aperta === i ? "Chiudi" : "Misure e costi"}
                  </Button>
                </div>
                <p>
                  {r.fonte ?? "Indicativo"} · {regole[r.regola]} ·{" "}
                  {Number.isFinite(a.q) ? a.q : "—"} {r.um}{" "}
                  {a.consumo !== a.q &&
                    a.valido &&
                    " · materiale " + a.consumo + " " + r.um}{" "}
                  · costo {euro(a.costo)} · vendita netta {euro(a.netto)} /{" "}
                  {r.um}
                </p>
                {r.inclusa && (!a.valido || a.netto < a.minimo) && (
                  <p role="alert" className="text-destructive">
                    {a.valido
                      ? "Sotto il minimo di " + euro(a.minimo) + " per unità"
                      : "Verifica misure, costi e percentuali"}
                  </p>
                )}
                {aperta === i && (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <label>
                        Misura
                        <select
                          className={stile}
                          value={r.regola}
                          onChange={(e) =>
                            patch({ regola: e.target.value as Riga["regola"] })
                          }
                        >
                          {Object.entries(regole)
                            .filter(
                              ([k]) =>
                                k === "manuale" ||
                                (r.um === "mq" || r.um === "m²"
                                  ? [
                                      "piano",
                                      "pareti",
                                      "rivestimento",
                                      "superfici",
                                    ].includes(k)
                                  : r.um === "ml"
                                    ? k === "perimetro"
                                    : r.um === "mc" && k === "volume"),
                            )
                            .map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                        </select>
                      </label>
                      <Numero
                        nome={"Quantità " + r.um}
                        n={a.q}
                        cambia={(q) => patch({ regola: "manuale", q })}
                      />
                      <label>
                        Esecuzione
                        <select
                          className={stile}
                          value={r.modo}
                          onChange={(e) =>
                            patch({
                              modo: e.target.value as Riga["modo"],
                              costo: undefined,
                              vendita: undefined,
                              extra: 0,
                              ...manuale,
                            })
                          }
                        >
                          {Object.entries(modi).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      {r.modo !== "subappalto" && r.costo === undefined && (
                        <>
                          {["interna", "fornitura"].includes(r.modo) && (
                            <>
                              <Numero
                                nome="Materiali €/unità"
                                n={r.materiali}
                                cambia={(materiali) =>
                                  patch({ materiali, ...manuale })
                                }
                              />
                              <label>
                                <input
                                  type="checkbox"
                                  checked={r.sfrido}
                                  onChange={(e) =>
                                    patch({ sfrido: e.target.checked })
                                  }
                                />{" "}
                                Applica sfrido
                              </label>
                            </>
                          )}
                          {r.modo !== "fornitura" && (
                            <Numero
                              nome="Manodopera €/unità"
                              n={r.lavoro}
                              cambia={(lavoro) => patch({ lavoro, ...manuale })}
                            />
                          )}
                        </>
                      )}
                      <Numero
                        nome={
                          r.modo === "subappalto"
                            ? "Subappalto €/unità"
                            : "Sostituisci costo base €"
                        }
                        n={r.costo}
                        placeholder="Da componenti"
                        cambia={(n) =>
                          patch({
                            costo: Number.isFinite(n) ? n : undefined,
                            ...manuale,
                          })
                        }
                      />
                      <Numero
                        nome="Noli e accessori €/unità"
                        n={r.extra}
                        cambia={(extra) => patch({ extra })}
                      />
                      <Numero
                        nome="Vendita lorda €/unità"
                        n={r.vendita}
                        placeholder={euro(a.target)}
                        cambia={(n) =>
                          patch({ vendita: Number.isFinite(n) ? n : undefined })
                        }
                      />
                    </div>
                    <p>
                      Prezzo obiettivo {euro(a.target)} · minimo{" "}
                      {euro(a.minimo)} · sconto massimo {a.scontoMassimo}%
                    </p>
                    {r.modo !== "cliente" && r.modo !== "posa" && (
                      <Confronto
                        listino={{
                          data: corrispondenze(r, gruppo.data),
                          isLoading: gruppo.isLoading,
                          isError: gruppo.isError || !gruppo.isEnabled,
                        }}
                        company={company}
                        preventivo={preventivo}
                        r={r}
                        q={a.q}
                        patch={patch}
                      />
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
        <footer className="space-y-2 border-t pt-2 text-sm">
          {globale.errore && <p role="alert">{globale.errore}</p>}
          {quota > 0 && <p>Quota sconto del computo {euro(quota)}</p>}
          {sottoMinimo && scelte.length > 0 && (
            <p className="text-destructive" role="alert">
              Margine sotto il minimo del {p.minimo}%. Verifica prezzi e sconti.
            </p>
          )}
          <p aria-live="polite">
            {scelte.length} voci · diretti {euro(costo)} · con struttura e
            riserva {euro(pieno)} · vendita {euro(netto)} · margine{" "}
            {euro(margine)}{" "}
            {netto > 0 && "(" + ((margine / netto) * 100).toFixed(2) + "%)"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label>
              <input
                type="checkbox"
                disabled={!valido}
                checked={ok}
                onChange={(e) => setOk(e.target.checked)}
              />{" "}
              Ho verificato quantità, costi e prezzi
            </label>
            <Button
              type="button"
              disabled={!valido || !ok}
              onClick={() => {
                if (aggiungi(prepara(mod, m, p, iva)) !== false) chiudi();
              }}
            >
              {documento ? "Aggiungi al computo" : "Aggiungi al preventivo"}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
