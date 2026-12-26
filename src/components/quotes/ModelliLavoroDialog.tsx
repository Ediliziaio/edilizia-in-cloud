import { CatalogoAnalisi } from "./CatalogoAnalisi";
import {
  componentiModello,
  rigaAnalisi,
} from "@/lib/preventivi/catalogoAnalisi";
import type { CompanyStructureSnapshot } from "@/lib/controlloGestione/strutturaCommessa";
import ConsuntiviModello from "./ConsuntiviModello";
import {
  fasiDelModello,
  giorniTotali,
} from "../../../shared/silvio-commessa/modelliLavoro";
import { calcolaSconto, type ScontoComputo } from "@/lib/computo/scontoComputo";
import CatalogoModelli from "./CatalogoModelli";
import ArchivioModelli from "./ArchivioModelli";
import { toast } from "sonner";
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
import {
  soldi,
  centesimiCosto,
  numeroCosto,
} from "@/lib/preventivi/analisiCosti";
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
  useGrouping: "always",
  style: "currency",
  currency: "EUR",
});
const euro = (n: number) => (Number.isFinite(n) ? valuta.format(n || 0) : "—");
const percentuale = (n: number) =>
  n.toLocaleString("it-IT", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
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
  struttura?: CompanyStructureSnapshot;
  erroreStruttura?: boolean;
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
  const gruppi = new Map<Riga["settore"], Set<string>>();
  for (const r of righe) {
    const nomi = gruppi.get(r.settore) ?? new Set<string>();
    nomi.add(r.nome);
    gruppi.set(r.settore, nomi);
  }
  return useQuery({
    queryKey: [
      "listino-modello",
      company,
      Array.from(gruppi, ([s, n]) => [s, [...n]]),
    ],
    enabled: righe.length > 0 && righe.length <= 200,
    retry: false,
    staleTime: 60000,
    queryFn: async ({ signal }) => {
      const risultati = [];
      for (const [settore, nomi] of gruppi) {
        const lista = [...nomi];
        for (let i = 0; i < lista.length; i += 20) {
          const { data, error } = await supabase
            .from(`${settore}_listino_voci` as const)
            .select(
              "id,company_id,descrizione,unita_misura,costo_materiali,costo_manodopera,prezzo_unitario",
            )
            .eq("company_id", company)
            .in("descrizione", lista.slice(i, i + 20))
            .limit(201)
            .abortSignal(signal);
          if (error || data.length > 200)
            throw new Error("Listino non disponibile o troppi risultati");
          risultati.push(
            ...data
              .filter((v) => v.company_id === company)
              .map((v) => ({ ...v, settore })),
          );
        }
      }
      return risultati;
    },
  });
}
type Prezzo = NonNullable<ReturnType<typeof useListinoModello>["data"]>[number];
function corrispondenze(r: Riga, dati: Prezzo[] | undefined) {
  const um = unitaVerificata(r.um);
  return dati?.filter(
    (v) =>
      um &&
      r.settore === v.settore &&
      v.descrizione === r.nome &&
      unitaVerificata(v.unita_misura) === um,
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
  struttura,
  erroreStruttura,
  chiudi,
  aggiungi,
}: Props) {
  const copia = daPreventivo(items);
  const elenco = copia.righe.length ? [copia, ...modelli] : modelli;
  const [mod, setMod] = useState(modelli[1]);
  const [m, setM] = useState<Misure>(mod.misure ?? base);
  const [p, setP] = useState(politica);
  const [filtro, filtra] = useState("");
  const visibili = elenco.filter((t) =>
    t.nome.toLowerCase().includes(filtro.trim().toLowerCase()),
  );
  const [mesi, durata] = useState(1);
  const perDurata =
    struttura?.monthlyPerActiveOrder && mesi > 0 && Number.isFinite(mesi)
      ? soldi(centesimiCosto(struttura.monthlyPerActiveOrder * mesi))
      : null;
  const [annui, setAnnui] = useState([0, 0]);
  const [ok, setOk] = useState(false);
  const [aperta, apri] = useState(-1);
  const [pannello, mostra] = useState("");
  function carica(t: typeof mod) {
    filtra("");
    setMod(t);
    setM(t.misure ?? base);
    apri(-1);
    setOk(false);
    mostra("");
  }
  function aggiungiVoce(r: Riga) {
    if (mod.righe.length >= 200) {
      toast.error("Massimo 200 righe per modello.");
      return;
    }
    const esiste = mod.righe.findIndex(
      (v) => v.nome === r.nome && v.um === r.um && v.settore === r.settore,
    );
    if (esiste >= 0) {
      apri(esiste);
      mostra("");
      toast.info("Voce già presente. Verifica la quantità.");
      return;
    }
    setMod({ ...mod, righe: [...mod.righe, r] });
    setOk(false);
    apri(mod.righe.length);
    mostra("");
  }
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
  const incomplete = scelte.filter((a) => !a.valido).length;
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
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-6xl flex-col gap-2 p-3 sm:gap-3 sm:p-5">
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
          <div className="grid gap-2 p-0.5 sm:grid-cols-[1fr_2fr]">
            <input
              type="search"
              aria-label="Cerca modello"
              placeholder="Cerca un modello…"
              value={filtro}
              className={stile}
              onChange={(e) => filtra(e.target.value)}
            />
            <select
              aria-label="Modello"
              className={stile}
              value={mod.nome}
              onChange={(e) => {
                const t = elenco.find((x) => x.nome === e.target.value)!;
                carica(t);
              }}
            >
              {!visibili.some((t) => t.nome === mod.nome) && (
                <option>{mod.nome}</option>
              )}
              {visibili.map((t) => (
                <option key={t.nome}>{t.nome}</option>
              ))}
            </select>
            {filtro && (
              <p role="status" className="text-xs sm:col-span-2">
                {visibili.length} risultati · seleziona un modello per cambiare
                quello in uso.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={pannello === "analisi"}
              onClick={() => mostra(pannello === "analisi" ? "" : "analisi")}
            >
              2.000 analisi di costo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => carica({ nome: "Modello vuoto", righe: [] })}
            >
              Parti da zero
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={pannello === "catalogo"}
              onClick={() => mostra(pannello === "catalogo" ? "" : "catalogo")}
            >
              Aggiungi dal catalogo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                aggiungiVoce({
                  nome: "Nuova lavorazione",
                  settore: "rst",
                  um: "mq",
                  regola: "manuale",
                  q: 1,
                  inclusa: true,
                  modo: "interna",
                  sfrido: false,
                  materiali: 0,
                  lavoro: 0,
                  extra: 0,
                })
              }
            >
              Voce libera
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={pannello === "azienda"}
              onClick={() => mostra(pannello === "azienda" ? "" : "azienda")}
            >
              Modelli aziendali
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={pannello === "storico"}
              onClick={() => mostra(pannello === "storico" ? "" : "storico")}
            >
              Confronta consuntivi
            </Button>
          </div>
          {pannello === "storico" && (
            <ConsuntiviModello
              company={company}
              preventivo={preventivo}
              righe={mod.righe}
              misure={m}
              applica={(righe) => {
                setMod({ ...mod, righe });
                setOk(false);
                mostra("");
              }}
            />
          )}
          {pannello === "analisi" && (
            <CatalogoAnalisi
              onUsa={(a, risorse) => aggiungiVoce(rigaAnalisi(a, risorse))}
            />
          )}
          {pannello === "catalogo" && (
            <CatalogoModelli aggiungi={aggiungiVoce} />
          )}
          {pannello === "azienda" && (
            <ArchivioModelli
              key={company}
              company={company}
              modello={{ ...mod, misure: m }}
              apri={carica}
            />
          )}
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
              {struttura && struttura.monthlyStructure > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setAnnui([
                      soldi(centesimiCosto(struttura.monthlyStructure * 12)),
                      annui[1],
                    ])
                  }
                >
                  Usa 12 mesi di struttura
                </Button>
              )}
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
          {mod.righe.length > 0 && <div className="divide-y rounded-lg border bg-card">
          {mod.righe.map((r, i) => {
            const a = risultati[i];
            function patch(delta: Partial<Riga>) {
              setOk(false);
              setMod({
                ...mod,
                righe: mod.righe.map((v, j) =>
                  i === j
                    ? {
                        ...v,
                        ...delta,
                        ...(delta.fonte || ("extra" in delta && !delta.risorse)
                          ? { risorse: undefined }
                          : {}),
                      }
                    : v,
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
                className="space-y-1.5 px-3 py-2 text-sm"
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
                <p className="pl-6 text-xs tabular-nums text-muted-foreground">
                  {r.fonte ?? "Indicativo"} · {regole[r.regola]} ·{" "}
                  {Number.isFinite(a.q) ? a.q : "—"} {r.um}{" "}
                  {a.consumo !== a.q &&
                    a.valido &&
                    " · materiale " + a.consumo + " " + r.um}{" "}
                  · costo {a.costo > 0 ? euro(a.costo) : "da definire"} ·
                  vendita netta {a.netto > 0 ? euro(a.netto) : "da definire"} /{" "}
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
                    {r.risorse && (
                      <details className="rounded-lg bg-muted/40 p-3">
                        <summary className="cursor-pointer font-medium">
                          {r.origine} · {r.risorse.length} risorse per {r.um}
                        </summary>
                        <p className="my-2 text-xs">
                          Aggiorna i prezzi qui per mantenere il dettaglio. Se
                          sostituisci i totali manualmente o cambi lavorazione,
                          unità o esecuzione, il modello passa a costi
                          sintetici.
                        </p>
                        {r.risorse.map((x, j) => (
                          <div
                            className="grid items-center gap-2 border-t py-2 sm:grid-cols-[1fr_8rem]"
                            key={x.id}
                          >
                            <span>
                              {x.quantita} {x.unita} · {x.nome}
                            </span>
                            <Numero
                              nome={"Prezzo " + (j + 1) + " €/" + x.unita}
                              n={numeroCosto(x.prezzo) ?? undefined}
                              cambia={(n) => {
                                const aggiornate = r.risorse!.map((v, k) =>
                                  k === j
                                    ? {
                                        ...v,
                                        prezzo: Number.isFinite(n)
                                          ? String(n)
                                          : "",
                                        fonte: v.fonte.includes(
                                          "personalizzato",
                                        )
                                          ? v.fonte
                                          : v.fonte +
                                            " · personalizzato da " +
                                            v.prezzo +
                                            " €",
                                      }
                                    : v,
                                );
                                patch(componentiModello(aggiornate));
                              }}
                            />
                          </div>
                        ))}
                      </details>
                    )}
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="min-w-0 flex-1">
                        Lavorazione
                        <input
                          className={stile}
                          value={r.nome}
                          maxLength={3000}
                          onChange={(e) =>
                            patch({
                              nome: e.target.value,
                              ...manuale,
                              riferimento: undefined,
                            })
                          }
                        />
                      </label>
                      <label className="w-24">
                        Unità
                        <input
                          className={stile}
                          maxLength={24}
                          value={r.um}
                          onChange={(e) =>
                            patch({
                              um: e.target.value,
                              ...manuale,
                              riferimento: undefined,
                              regola: "manuale",
                              costo: undefined,
                              vendita: undefined,
                              materiali: 0,
                              lavoro: 0,
                              extra: 0,
                            })
                          }
                        />
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setOk(false);
                          apri(-1);
                          setMod({
                            ...mod,
                            righe: mod.righe.filter((_, j) => j !== i),
                          });
                        }}
                      >
                        Rimuovi voce
                      </Button>
                    </div>
                    {r.riferimento && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          patch({ vendita: r.riferimento?.price ?? undefined })
                        }
                      >
                        Usa prezzo di vendita {euro(r.riferimento.price ?? 0)} ·{" "}
                        {r.riferimento.code}
                      </Button>
                    )}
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
          </div>}
          {erroreStruttura && (
            <p role="alert">
              Dati della struttura non disponibili. Verifica le spese in
              Controllo di gestione.
            </p>
          )}
          {struttura && (
            <div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-sm">
              <strong>Quanto copre il preventivo?</strong>
              <p>
                Costi fissi {euro(struttura.fixedCostsMonthly)} + personale
                d’ufficio {euro(struttura.officeSalariesMonthly)} ={" "}
                {euro(struttura.monthlyStructure)} al mese ·{" "}
                {struttura.activeOrders} cantieri attivi
              </p>
              {struttura.monthlyPerActiveOrder !== null ? (
                <div className="flex flex-wrap items-end gap-3">
                  <Numero
                    nome="Durata prevista in mesi"
                    n={mesi}
                    cambia={durata}
                  />
                  {perDurata !== null &&
                    scelte.length > 0 &&
                    !incomplete &&
                    Number.isFinite(p.struttura) && (
                      <div aria-live="polite">
                        <p>
                          Quota per durata {euro(perDurata)} · nel modello (
                          {p.struttura}%){" "}
                          {euro(
                            soldi(centesimiCosto((costo * p.struttura) / 100)),
                          )}
                        </p>
                        <strong>
                          {perDurata >
                          soldi(centesimiCosto((costo * p.struttura) / 100))
                            ? "Da coprire"
                            : "Copertura in eccesso"}{" "}
                          {euro(
                            Math.abs(
                              perDurata -
                                soldi(
                                  centesimiCosto((costo * p.struttura) / 100),
                                ),
                            ),
                          )}
                        </strong>
                      </div>
                    )}
                </div>
              ) : (
                <p>
                  Servono costi mensili e cantieri attivi per stimare la quota.
                </p>
              )}
              <p className="text-xs">
                Confronto a parità di cantieri attivi, per un modello che copre
                l’intero cantiere. La quota per durata non viene aggiunta al
                prezzo.
              </p>
            </div>
          )}
        </div>
        <footer className="shrink-0 max-h-[34dvh] space-y-2 overflow-auto rounded-lg border bg-muted/40 p-3 text-sm tabular-nums">
          {globale.errore && <p role="alert">{globale.errore}</p>}
          {quota > 0 && <p>Quota sconto del computo {euro(quota)}</p>}
          {sottoMinimo && !incomplete && scelte.length > 0 && (
            <p className="text-destructive" role="alert">
              Margine sotto il minimo del {p.minimo}%. Verifica prezzi e sconti.
            </p>
          )}
          <div aria-live="polite">
            {incomplete > 0 ? (
              <p>
                Da completare {incomplete} su {scelte.length}. Verifica quantità
                e costi per calcolare i margini.
              </p>
            ) : scelte.length === 0 ? (
              <p>Seleziona almeno una lavorazione.</p>
            ) : (
              <>
                <p>
                  {scelte.length} {scelte.length === 1 ? "voce" : "voci"} ·
                  costi diretti {euro(costo)} · con struttura e riserva{" "}
                  {euro(pieno)} · vendita {euro(netto)}
                </p>
                <p>
                  Margine diretto {euro(netto - costo)}{" "}
                  {netto > 0 &&
                    "(" + percentuale((netto - costo) / netto) + ")"}{" "}
                  · dopo struttura e riserva {euro(margine)}{" "}
                  {netto > 0 && "(" + percentuale(margine / netto) + ")"}
                </p>
              </>
            )}
          </div>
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
