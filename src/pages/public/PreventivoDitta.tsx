/**
 * Pagina pubblica /preventivo-ditta/:token (blocco 2 del subappalto, 26/12/2026): la ditta apre il link ricevuto,
 * scrive i prezzi e invia. Niente account. Pensata per il telefono.
 */
import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModuloPrezziDitta } from "@/components/subappaltatori/ModuloPrezziDitta";
import { formatCurrency } from "@/lib/formatters";
import { caricaAllegatoDitta, chiamaPreventivoDitta, type AllegatoDitta, type PaginaDitta, type RispostaDitta, type StatoLink } from "@/lib/subappaltatori/rispostaDitta";

const dataIt = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const CHIUSA: Partial<Record<StatoLink, [string, string]>> = {
  annullata: ["Richiesta annullata", "L’impresa ha annullato questa richiesta: non serve rispondere."],
  scaduta: ["Termine scaduto", "Il termine per rispondere è passato. Se volete ancora partecipare, contattate l’impresa."],
  chiusa: ["Richiesta chiusa", "L’impresa ha già registrato la vostra offerta."],
};

export default function PreventivoDitta() {
  const { token = "" } = useParams<{ token: string }>();
  const client = useQueryClient();
  const chiave = ["preventivo-ditta", token];
  const [allegato, setAllegato] = useState<AllegatoDitta>();
  const [carico, setCarico] = useState(false);
  const [erroreFile, setErroreFile] = useState<string>();
  const [riprendi, setRiprendi] = useState(false);
  const scelta = useRef<HTMLInputElement>(null);
  const q = useQuery({
    queryKey: chiave, enabled: !!token, retry: false, staleTime: Infinity, refetchOnWindowFocus: false,
    queryFn: () => chiamaPreventivoDitta<PaginaDitta>({ token }),
  });

  const carica = async (file: File) => {
    setErroreFile(undefined); setCarico(true);
    try { setAllegato(await caricaAllegatoDitta(token, file)); }
    catch (e) { setErroreFile(e instanceof Error ? e.message : "Caricamento non riuscito. Riprovate."); }
    finally { setCarico(false); }
  };
  const invia = async (risposta: RispostaDitta) => {
    if (carico) throw new Error("Aspettate che l’allegato finisca di caricarsi.");
    const nuova = await chiamaPreventivoDitta<PaginaDitta>({ token, azione: "rispondi", risposta: "rifiuto" in risposta ? risposta : { ...risposta, allegato } });
    setRiprendi(false);
    client.setQueryData(chiave, nuova);
    window.scrollTo?.({ top: 0 });
  };

  if (q.isPending && token) return <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Caricamento della richiesta"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  if (!q.data) return <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
    <p role="alert" className="max-w-sm text-sm">{q.error instanceof Error ? q.error.message : "Link non valido."}</p>
    {!!token && <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>Riprova</Button>}
  </main>;

  const { stato, impresa, ditta, richiesta: r, risposta } = q.data;
  const chiusa = CHIUSA[stato];
  const totale = r && risposta ? r.righe.reduce((s, v) => s + Math.round((risposta.prezzi[v.id] ?? 0) * v.quantita * 100), 0) / 100 : 0;
  return <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 bg-background px-4 pt-4">
    <header className="space-y-3 border-b pb-3">
      <div className="flex items-center gap-3">
        {impresa?.logo && <img src={impresa.logo} alt="" className="h-10 max-w-32 object-contain" />}
        <p className="min-w-0 break-words font-semibold">{impresa?.nome}</p>
      </div>
      <div>
        <h1 className="text-xl font-semibold">Richiesta d’offerta</h1>
        <p className="text-sm text-muted-foreground">Per {ditta}{r?.commessa && ` · Commessa ${r.commessa}`}</p>
      </div>
      {r && stato !== "risposta" && <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {r.scadenza && <div><dt className="inline text-muted-foreground">Rispondere entro </dt><dd className="inline font-semibold">{dataIt(r.scadenza)}</dd></div>}
        {(r.dal || r.al) && <div><dt className="inline text-muted-foreground">Lavori previsti </dt><dd className="inline">{r.dal && `dal ${dataIt(r.dal)} `}{r.al && `al ${dataIt(r.al)}`}</dd></div>}
        {r.luogo && <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Cantiere </dt><dd className="inline break-words">{r.luogo}</dd></div>}
      </dl>}
      {r?.istruzioni && stato !== "risposta" && <p className="whitespace-pre-line break-words rounded-lg bg-muted px-3 py-2 text-sm">{r.istruzioni}</p>}
    </header>

    {chiusa && <section role="status" className="space-y-1"><h2 className="font-semibold">{chiusa[0]}</h2><p className="text-sm">{chiusa[1]}</p></section>}

    {stato === "rifiutata" && !riprendi && <section role="status" className="space-y-3">
      <h2 className="font-semibold">Avete risposto che non partecipate</h2>
      <p className="text-sm">L’impresa è stata informata. Se avete cambiato idea potete ancora mandare i prezzi.</p>
      <Button variant="outline" className="h-11" onClick={() => setRiprendi(true)}>Scrivi i prezzi</Button>
    </section>}

    {r && (stato === "aperta" || (stato === "rifiutata" && riprendi)) && <ModuloPrezziDitta richiesta={r} parziali invia={invia} allegato={<div className="space-y-1 text-sm">
      <p>Il vostro preventivo (facoltativo)</p>
      <input ref={scelta} type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-label="Allega il vostro preventivo"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void carica(file); }} />
      {allegato ? <p className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5"><span className="min-w-0 truncate">{allegato.nome}</span>
        <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Togli l’allegato" onClick={() => setAllegato(undefined)}><X className="size-4" aria-hidden="true" /></Button></p>
        : <Button type="button" variant="outline" className="h-11 w-full" disabled={carico} onClick={() => scelta.current?.click()}>
          {carico ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Paperclip className="size-4" aria-hidden="true" />}{carico ? "Carico il file…" : "Allega PDF o foto"}</Button>}
      {erroreFile && <p role="alert" className="text-destructive">{erroreFile}</p>}
    </div>} />}

    {stato === "risposta" && r && risposta && <section className="space-y-3 pb-6">
      <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-emerald-900">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div><h2 className="font-semibold">Offerta inviata</h2><p className="text-sm">Inviata il {dataIt(risposta.il)}. Per correggerla contattate l’impresa.</p></div>
      </div>
      <ul className="divide-y rounded-xl border text-sm">
        {r.righe.map((v) => <li key={v.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
          <span className="min-w-0 break-words">{v.descrizione}{risposta.note[v.id] && <span className="block text-xs text-muted-foreground">{risposta.note[v.id]}</span>}</span>
          <span className="shrink-0 text-right tabular-nums">{risposta.prezzi[v.id] != null ? `${formatCurrency(risposta.prezzi[v.id])} / ${v.unita}` : risposta.escluse.includes(v.id) ? "Non la facciamo" : "Da definire"}</span>
        </li>)}
        <li className="flex justify-between gap-3 px-3 py-2.5 font-semibold"><span>Totale IVA esclusa</span><span className="tabular-nums">{formatCurrency(totale)}</span></li>
      </ul>
      {risposta.messaggio && <p className="whitespace-pre-line break-words text-sm">{risposta.messaggio}</p>}
      {risposta.allegato && <p className="flex items-center gap-2 text-sm"><Paperclip className="size-4" aria-hidden="true" />{risposta.allegato.nome}</p>}
    </section>}

    {(impresa?.telefono || impresa?.email) && <footer className="border-t py-4 text-sm text-muted-foreground">Domande? {impresa.nome}
      {impresa.telefono && <> · <a className="text-primary underline-offset-2 hover:underline" href={`tel:${impresa.telefono.replace(/[^\d+]/g, "")}`}>{impresa.telefono}</a></>}
      {impresa.email && <> · <a className="inline-block max-w-full break-words text-primary underline-offset-2 hover:underline" href={`mailto:${impresa.email}`}>{impresa.email}</a></>}
    </footer>}
  </main>;
}
