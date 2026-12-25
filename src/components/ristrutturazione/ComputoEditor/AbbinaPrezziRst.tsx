/**
 * "Prezzario" in alto al computo Rst: fonte prezzi (prezzario regionale o
 * listino dell'azienda) + bottone "Abbina prezzi" — stessa UI/logica del
 * Computo metrico (`AbbinaPrezziComputo.tsx`), riscritta per `RstComputoVoce[]`.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePrezzarioFonti } from "@/lib/prezzario/queries";
import { readLocalQuoteCatalogue } from "@/lib/preventivi/quoteLocalCatalogue";
import type { QuoteChatReference } from "../../../../supabase/functions/_shared/quoteConversation";
import { applicaAbbinamentiPrezziRst, guidaAbbinamentoRst, problemiAbbinamentoRst, propostaAbbinamentoRst } from "@/lib/ristrutturazione/abbinaPrezziRst";
import { leggiPrezziAziendaRst } from "@/lib/ristrutturazione/leggiPrezziAziendaRst";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import PropostaPrezzoCard from "@/components/computo/PropostaPrezzoCard";
import type { RstComputoVoce } from "@/types/ristrutturazione";
import type { ReactNode } from "react";

function SceltaPrezzi({ label, value, onChange, placeholder, items, width }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; items: { value: string; label: string }[]; width: string }) {
  return (
    <div className="shrink-0 space-y-1">
      <span className="block text-[11px] leading-4 text-slate-500">{label === "Fonte prezzi" ? label : label.replace(" prezzi", "")}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className={`${width} h-9 gap-2 rounded-lg border-slate-200 bg-white px-3 text-xs shadow-sm transition-colors hover:border-slate-300 focus:ring-2 focus:ring-blue-100 focus:ring-offset-0 [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:text-slate-400 [&>svg]:opacity-100`}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent className="rounded-xl border-slate-200 p-1 shadow-lg" sideOffset={5}>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} className="rounded-lg py-2 pl-8 pr-3 text-xs focus:bg-blue-50 focus:text-blue-950">
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type Result = { id: string; refs: QuoteChatReference[]; error?: string };
type Scelta = { mode: string; region: string; source: string };

export default function AbbinaPrezziRst(props: { companyId: string; voci: RstComputoVoce[]; onChange: (v: RstComputoVoce[]) => void; azioni?: ReactNode }) {
  return <AbbinamentoPrezzi key={props.companyId} {...props} />;
}

function AbbinamentoPrezzi({ companyId, voci, onChange, azioni }: { companyId: string; voci: RstComputoVoce[]; onChange: (v: RstComputoVoce[]) => void; azioni?: ReactNode }) {
  const fonti = usePrezzarioFonti(!!companyId);
  const [scelta, setScelta] = useState<Scelta>({ mode: "regional", region: "", source: "" });
  const { mode, region, source } = scelta;
  const [sceltaAperta, setSceltaAperta] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<RstComputoVoce[]>([]);
  const current = useRef(voci);
  useLayoutEffect(() => { current.current = voci; }, [voci]);
  const sources = fonti.data ?? [];
  const regions = [...new Set(sources.map((f) => f.regione))];

  useEffect(() => () => {
    request.current?.abort();
    generation.current++;
  }, []);

  const cambiaScelta = (prossima: Scelta) => {
    request.current?.abort();
    generation.current++;
    setScelta(prossima);
    setResults([]); setSelected({}); setError(""); setBusy(false); setReviewOpen(false);
  };

  const run = async () => {
    const ctrl = new AbortController();
    request.current?.abort();
    request.current = ctrl;
    const turn = ++generation.current;
    const captured = structuredClone(voci);
    setSnapshot(captured); setBusy(true); setError(""); setResults([]); setSelected({}); setDone(0);
    const out: Result[] = [];
    try {
      for (const row of captured) {
        ctrl.signal.throwIfAborted();
        try {
          let refs: QuoteChatReference[];
          if (mode === "regional") {
            const target = propostaAbbinamentoRst(row);
            refs = (await readLocalQuoteCatalogue(source, [], [target], ctrl.signal)).references;
          } else {
            refs = await leggiPrezziAziendaRst(companyId, row, ctrl.signal);
          }
          refs = refs.filter((r) => !problemiAbbinamentoRst(row, r).includes("oggetto elettrico diverso dalla lavorazione richiesta"));
          out.push({ id: row.id, refs });
        } catch (e) {
          if (ctrl.signal.aborted) throw e;
          out.push({ id: row.id, refs: [], error: "Ricerca non riuscita: riprova." });
        }
        if (turn === generation.current) setDone(out.length);
      }
      if (turn === generation.current && !ctrl.signal.aborted) {
        setResults(out); setSelected({}); setActive(0); setReviewOpen(true);
      }
    } catch { if (turn === generation.current) setError("Ricerca interrotta. Nessun prezzo modificato."); }
    finally { if (turn === generation.current) setBusy(false); }
  };

  const stale = results.length > 0 && JSON.stringify(snapshot) !== JSON.stringify(voci);
  const picked = new Map(results.flatMap((result) => {
    const r = result.refs.find((r) => r.id === selected[result.id]);
    return r ? [[result.id, r] as const] : [];
  }));
  const reviewRows = results.flatMap((result, index) => {
    const row = snapshot.find((v) => v.id === result.id);
    return row ? [{ result, row, index, valid: result.refs.some((r) => !problemiAbbinamentoRst(row, r).length) }] : [];
  });
  const unresolved = reviewRows.filter((r) => !r.valid).length;
  const senzaPrezzo = snapshot.filter((v) => !v.prezzo_unitario || v.prezzo_unitario <= 0).length;
  const shown = reviewRows.find((r) => r.index === active) ?? reviewRows[0];
  const position = shown ? reviewRows.indexOf(shown) : -1;

  return (
    <section aria-label="Prezzario" className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
      <div className="flex flex-wrap items-end gap-2 text-xs">
        {/* Telefono: chi scrive le voci a mano non deve scorrere mezzo schermo di prezzari. */}
        <button type="button" aria-expanded={sceltaAperta} className="inline-flex h-11 w-full items-center justify-between rounded-lg px-1 text-sm font-medium text-slate-900 sm:hidden dark:text-slate-100" onClick={() => setSceltaAperta((v) => !v)}>
          Abbina prezzi <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${sceltaAperta ? "rotate-180" : ""}`} />
        </button>
        <div className={`contents ${sceltaAperta || busy ? "" : "max-sm:hidden"}`}>
        <SceltaPrezzi label="Fonte prezzi" value={mode} onChange={(mode) => cambiaScelta({ mode, region: "", source: "" })} placeholder="Scegli fonte" width="w-56" items={[{ value: "regional", label: "Prezzario regionale" }, { value: "company", label: "Il mio listino" }]} />
        {mode === "regional" && (
          <>
            <SceltaPrezzi label="Regione prezzi" value={region} onChange={(region) => cambiaScelta({ mode, region, source: "" })} placeholder="Scegli regione" width="w-44" items={regions.map((r) => ({ value: r, label: r }))} />
            <SceltaPrezzi label="Edizione prezzi" value={source} onChange={(source) => cambiaScelta({ mode, region, source })} placeholder="Scegli anno" width="w-40" items={sources.filter((f) => f.regione === region).map((f) => ({ value: f.id, label: `${f.anno}${f.versione ? ` · ${f.versione}` : ""}` }))} />
          </>
        )}
        <button type="button" className="h-9 whitespace-nowrap rounded bg-blue-950 px-3 text-xs text-white disabled:opacity-50" disabled={!companyId || busy || !voci.length || voci.length > 100 || (mode === "regional" && !source)} onClick={() => void run()}>
          {busy ? `Ricerca ${done}/${voci.length}` : "Abbina prezzi"}
        </button>
        {busy && <button type="button" className="h-9 text-xs" onClick={() => request.current?.abort()}>Interrompi</button>}
        </div>
        {azioni && <div role="group" aria-label="Azioni del computo" className="ml-auto flex flex-wrap items-center gap-1.5 max-xl:ml-0 max-xl:basis-full [&>button]:h-9 [&>button]:px-2 [&>button]:text-xs">{azioni}</div>}
      </div>
      {fonti.isError && mode === "regional" && <p role="alert" className="text-xs text-red-700">Prezzari non disponibili. <button type="button" className="underline" onClick={() => void fonti.refetch()}>Riprova</button></p>}
      {voci.length > 100 && <p className="text-xs text-slate-500">Abbinamento disponibile fino a 100 voci per documento.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {!!results.length && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-500">{results.filter((r) => r.refs.length).length} voci con proposte · {results.filter((r) => r.error).length} ricerche da riprovare</span>
          <button type="button" className="font-medium text-blue-900 underline underline-offset-2" onClick={() => setReviewOpen(true)}>Rivedi abbinamenti</button>
          {stale && <span role="alert" className="text-orange-800">Computo modificato: ripeti la ricerca.</span>}
        </div>
      )}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="flex h-[calc(100dvh-40px)] max-w-[min(1280px,calc(100vw-40px))] flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="border-b px-5 py-3 pr-12">
            <DialogTitle>Rivedi i prezzi</DialogTitle>
            <DialogDescription>{mode === "regional" ? sources.find((f) => f.id === source)?.nome : "Il mio listino"} · {reviewRows.length - unresolved} con proposte da verificare · {unresolved} da chiarire{!!senzaPrezzo && ` · ${senzaPrezzo} senza prezzo`}</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 max-sm:flex-col">
            <aside className="flex w-64 shrink-0 flex-col border-r bg-slate-50 max-sm:max-h-40 max-sm:w-full max-sm:border-b">
              <nav aria-label="Lavorazioni da abbinare" className="min-h-0 flex-1 overflow-y-auto p-2">
                {reviewRows.map(({ result: r, row, index: i, valid }) => (
                  <button type="button" key={r.id} aria-current={shown?.index === i ? "true" : undefined} onClick={() => setActive(i)} className={`mb-1 block w-full rounded-lg p-2.5 text-left text-xs ${shown?.index === i ? "bg-blue-950 text-white" : "hover:bg-slate-200"}`}>
                    <span className="mr-1 opacity-60">{i + 1}.</span>{propostaAbbinamentoRst(row).title}
                    <span className={`block pt-1 ${shown?.index === i ? "text-blue-100" : "text-slate-500"}`}>{selected[r.id] ? "Prezzo scelto" : r.error ? "Ricerca da riprovare" : valid ? "Da verificare" : r.refs.length ? "Specifiche da chiarire" : "Nessuna corrispondenza"}</span>
                  </button>
                ))}
              </nav>
            </aside>
            <div className="min-w-0 flex-1 overflow-y-auto p-5">
              {(() => {
                if (!shown) return <p role="status" className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Nessuna lavorazione da abbinare.</p>;
                const { result, row, valid } = shown;
                const guide = guidaAbbinamentoRst(row, result.refs);
                return (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="mb-1 text-xs text-slate-500">{row.capitolo_nome || "Lavorazione"} · Voce {shown.index + 1} di {results.length}</p>
                        <h3 className="text-base font-semibold leading-snug">{propostaAbbinamentoRst(row).title}</h3>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" aria-label="Lavorazione precedente" disabled={position <= 0} onClick={() => setActive(reviewRows[position - 1].index)} className="rounded-lg border p-1.5 disabled:opacity-30"><ChevronLeft className="size-4" /></button>
                        <button type="button" aria-label="Lavorazione successiva" disabled={position >= reviewRows.length - 1} onClick={() => setActive(reviewRows[position + 1].index)} className="rounded-lg border p-1.5 disabled:opacity-30"><ChevronRight className="size-4" /></button>
                      </div>
                    </div>
                    <div className="mt-2 mb-4 flex flex-wrap gap-4 text-xs text-slate-500">
                      <span>{row.quantita ?? "Quantità da definire"} {row.unita_misura || "Unità da definire"}</span>
                      <span>Prezzo attuale <strong className="text-slate-900">{row.prezzo_unitario ?? "—"} €/{row.unita_misura || "unità da definire"}</strong></span>
                    </div>
                    {!valid && (
                      <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div className="text-sm font-semibold text-slate-900">{result.error ?? guide.titolo}</div>
                        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{result.error ?? guide.testo}</p>
                        <p className="mt-2 text-xs text-slate-500">Prezzo originale e quantità restano invariati.</p>
                      </div>
                    )}
                    <div role="group" aria-label="Prezzi proposti" className="space-y-2">
                      {result.refs.map((r) => (
                        <PropostaPrezzoCard key={r.id} reference={r} issues={problemiAbbinamentoRst(row, r)} chosen={selected[row.id] === r.id} stale={stale} onSelect={() => setSelected((old) => ({ ...old, [row.id]: selected[row.id] === r.id ? "" : r.id }))} />
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
          <footer className="flex items-center justify-between gap-3 border-t bg-white px-5 py-3">
            <button type="button" className="text-sm text-slate-600" onClick={() => setReviewOpen(false)}>Torna al computo</button>
            <span className="ml-auto hidden text-xs text-slate-500 sm:block">{picked.size ? "Solo i prezzi scelti saranno aggiornati" : "Scegli una proposta per aggiornare il prezzo"}</span>
            <button
              type="button"
              className="rounded-lg bg-blue-950 px-4 py-2 text-sm text-white disabled:opacity-40"
              disabled={stale || !picked.size}
              onClick={() => {
                try {
                  onChange(applicaAbbinamentiPrezziRst(current.current, snapshot, picked, mode === "company"));
                  setResults([]); setSelected({}); setReviewOpen(false);
                } catch (e) { setError((e as Error).message); }
              }}
            >
              {picked.size ? `Applica ${picked.size} ${picked.size === 1 ? "prezzo scelto" : "prezzi scelti"}` : "Applica prezzi"}
            </button>
          </footer>
        </DialogContent>
      </Dialog>
    </section>
  );
}
