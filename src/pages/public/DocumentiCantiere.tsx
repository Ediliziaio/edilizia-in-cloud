/**
 * I documenti di cantiere aperti inquadrando il QR del cartello. Pagina pubblica: chi la apre (operaio, direttore
 * lavori, ispettore) non ha un account e di solito è in piedi, col telefono e poca rete. Per questo si tocca la
 * riga e il documento si apre qui dentro: niente schede nuove, che i telefoni bloccano, e «Indietro» lo chiude.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Download, FileX2, HardHat, Loader2, QrCode, RefreshCw, Search, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FoglioFile } from "@/components/ui/foglio-file";
import { Input } from "@/components/ui/input";
import { GRUPPI_DOCUMENTO_CANTIERE, NOME_CORTO_DOCUMENTO_CANTIERE, TIPI_DOCUMENTO_CANTIERE, type TipoDocumentoCantiere } from "@/lib/commesse/documentiCantiere";

const PdfViewer = lazy(() => import("@/components/ui/pdf-viewer").then(m => ({ default: m.PdfViewer })));

interface Documento {
  id: string;
  nome: string;
  tipo: TipoDocumentoCantiere;
  byte: number;
  anteprima: boolean;
}
interface Elenco { codice: string | null; documenti: Documento[] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Fino a qui l'elenco si legge a colpo d'occhio: la ricerca sarebbe solo spazio in meno. */
const CERCA_OLTRE = 8;
/** Tornando sulla pagina dopo questo tempo si rilegge: il cartello mostra sempre la revisione in uso. */
const VECCHIO_DOPO = 60_000;

class ErroreRichiesta extends Error {
  constructor(messaggio: string, readonly stato = 0) { super(messaggio); }
}

async function richiesta<T>(body: object, signal?: AbortSignal): Promise<T> {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const base = import.meta.env.VITE_SUPABASE_URL.replace(/\/$/, "");
  const controller = new AbortController();
  const annulla = () => controller.abort(signal?.reason);
  if (signal?.aborted) annulla();
  else signal?.addEventListener("abort", annulla, { once: true });
  let scaduto = false;
  const limite = window.setTimeout(() => { scaduto = true; controller.abort(); }, 20_000);
  try {
    const response = await fetch(`${base}/functions/v1/documenti-cantiere`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify(body), signal: controller.signal, cache: "no-store", referrerPolicy: "no-referrer",
    });
    if (!response.ok) {
      const errore = response.status === 404 ? "Link o documento non più disponibile."
        : response.status === 409 ? "Anteprima non disponibile. Scarica il file." : "Impossibile caricare i documenti. Riprova.";
      throw new ErroreRichiesta(errore, response.status);
    }
    return await response.json();
  } catch (e) {
    if (e instanceof ErroreRichiesta || signal?.aborted) throw e;
    // Il browser qui dice «Failed to fetch» o «Load failed»: in cantiere vuol dire quasi sempre niente rete.
    throw new ErroreRichiesta(scaduto ? "La connessione è troppo lenta. Riprova." : "Connessione assente. Controlla la rete e riprova.");
  } finally {
    window.clearTimeout(limite);
    signal?.removeEventListener("abort", annulla);
  }
}

/** L'indirizzo firmato dura un minuto: si chiede al momento e si accetta solo dal nostro archivio. */
async function indirizzo(token: string, id: string, azione: "apri" | "scarica", signal?: AbortSignal) {
  const { url } = await richiesta<{ url: string }>({ token, id, azione }, signal);
  const destinazione = new URL(url);
  if (destinazione.origin !== new URL(import.meta.env.VITE_SUPABASE_URL).origin) throw new Error("Indirizzo del documento non valido.");
  return destinazione.href;
}

