import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, Bot, CheckCircle2, ChevronDown, Clock, Copy, ExternalLink, Eye, Gauge, Globe, Mail, MonitorX, OctagonAlert,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dataSalute, formattaPercentuale, soloFunzioni, tempoSalute, type Salute } from "./data";
import type { RiepilogoEmail } from "./email";
import { contaJob, sondaFerma, testoProblema, type Destinazione, type Gravita, type Problema } from "./problemi";

const aspetto: Record<Gravita, { icona: LucideIcon; colore: string; nome: string }> = {
  urgente: { icona: OctagonAlert, colore: "text-destructive", nome: "Urgente" },
  "da-sistemare": { icona: AlertTriangle, colore: "text-amber-700 dark:text-amber-400", nome: "Da sistemare" },
  "da-osservare": { icona: Eye, colore: "text-muted-foreground", nome: "Da osservare" },
};
const quanti = (n: number, uno: string, tanti: string) => n + " " + (n === 1 ? uno : tanti);

function RigaProblema({ problema: p, riferimento, vai }: { problema: Problema; riferimento: string; vai: (dove: Destinazione) => void }) {
  const { icona: Icona, colore, nome } = aspetto[p.gravita];
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(testoProblema(p));
      toast.success("Dettagli copiati");
    } catch {
      toast.error("Copia non riuscita");
    }
  };
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
      <Icona aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0", colore)} />
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-[15px] font-semibold"><span className="sr-only">{nome}: </span>{p.titolo}</h3>
        <p className="mt-0.5 text-sm">{p.effetto}</p>
        {p.rimedio && <p className="mt-0.5 text-sm font-medium">{p.rimedio}</p>}
        {p.causa && <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground" title={p.causa}>{p.causa}</p>}
        {(p.dal || p.volte) && (
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
            {[p.dal && "Rilevato la prima volta " + tempoSalute(p.dal, riferimento), p.volte && quanti(p.volte, "volta", "volte")].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 max-sm:w-full max-sm:pl-8">
        {p.link && (
          <Button asChild size="sm" className="gap-1.5 max-sm:flex-auto">
            <a href={p.link.url} target="_blank" rel="noopener noreferrer">{p.link.testo}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></a>
          </Button>
        )}
        {p.vai && (
          <Button type="button" size="sm" variant="outline" className="gap-1.5 max-sm:flex-auto" onClick={() => p.vai && vai(p.vai)}
            aria-label={"Vedi: " + p.titolo}>Vedi<ArrowRight aria-hidden="true" className="h-4 w-4" /></Button>
        )}
        <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground" onClick={() => void copia()}
          aria-label={"Copia i dettagli: " + p.titolo} title="Copia i dettagli per l’assistenza"><Copy aria-hidden="true" className="h-4 w-4" /></Button>
      </div>
    </li>
  );
}

type Tono = "ok" | "attenzione" | "guasto" | "ignoto";
const punto: Record<Tono, string> = { ok: "bg-emerald-500", attenzione: "bg-amber-500", guasto: "bg-destructive", ignoto: "bg-muted-foreground/40" };
const parola: Record<Tono, string> = { ok: "Regolare", attenzione: "Da controllare", guasto: "Problema", ignoto: "Non verificato" };

function Area({ icona: Icona, nome, valore, dettaglio, tono, onClick }: {
  icona: LucideIcon; nome: string; valore: string; dettaglio: string; tono: Tono; onClick?: () => void;
}) {
  const contenuto = <>
    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <Icona aria-hidden="true" className="h-3.5 w-3.5 shrink-0 max-sm:hidden" /><span className="truncate">{nome}</span>
      <span aria-hidden="true" className={cn("ml-auto h-2 w-2 shrink-0 rounded-full", punto[tono])} /><span className="sr-only">{parola[tono]}</span>
    </span>
    <span className="mt-1 block text-lg font-semibold tabular-nums leading-tight">{valore}</span>
    <span className="mt-0.5 block text-xs text-muted-foreground">{dettaglio}</span>
  </>;
  const classe = "flex min-w-0 flex-col justify-start bg-card px-4 py-3 text-left";
  return onClick
    ? <button type="button" onClick={onClick} className={cn(classe, "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>{contenuto}</button>
    : <div className={classe}>{contenuto}</div>;
}

export interface LettureIncomplete { segnalazioni: boolean; schermate: boolean; ai: boolean; email: boolean }

export function Panoramica({ salute, problemi, email, incomplete, inAttesa, vai }: {
  salute: Salute; problemi: Problema[]; email?: RiepilogoEmail; incomplete: LettureIncomplete; inAttesa: boolean; vai: (dove: Destinazione) => void;
}) {
  const { riepilogo, battito } = salute;
  const interruzioni = battito?.interruzioni ?? [];
  const job = contaJob(salute);
  const funzioni = soloFunzioni(salute.funzioni);
  const conta = (gravita: Gravita) => problemi.filter((p) => p.gravita === gravita).length;
  const urgenti = conta("urgente");
  const sistemare = conta("da-sistemare");
  const osservare = conta("da-osservare");
  const nonLette = [incomplete.segnalazioni && "segnalazioni", incomplete.schermate && "schermate", incomplete.ai && "allarmi AI", incomplete.email && "email"].filter(Boolean);
  const [tutti, mostraTutti] = useState(false);
  const visibili = tutti ? problemi : problemi.slice(0, 6);

  const tono = (area: Problema["area"], ignoto = false): Tono => {
    const suoi = problemi.filter((p) => p.area === area);
    if (suoi.some((p) => p.gravita === "urgente")) return "guasto";
    if (suoi.some((p) => p.gravita === "da-sistemare")) return "attenzione";
    return ignoto ? "ignoto" : "ok";
  };
  const senzaSonda = sondaFerma(salute);
  const rotte = problemi.filter((p) => p.area === "funzioni").length;
  const schermate = problemi.filter((p) => p.area === "schermate" && p.gravita !== "da-osservare").length;
  const ai = problemi.filter((p) => p.area === "ai").length;
  const toniEmail = tono("email", incomplete.email || !email || email.vuoto);
  const valoreEmail = toniEmail === "guasto" ? "Non partono" : toniEmail === "attenzione" ? "Da controllare"
    : incomplete.email ? "Non letta" : !email ? "In lettura…" : email.vuoto ? "Nessun invio" : email.partite.toLocaleString("it-IT") + (email.partite === 1 ? " partita" : " partite");
  const verde = urgenti + sistemare === 0;
  const parziale = verde && (nonLette.length > 0 || inAttesa);

  return (
    <div className="space-y-3">
      <section aria-labelledby="verdetto" className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
          {verde && !parziale ? <CheckCircle2 aria-hidden="true" className="h-6 w-6 shrink-0 text-emerald-600" />
            : urgenti ? <OctagonAlert aria-hidden="true" className="h-6 w-6 shrink-0 text-destructive" />
              : <AlertTriangle aria-hidden="true" className="h-6 w-6 shrink-0 text-amber-600" />}
          <div className="min-w-0">
            <h2 id="verdetto" className="text-lg font-semibold leading-tight">
              {parziale ? (inAttesa ? "Controllo in corso…" : "Controllo incompleto") : verde ? "Nessun problema da sistemare"
                : [urgenti && quanti(urgenti, "problema urgente", "problemi urgenti"), sistemare && sistemare + " da sistemare"].filter(Boolean).join(", ")}
            </h2>
            {nonLette.length > 0 && !inAttesa
              ? <p className="mt-0.5 text-sm text-muted-foreground">Non riesco a leggere: {nonLette.join(", ")}. Premi Aggiorna per riprovare.</p>
              : verde && osservare > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{quanti(osservare, "cosa", "cose")} da tenere d’occhio.</p>}
          </div>
        </div>
        {visibili.length > 0 && (
          <ul className="divide-y border-t" aria-label="Problemi rilevati">
            {visibili.map((p) => <RigaProblema key={p.id} problema={p} riferimento={salute.calcolato_il} vai={vai} />)}
          </ul>
        )}
        {problemi.length > 6 && (
          <div className="border-t px-4 py-2 sm:px-5">
            <Button type="button" variant="ghost" size="sm" onClick={() => mostraTutti(!tutti)}>{tutti ? "Mostra meno" : "Mostra tutti (" + problemi.length + ")"}</Button>
          </div>
        )}
      </section>

      <section aria-label="Stato delle aree" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-sm md:grid-cols-3 xl:grid-cols-6">
        <Area icona={Globe} nome="App online" tono={tono("app", senzaSonda)} valore={formattaPercentuale(riepilogo.disponibilita_24h_pct)}
          dettaglio={senzaSonda ? "Nessun controllo recente" : (battito?.stato?.controlli_24h ?? 0).toLocaleString("it-IT") + " controlli in 24 ore"} />
        <Area icona={Clock} nome="Lavori automatici" tono={tono("lavori")} valore={job.regolari.length + job.rientrati.length + " regolari"}
          dettaglio={job.fermi.length + job.guasti.length + " con problemi · " + job["senza-esecuzioni"].length + " in attesa"} onClick={() => vai({ tab: "job" })} />
        <Area icona={Gauge} nome="Funzioni" tono={tono("funzioni", funzioni.length === 0)} valore={rotte ? quanti(rotte, "non funziona", "non funzionano") : funzioni.length ? "Tutte rispondono" : "Nessun dato"}
          dettaglio={funzioni.length + " usate in 24 ore"} onClick={() => vai({ tab: "funzioni" })} />
        <Area icona={Mail} nome="Email" tono={toniEmail} valore={valoreEmail}
          dettaglio={incomplete.email || !email ? "Ultime 48 ore" : email.fallite.toLocaleString("it-IT") + " non partite in 48 ore"} onClick={() => vai({ tab: "email" })} />
        <Area icona={Bot} nome="AI" tono={tono("ai", incomplete.ai)} valore={incomplete.ai ? "Non letta" : ai ? quanti(ai, "allarme", "allarmi") : "Nessun allarme"}
          dettaglio="Credito e chiavi" onClick={() => vai({ tab: "diagnostica" })} />
        <Area icona={MonitorX} nome="Schermate" tono={tono("schermate", incomplete.schermate)} valore={incomplete.schermate ? "Non lette" : schermate ? quanti(schermate, "errore", "errori") : "Nessun errore"}
          dettaglio="Errori visti in 48 ore" onClick={() => vai({ tab: "segnalazioni", filtro: "schermate" })} />
      </section>

      <Dettagli titolo="Interruzioni nelle ultime 48 ore" numero={interruzioni.length || undefined}>
        {interruzioni.length ? (
          <ul className="divide-y">
            {interruzioni.map((evento) => (
              <li key={evento.inizio} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                <span>{dataSalute(evento.inizio)}{evento.fine !== evento.inizio && <span className="text-muted-foreground"> → {dataSalute(evento.fine)}</span>}</span>
                <Badge variant="outline">{quanti(evento.controlli_falliti, "controllo fallito", "controlli falliti")}</Badge>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{battito?.stato?.controlli_24h ? "Nessuna interruzione rilevata." : "Storico dei controlli non disponibile."}</p>}
      </Dettagli>

      <Dettagli titolo="Aziende e pagamenti">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
          {([
            ["Aziende con accessi", riepilogo.aziende_attive_24h, "Ultime 24 ore", "/admin/aziende"],
            ["Prove scadute", riepilogo.trial_scaduti_da_gestire, "Da gestire", "/admin/aziende"],
            ["Insoluti aperti", riepilogo.insoluti_aperti, "Da recuperare", "/admin/insoluti"],
            ["Cancellazioni in attesa", riepilogo.aziende_cancellate_in_attesa, "Ripristinabili entro 30 giorni", "/admin/aziende"],
          ] as const).map(([nome, valore, dettaglio, url]) => (
            <div key={nome} className="min-w-0 bg-card px-4 py-3">
              <dt className="text-xs font-medium text-muted-foreground">{nome}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums"><Link to={url} className="hover:underline">{valore}</Link></dd>
              <dd className="text-xs text-muted-foreground">{dettaglio}</dd>
            </div>
          ))}
        </dl>
      </Dettagli>
    </div>
  );
}

function Dettagli({ titolo, numero, children }: { titolo: string; numero?: number; children: ReactNode }) {
  return (
    <details className="group overflow-hidden rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
        <span>{titolo} {numero != null && <Badge variant="secondary" className="ml-1 tabular-nums">{numero}</Badge>}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t bg-muted/20 p-4 sm:px-5">{children}</div>
    </details>
  );
}
