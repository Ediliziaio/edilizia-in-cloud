import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, GraduationCap, PlayCircle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Guida } from "@/components/guide/RisposteGuide";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { useAuth } from "@/contexts/AuthContext";
import { PARTI, capitoliManuale, type Capitolo } from "@/lib/guide/manuale";
import { creaRicerca, type VoceArchivio } from "@/lib/guide/archivio";

/** Le lezioni viste restano su questo dispositivo: il manuale è di tutti, non è un corso dell'azienda. */
const chiaveViste = (utente: string) => `eic-manuale-viste:${utente}`;
function leggiViste(utente: string): string[] {
  try { return JSON.parse(localStorage.getItem(chiaveViste(utente)) ?? "[]"); } catch { return []; }
}

export default function ManualeCorso({ chiudi }: { chiudi: () => void }) {
  const { ctx, archivio, guide } = useGuideAmmesse();
  const utente = useAuth().user?.id ?? "";
  const [viste, imposta] = useState(() => new Set(leggiViste(utente)));
  const [capitolo, apriCapitolo] = useState<string>();
  const [lezione, apriLezione] = useState<string>();
  const [domanda, setDomanda] = useState("");

  const capitoli = useMemo(() => capitoliManuale(guide), [guide]);
  const lezioni = useMemo(() => capitoli.flatMap(c => c.lezioni), [capitoli]);
  const fatte = lezioni.filter(g => viste.has(g.id)).length;
  const percento = lezioni.length ? Math.round((fatte / lezioni.length) * 100) : 0;
  const posto = lezioni.findIndex(g => g.id === lezione);
  const attuale = lezioni[posto];
  const prossima = lezioni.find(g => !viste.has(g.id));
  const suo = capitoli.find(c => (attuale ? c.lezioni.includes(attuale) : c.id === capitolo));

  const cercando = domanda.trim().length >= 3;
  const motore = useMemo(() => cercando ? creaRicerca(guide) : undefined, [guide, cercando]);
  const esito = motore?.cerca(domanda.trim());
  const trovate = (!esito ? [] : esito.tipo === "trovata" ? [esito.guida, ...esito.altre]
    : esito.tipo === "nessuna" ? esito.vicine : esito.guide) as VoceArchivio[];

  function vista(id: string) {
    const nuove = new Set(viste).add(id);
    imposta(nuove);
    try { localStorage.setItem(chiaveViste(utente), JSON.stringify([...nuove])); } catch { /* memoria piena o spenta */ }
  }
  function vai(id?: string) {
    apriLezione(id);
    setDomanda("");
    window.scrollTo?.(0, 0);
  }
  function indietro() {
    if (attuale) { apriCapitolo(suo?.id); vai(undefined); }
    else if (capitolo) apriCapitolo(undefined);
    else chiudi();
  }

  const elenco = (voci: VoceArchivio[]) => (
    <ol className="divide-y rounded-xl border bg-card px-3">
      {voci.map((g, i) => (
        <li key={g.id}>
          <button type="button" onClick={() => vai(g.id)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm hover:bg-muted">
            {viste.has(g.id) ? <CheckCircle2 aria-label="Fatta" className="h-5 w-5 shrink-0 text-emerald-600" />
              : <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] text-muted-foreground">{i + 1}</span>}
            <span className="flex-1">{g.titolo}</span>
            {g.video && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary"><PlayCircle aria-hidden className="h-4 w-4" />Video</span>}
          </button>
        </li>
      ))}
    </ol>
  );

  const scheda = (c: Capitolo<VoceArchivio>) => {
    const fatto = c.lezioni.filter(g => viste.has(g.id)).length;
    const video = c.lezioni.filter(g => g.video).length;
    return (
      <button key={c.id} type="button" onClick={() => apriCapitolo(c.id)} className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-left hover:border-primary">
        <span className="flex items-start justify-between gap-2">
          <span className="font-semibold">{c.titolo}</span>
          {fatto === c.lezioni.length && <CheckCircle2 aria-label="Capitolo finito" className="h-5 w-5 shrink-0 text-emerald-600" />}
        </span>
        <span className="line-clamp-2 text-sm text-muted-foreground">{c.testo}</span>
        <span className="mt-auto text-xs text-muted-foreground">{c.lezioni.length === 1 ? "1 lezione" : `${c.lezioni.length} lezioni`}{video > 0 && ` · ${video} con video`}{fatto > 0 && ` · ${fatto} fatte`}</span>
        <Progress className="h-1.5" value={(fatto / c.lezioni.length) * 100} aria-label={`Avanzamento: ${c.titolo}`} />
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={indietro}>
        <ArrowLeft aria-hidden className="h-4 w-4" />{attuale ? "Torna al capitolo" : capitolo ? "Tutti i capitoli" : "Torna ai corsi"}
      </button>

      {!attuale && !capitolo && (
        <header className="space-y-4 rounded-2xl bg-primary p-5 text-primary-foreground">
          <div className="flex items-start gap-3">
            <GraduationCap aria-hidden className="h-8 w-8 shrink-0" />
            <div>
              <h1 className="text-2xl font-bold">Manuale Edilizia in Cloud</h1>
              <p className="text-sm">Il corso completo del gestionale: {capitoli.length} capitoli, {lezioni.length} lezioni, {lezioni.filter(g => g.video).length} video.</p>
            </div>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">{fatte === 1 ? "1 lezione fatta" : `${fatte} lezioni fatte`} su {lezioni.length} · {percento}%</p>
            <Progress value={percento} aria-label="Avanzamento nel manuale" className="bg-primary-foreground/30 [&>div]:bg-primary-foreground" />
          </div>
          {prossima && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" className="bg-white text-primary hover:bg-white/90" onClick={() => vai(prossima.id)}>{fatte ? "Continua" : "Comincia"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" /></Button>
              <span className="text-sm">Prossima: {prossima.titolo}</span>
            </div>
          )}
        </header>
      )}

      {archivio === undefined && <p role="status">Carico il manuale…</p>}
      {archivio === null && <p role="alert">Il manuale non si è caricato. Ricarica la pagina.</p>}

      {archivio && (attuale ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{suo?.titolo} · lezione {suo ? suo.lezioni.indexOf(attuale) + 1 : posto + 1} di {suo?.lezioni.length ?? lezioni.length}</p>
            {suo && <Progress className="h-1.5" value={((suo.lezioni.indexOf(attuale) + 1) / suo.lezioni.length) * 100} aria-label="Posizione nel capitolo" />}
          </div>
          <Guida key={attuale.id} voce={attuale} archivio={archivio} vicine={guide} apri={g => vai(g.id)} chiudi={() => {}} assistenza={ctx?.assistenza} avvia={p => ctx?.avvia(p)} />
          <div className="flex flex-wrap gap-2">
            {posto > 0 && <Button type="button" variant="outline" onClick={() => vai(lezioni[posto - 1].id)}>Lezione precedente</Button>}
            <Button type="button" className="ml-auto" onClick={() => { vista(attuale.id); vai(lezioni[posto + 1]?.id); }}>
              {posto + 1 < lezioni.length ? "Fatta, vai avanti" : "Fatta, finisci"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : capitolo && suo ? (
        <div className="space-y-3">
          <h1 className="text-xl font-bold">{suo.titolo}</h1>
          <p className="text-sm text-muted-foreground">{suo.testo}</p>
          {elenco(suo.lezioni)}
        </div>
      ) : (
        <>
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" aria-label="Cerca una lezione" placeholder="Cerca una lezione: scrivi cosa devi fare" maxLength={150} autoComplete="off" value={domanda} onChange={e => setDomanda(e.target.value)} />
          </div>
          {cercando ? (trovate.length ? elenco(trovate) : <p role="status" className="text-sm">Nessuna lezione trovata. Prova con altre parole.</p>)
            : PARTI.map((parte, n) => (
              <section key={parte} aria-label={parte} className="space-y-3">
                <h2 className="font-semibold">Parte {n + 1} · {parte}</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{capitoli.filter(c => c.parte === parte).map(scheda)}</div>
              </section>
            ))}
        </>
      ))}
    </div>
  );
}