function peso(byte: number) {
  if (!byte) return "";
  return byte < 1_000_000 ? `${Math.max(1, Math.round(byte / 1000))} KB` : `${(byte / 1_000_000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;
}
const estensione = (nome: string) => (nome.includes(".") ? nome.split(".").pop() ?? "" : "").toUpperCase();
const senzaAccenti = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function osservaToken(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}
const tokenCorrente = () => window.location.hash.slice(1);

export default function DocumentiCantiere() {
  const token = useSyncExternalStore(osservaToken, tokenCorrente, () => "");
  return <ElencoDocumenti key={token} token={token} />;
}

function Avviso({ icona: Icona, titolo, testo, onRiprova }: { icona: typeof QrCode; titolo: string; testo: string; onRiprova?: () => void }) {
  return <div role={onRiprova ? "alert" : undefined} className="flex flex-col items-center gap-2 rounded-2xl border bg-white px-5 py-10 text-center">
    <span className="grid size-12 place-items-center rounded-full bg-slate-100 text-slate-500"><Icona className="size-6" aria-hidden="true" /></span>
    <p className="mt-1 font-semibold">{titolo}</p>
    <p className="max-w-xs text-sm text-slate-600">{testo}</p>
    {onRiprova && <Button variant="outline" className="mt-2 min-h-11 gap-2" onClick={onRiprova}><RefreshCw className="size-4" aria-hidden="true" /> Riprova</Button>}
  </div>;
}

function ElencoDocumenti({ token }: { token: string }) {
  const valido = UUID.test(token);
  const [tentativo, setTentativo] = useState(0);
  const [elenco, setElenco] = useState<Elenco | null>(null);
  const [errore, setErrore] = useState<{ testo: string; stato: number } | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [inScarico, setInScarico] = useState<string | null>(null);
  const [erroreScarico, setErroreScarico] = useState("");
  const [aperto, setAperto] = useState<Documento | null>(null);
  const scarico = useRef<AbortController | null>(null);
  const letto = useRef(0);

  useEffect(() => () => scarico.current?.abort(), []);

  useEffect(() => {
    document.title = "Documenti di cantiere · EdiliziaInCloud";
    if (!valido) return;
    const controller = new AbortController();
    void richiesta<Elenco>({ token }, controller.signal).then(dati => {
      letto.current = Date.now();
      setElenco(dati);
      setErrore(null);
    }).catch(e => {
      if (controller.signal.aborted) return;
      const stato = e instanceof ErroreRichiesta ? e.stato : 0;
      // Una rilettura che non riesce lascia l'elenco che c'era; il QR revocato invece lo toglie.
      if (stato === 404) setElenco(null);
      setErrore({ testo: e instanceof Error ? e.message : "Connessione interrotta. Riprova.", stato });
    });
    return () => controller.abort();
  }, [token, valido, tentativo]);

  useEffect(() => {
    if (!valido) return;
    const rileggi = () => {
      if (document.visibilityState === "visible" && letto.current && Date.now() - letto.current > VECCHIO_DOPO) setTentativo(n => n + 1);
    };
    document.addEventListener("visibilitychange", rileggi);
    return () => document.removeEventListener("visibilitychange", rileggi);
  }, [valido]);

  // Il tasto «Indietro» del telefono chiude il documento invece di uscire dalla pagina.
  const apri = (doc: Documento) => {
    window.history.pushState({ documento: doc.id }, "");
    setAperto(doc);
  };
  const chiudi = useCallback(() => {
    if (window.history.state?.documento) window.history.back();
    else setAperto(null);
  }, []);
  useEffect(() => {
    const torna = () => setAperto(null);
    window.addEventListener("popstate", torna);
    return () => window.removeEventListener("popstate", torna);
  }, []);

  async function scarica(doc: Documento) {
    if (scarico.current) return;
    const controller = new AbortController();
    scarico.current = controller;
    setErroreScarico("");
    setInScarico(doc.id);
    try {
      const link = document.createElement("a");
      link.href = await indirizzo(token, doc.id, "scarica", controller.signal);
      controller.signal.throwIfAborted();
      link.rel = "noreferrer";
      document.body.append(link);
      link.click();
      link.remove();
    } catch (e) {
      if (!controller.signal.aborted) setErroreScarico(e instanceof Error ? e.message : "Documento non disponibile. Riprova.");
    } finally {
      scarico.current = null;
      if (!controller.signal.aborted) setInScarico(null);
    }
  }

  const documenti = useMemo(() => elenco?.documenti ?? [], [elenco]);
  const gruppi = useMemo(() => {
    const cercato = senzaAccenti(ricerca.trim());
    const trovati = cercato ? documenti.filter(d => senzaAccenti(`${d.nome} ${TIPI_DOCUMENTO_CANTIERE[d.tipo] ?? ""}`).includes(cercato)) : documenti;
    return GRUPPI_DOCUMENTO_CANTIERE.map(g => ({ ...g, documenti: trovati.filter(d => (g.tipi as readonly string[]).includes(d.tipo)) })).filter(g => g.documenti.length);
  }, [documenti, ricerca]);
  const riprova = () => { setErrore(null); setTentativo(n => n + 1); };

  return <main className="min-h-dvh bg-slate-50 pb-[env(safe-area-inset-bottom)] text-slate-950">
    <header className="bg-[#15365b] pt-[env(safe-area-inset-top)] text-white">
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-orange-400 text-slate-950"><HardHat className="size-6" aria-hidden="true" /></span>
        <div className="min-w-0"><h1 className="text-lg font-semibold leading-tight">Documenti di cantiere</h1>
          {elenco && <p className="mt-0.5 text-sm text-slate-200">
            {[elenco.codice && `Commessa ${elenco.codice}`, documenti.length === 1 ? "1 documento" : documenti.length > 1 ? `${documenti.length} documenti` : ""].filter(Boolean).join(" · ")}
          </p>}
        </div>
      </div>
    </header>

    <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
      {!valido ? <Avviso icona={QrCode} titolo="Inquadra il QR" testo="Inquadra il QR esposto in cantiere per aprire i documenti." />
        : errore && !elenco ? (errore.stato === 404
          ? <Avviso icona={FileX2} titolo="Questo QR non è più attivo" testo="Chiedi all’impresa il cartello aggiornato." onRiprova={riprova} />
          : <Avviso icona={WifiOff} titolo="Documenti non caricati" testo={errore.testo} onRiprova={riprova} />)
        : !elenco ? <div role="status" className="space-y-2">
          <span className="sr-only">Caricamento documenti…</span>
          {[0, 1, 2, 3].map(n => <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-200/70 motion-reduce:animate-none" />)}
        </div>
        : documenti.length === 0 ? <Avviso icona={FileX2} titolo="Nessun documento" testo="Non ci sono documenti condivisi per questo cantiere." />
        : <>
          {(erroreScarico || errore) && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{erroreScarico || errore?.testo}</p>}
          {documenti.length > CERCA_OLTRE && <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <Input value={ricerca} onChange={e => setRicerca(e.target.value)} aria-label="Cerca un documento" placeholder="Cerca un documento…" className="h-11 bg-white pl-9 pr-11 text-base" />
            {ricerca && <button type="button" aria-label="Cancella la ricerca" onClick={() => setRicerca("")} className="absolute right-0 top-0 grid size-11 place-items-center text-slate-500"><X className="size-4" aria-hidden="true" /></button>}
          </div>}
          {gruppi.length === 0 && <p className="rounded-xl border bg-white px-4 py-6 text-center text-sm text-slate-600">Nessun documento trovato.</p>}
          {gruppi.map(gruppo => <section key={gruppo.nome} aria-label={gruppo.nome}>
            <h2 className="mb-1.5 px-1 text-sm font-semibold text-[#15365b]">{gruppo.nome}</h2>
            <ul className="divide-y overflow-hidden rounded-2xl border bg-white">
              {gruppo.documenti.map(doc => {
                const occupato = inScarico === doc.id;
                return <li key={doc.id} className="flex items-center">
                  <button type="button" disabled={!doc.anteprima && inScarico !== null} onClick={() => doc.anteprima ? apri(doc) : void scarica(doc)}
                    aria-label={`${doc.anteprima ? "Apri" : "Scarica"} ${doc.nome}`}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 active:bg-slate-100">
                    <FoglioFile nome={doc.nome} className="shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">{doc.nome.replace(/\.[a-z0-9]{2,5}$/i, "")}</span>
                      <span className="block truncate text-xs text-slate-600">{[gruppo.nome === "Sicurezza" && NOME_CORTO_DOCUMENTO_CANTIERE[doc.tipo], estensione(doc.nome), peso(doc.byte)].filter(Boolean).join(" · ")}</span>
                    </span>
                    {doc.anteprima && <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />}
                  </button>
                  <button type="button" disabled={inScarico !== null} onClick={() => void scarica(doc)} aria-label={`Scarica ${doc.nome}`} aria-hidden={!doc.anteprima || undefined} tabIndex={doc.anteprima ? undefined : -1}
                    className="mr-1.5 grid size-12 shrink-0 place-items-center rounded-xl text-[#15365b] transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50">
                    {occupato ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Download className="size-5" aria-hidden="true" />}
                  </button>
                </li>;
              })}
            </ul>
          </section>)}
          <p className="px-1 text-xs text-slate-600">Documenti scelti dall’impresa. Se cambiano, basta riaprire questa pagina.</p>
        </>}
    </div>
    {aperto && <DocumentoAperto key={aperto.id} token={token} doc={aperto} onChiudi={chiudi} onScarica={() => void scarica(aperto)} erroreScarico={erroreScarico} />}
  </main>;
}

function DocumentoAperto({ token, doc, onChiudi, onScarica, erroreScarico }: {
  token: string; doc: Documento; onChiudi: () => void; onScarica: () => void; erroreScarico: string;
}) {
  const immagine = /\.(jpe?g|png|webp|gif)$/i.test(doc.nome);
  const [foto, setFoto] = useState("");
  const [errore, setErrore] = useState("");
  const [tentativo, setTentativo] = useState(0);
  const uscita = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    uscita.current = controller;
    return () => controller.abort();
  }, []);

  const leggi = async () => {
    const segnale = uscita.current?.signal;
    const href = await indirizzo(token, doc.id, "apri", segnale);
    const risposta = await fetch(href, { signal: segnale, referrerPolicy: "no-referrer" }).catch((): null => null);
    if (!risposta?.ok) throw new Error("Documento non caricato. Controlla la rete e riprova.");
    return risposta.blob();
  };

  useEffect(() => {
    if (!immagine) return;
    const controller = new AbortController();
    void indirizzo(token, doc.id, "apri", controller.signal).then(setFoto).catch(e => {
      if (!controller.signal.aborted) setErrore(e instanceof Error ? e.message : "Documento non disponibile. Riprova.");
    });
    return () => controller.abort();
  }, [immagine, token, doc.id, tentativo]);

  return <Dialog open onOpenChange={o => { if (!o) onChiudi(); }}>
    <DialogContent className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[94dvh] sm:max-w-5xl sm:rounded-xl [&>button:last-child]:hidden">
      <div className="flex shrink-0 items-center gap-2 border-b bg-white pl-3.5 pr-1.5 pt-[env(safe-area-inset-top)]">
        <div className="min-w-0 flex-1 py-2">
          <DialogTitle className="truncate text-[15px] leading-snug tracking-normal text-[#15365b]">{doc.nome}</DialogTitle>
          <DialogDescription className="truncate text-xs">{TIPI_DOCUMENTO_CANTIERE[doc.tipo]}</DialogDescription>
        </div>
        <button type="button" onClick={onScarica} aria-label="Scarica il documento" className="grid size-11 shrink-0 place-items-center rounded-xl text-[#15365b] hover:bg-slate-100"><Download className="size-5" aria-hidden="true" /></button>
        <button type="button" onClick={onChiudi} aria-label="Chiudi" className="grid size-11 shrink-0 place-items-center rounded-xl text-[#15365b] hover:bg-slate-100"><X className="size-5" aria-hidden="true" /></button>
      </div>
      {erroreScarico && <p role="alert" className="shrink-0 border-b border-red-200 bg-red-50 px-3.5 py-2 text-sm text-red-800">{erroreScarico}</p>}
      {immagine ? <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-slate-100 p-2">
        {errore ? <Avviso icona={WifiOff} titolo="Foto non caricata" testo={errore} onRiprova={() => { setErrore(""); setFoto(""); setTentativo(n => n + 1); }} />
          : foto ? <img src={foto} alt={doc.nome} referrerPolicy="no-referrer" className="max-h-full max-w-full object-contain" onError={() => setErrore("Controlla la rete e riprova.")} />
          : <Loader2 role="status" aria-label="Caricamento" className="size-6 animate-spin text-slate-500" />}
      </div> : <Suspense fallback={<div role="status" aria-label="Caricamento" className="grid min-h-0 flex-1 place-items-center bg-slate-100"><Loader2 className="size-6 animate-spin text-slate-500" /></div>}>
        <PdfViewer chiave={doc.id} nomeFile={doc.nome} leggi={leggi} conScarica={false} className="min-h-0 flex-1" />
      </Suspense>}
    </DialogContent>
  </Dialog>;
}
