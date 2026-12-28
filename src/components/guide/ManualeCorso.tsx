import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, Circle, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Guida } from "@/components/guide/RisposteGuide";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { useAuth } from "@/contexts/AuthContext";
import { PARTI, capitoliManuale } from "@/lib/guide/manuale";

/** Le lezioni viste restano su questo dispositivo: il manuale è di tutti, non è un corso dell'azienda. */
const chiaveViste = (utente: string) => `eic-manuale-viste:${utente}`;
function leggiViste(utente: string): string[] {
  try { return JSON.parse(localStorage.getItem(chiaveViste(utente)) ?? "[]"); } catch { return []; }
}

export default function ManualeCorso({ chiudi }: { chiudi: () => void }) {
  const { ctx, archivio, guide } = useGuideAmmesse();
  const utente = useAuth().user?.id ?? "";
  const [viste, imposta] = useState(() => new Set(leggiViste(utente)));
  const [aperto, apriCapitolo] = useState<string>();
  const [lezione, apriLezione] = useState<string>();

  const capitoli = useMemo(() => capitoliManuale(guide), [guide]);
  const lezioni = useMemo(() => capitoli.flatMap(c => c.lezioni), [capitoli]);
  const fatte = lezioni.filter(g => viste.has(g.id)).length;
  const percento = lezioni.length ? Math.round((fatte / lezioni.length) * 100) : 0;
  const posto = lezioni.findIndex(g => g.id === lezione);
  const attuale = lezioni[posto];
  const prossima = lezioni.find(g => !viste.has(g.id));

  function vista(id: string) {
    const nuove = new Set(viste).add(id);
    imposta(nuove);
    try { localStorage.setItem(chiaveViste(utente), JSON.stringify([...nuove])); } catch { /* memoria piena o spenta */ }
  }
  function vai(id?: string) {
    apriLezione(id);
    window.scrollTo?.(0, 0);
  }

  return (
    <div className="space-y-4">
      <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={() => attuale ? vai(undefined) : chiudi()}>
        <ArrowLeft aria-hidden className="h-4 w-4" />{attuale ? "Indice del manuale" : "Torna ai corsi"}
      </button>
      <header className="space-y-2 rounded-xl border bg-card p-4">
        <h1 className="text-xl font-bold">Manuale Edilizia in Cloud</h1>
        <p className="text-sm text-muted-foreground">{fatte} lezioni viste su {lezioni.length}</p>
        <Progress value={percento} aria-label="Avanzamento nel manuale" />
        {!attuale && prossima && (
          <Button type="button" size="sm" onClick={() => vai(prossima.id)}>{fatte ? "Continua da dove eri" : "Comincia"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" /></Button>
        )}
      </header>

      {archivio === undefined && <p role="status">Carico il manuale…</p>}
      {archivio === null && <p role="alert">Il manuale non si è caricato. Ricarica la pagina.</p>}

      {archivio && (attuale ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Lezione {posto + 1} di {lezioni.length} · {capitoli.find(c => c.lezioni.includes(attuale))?.titolo}</p>
          <Guida key={attuale.id} voce={attuale} archivio={archivio} vicine={guide} apri={g => vai(g.id)} chiudi={() => {}} assistenza={ctx?.assistenza} avvia={p => ctx?.avvia(p)} />
          <div className="flex flex-wrap gap-2">
            {posto > 0 && <Button type="button" variant="outline" onClick={() => vai(lezioni[posto - 1].id)}>Lezione precedente</Button>}
            <Button type="button" className="ml-auto" onClick={() => { vista(attuale.id); vai(lezioni[posto + 1]?.id); }}>
              {posto + 1 < lezioni.length ? "Fatta, vai avanti" : "Fatta, finisci"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : PARTI.map(parte => (
        <section key={parte} aria-label={parte} className="space-y-2">
          <h2 className="font-semibold">{parte}</h2>
          {capitoli.filter(c => c.parte === parte).map(c => {
            const suo = c.lezioni.filter(g => viste.has(g.id)).length;
            return (
              <div key={c.id} className="rounded-xl border bg-card">
                <button type="button" aria-expanded={aperto === c.id} onClick={() => apriCapitolo(aperto === c.id ? undefined : c.id)} className="flex w-full items-center gap-2 p-4 text-left">
                  <BookOpen aria-hidden className="h-4 w-4 shrink-0 text-primary" />
                  <h3 className="flex-1 font-medium">{c.titolo}</h3>
                  <span className="text-xs text-muted-foreground">{suo} di {c.lezioni.length}</span>
                  <ChevronDown aria-hidden className={"h-4 w-4 transition-transform " + (aperto === c.id ? "rotate-180" : "")} />
                </button>
                {aperto === c.id && (
                  <ol className="divide-y border-t px-3">
                    {c.lezioni.map(g => (
                      <li key={g.id}>
                        <button type="button" onClick={() => vai(g.id)} className="flex w-full items-center gap-2 py-2 text-left text-sm hover:bg-muted">
                          {viste.has(g.id) ? <CheckCircle2 aria-label="Vista" className="h-4 w-4 shrink-0 text-emerald-600" /> : <Circle aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
                          <span className="flex-1">{g.titolo}</span>
                          {g.video && <PlayCircle aria-label="Con video" className="h-4 w-4 shrink-0 text-primary" />}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </section>
      )))}
    </div>
  );
}
