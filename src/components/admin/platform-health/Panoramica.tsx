import { useState, type ReactNode } from "react";
import {
  AlertTriangle, ArrowRight, Building2, CheckCircle2, ChevronDown, Copy, ExternalLink, Eye, OctagonAlert,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { NumeriPagina, type NumeroPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dataSalute, formattaPercentuale, soloFunzioni, tempoSalute, type Salute } from "./data";
import type { RiepilogoEmail } from "./email";
import { contaJob, sondaFerma, testoProblema, type Destinazione, type Gravita, type Problema } from "./problemi";

const aspetto: Record<Gravita, { icona: LucideIcon; colore: string; nome: string }> = {
  urgente: { icona: OctagonAlert, colore: "text-destructive", nome: "Urgente" },
  "da-sistemare": { icona: AlertTriangle, colore: "text-orange-600 dark:text-orange-400", nome: "Da sistemare" },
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
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
      <Icona aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0", colore)} />
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-sm font-semibold"><span className="sr-only">{nome}: </span>{p.titolo}</h3>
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
          <Button asChild size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:flex-auto")}>
            <a href={p.link.url} target="_blank" rel="noopener noreferrer">{p.link.testo}<ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></a>
          </Button>
        )}
        {p.vai && (
          <Button type="button" size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:flex-auto")} onClick={() => p.vai && vai(p.vai)}
            aria-label={"Vedi: " + p.titolo}>Vedi<ArrowRight aria-hidden="true" className="h-4 w-4" /></Button>
        )}
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => void copia()}
          aria-label={"Copia i dettagli: " + p.titolo} title="Copia i dettagli per l’assistenza"><Copy aria-hidden="true" className="h-4 w-4" /></Button>
      </div>
    </li>
  );
}

type Tono = "ok" | "attenzione" | "guasto" | "ignoto";
const punto: Record<Tono, string> = { ok: "bg-emerald-500", attenzione: "bg-orange-500", guasto: "bg-destructive", ignoto: "bg-muted-foreground/40" };
const parola: Record<Tono, string> = { ok: "Regolare", attenzione: "Da controllare", guasto: "Problema", ignoto: "Non verificato" };

/** Un'area della piattaforma nella fascia dei numeri: il pallino dice come sta, il clic apre la scheda giusta. */
function area(nome: string, valore: string, dettaglio: string, tono: Tono, onClick?: () => void): NumeroPagina {
  return {
    nome, dettaglio, onClick,
    valore: <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", punto[tono])} /><span className="sr-only">{parola[tono]}</span>{valore}</span>,
  };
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
      <section aria-labelledby="verdetto" className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
          {verde && !parziale ? <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" />
            : urgenti ? <OctagonAlert aria-hidden="true" className="h-5 w-5 shrink-0 text-destructive" />
              : <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-orange-600" />}
          <div className="min-w-0">
            <h2 id="verdetto" className="text-sm font-semibold">
              {parziale ? (inAttesa ? "Controllo in corso…" : "Controllo incompleto") : verde ? "Nessun problema da sistemare"
                : [urgenti && quanti(urgenti, "problema urgente", "problemi urgenti"), sistemare && sistemare + " da sistemare"].filter(Boolean).join(", ")}
            </h2>
            {nonLette.length > 0 && !inAttesa
              ? <p className="text-xs text-muted-foreground">Non riesco a leggere: {nonLette.join(", ")}. Premi Aggiorna per riprovare.</p>
              : verde && osservare > 0 && <p className="text-xs text-muted-foreground">{quanti(osservare, "cosa", "cose")} da tenere d’occhio.</p>}
          </div>
        </div>
        {visibili.length > 0 && (
          <ul className="divide-y border-t" aria-label="Problemi rilevati">
            {visibili.map((p) => <RigaProblema key={p.id} problema={p} riferimento={salute.calcolato_il} vai={vai} />)}
          </ul>
        )}
        {problemi.length > 6 && (
          <div className="border-t px-3 py-1.5 sm:px-4">
            <Button type="button" variant="ghost" size="sm" onClick={() => mostraTutti(!tutti)}>{tutti ? "Mostra meno" : "Mostra tutti (" + problemi.length + ")"}</Button>
          </div>
        )}
      </section>

      <NumeriPagina titolo="Stato delle aree" numeri={[
        area("App online", formattaPercentuale(riepilogo.disponibilita_24h_pct), senzaSonda ? "Nessun controllo recente" : (battito?.stato?.controlli_24h ?? 0).toLocaleString("it-IT") + " controlli in 24 ore", tono("app", senzaSonda)),
        area("Lavori automatici", job.regolari.length + job.rientrati.length + " regolari", job.fermi.length + job.guasti.length + " con problemi · " + job["senza-esecuzioni"].length + " in attesa", tono("lavori"), () => vai({ tab: "job" })),
        area("Funzioni", rotte ? quanti(rotte, "non funziona", "non funzionano") : funzioni.length ? "Tutte rispondono" : "Nessun dato", funzioni.length + " usate in 24 ore", tono("funzioni", funzioni.length === 0), () => vai({ tab: "funzioni" })),
        area("Email", valoreEmail, incomplete.email || !email ? "Ultime 48 ore" : email.fallite.toLocaleString("it-IT") + " non partite in 48 ore", toniEmail, () => vai({ tab: "email" })),
        area("AI", incomplete.ai ? "Non letta" : ai ? quanti(ai, "allarme", "allarmi") : "Nessun allarme", "Credito e chiavi", tono("ai", incomplete.ai), () => vai({ tab: "diagnostica" })),
        area("Schermate", incomplete.schermate ? "Non lette" : schermate ? quanti(schermate, "errore", "errori") : "Nessun errore", "Errori visti in 48 ore", tono("schermate", incomplete.schermate), () => vai({ tab: "segnalazioni", filtro: "schermate" })),
      ]} />
      <NumeriPagina titolo="Aziende e pagamenti" icona={Building2} numeri={[
        { nome: "Aziende con accessi", valore: riepilogo.aziende_attive_24h, dettaglio: "ultime 24 ore", to: "/admin/aziende" },
        { nome: "Prove scadute", valore: riepilogo.trial_scaduti_da_gestire, dettaglio: "da gestire", to: "/admin/aziende" },
        { nome: "Insoluti aperti", valore: riepilogo.insoluti_aperti, dettaglio: "da recuperare", to: "/admin/insoluti" },
        { nome: "Cancellazioni in attesa", valore: riepilogo.aziende_cancellate_in_attesa, dettaglio: "ripristinabili entro 30 giorni", to: "/admin/aziende" },
      ]} />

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
    </div>
  );
}

function Dettagli({ titolo, numero, children }: { titolo: string; numero?: number; children: ReactNode }) {
  return (
    <details className="group overflow-hidden rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 [&::-webkit-details-marker]:hidden">
        <span>{titolo} {numero != null && <Badge variant="outline" className="ml-1 tabular-nums">{numero}</Badge>}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t p-3 sm:px-4">{children}</div>
    </details>
  );
}
