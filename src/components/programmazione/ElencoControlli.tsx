import { useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { Giornata } from "@/lib/programmazione/giornata";
import type { Controllo } from "@/lib/programmazione/controlliPubblicazione";
import { cn } from "@/lib/utils";

type Voce = { cosa: string; blocco: boolean; lavori: { id?: string; titolo: string }[] };

/** Trenta lavori senza squadra sono un problema solo, non trenta: i controlli uguali stanno in una riga col loro numero. */
export function raggruppaControlli(controlli: readonly Controllo[], g: Giornata | null): Voce[] {
  const titoli = new Map((g?.interventi ?? []).map((i) => [i.id, i.titolo]));
  const voci = new Map<string, Voce>();
  for (const c of controlli) {
    const titolo = c.id ? titoli.get(c.id) : undefined;
    const prefisso = titolo ? `${titolo} · ` : null;
    const cosa = prefisso && c.testo.startsWith(prefisso) ? c.testo.slice(prefisso.length) : c.testo;
    const chiave = `${c.blocco}:${cosa}`;
    const voce = voci.get(chiave) ?? { cosa, blocco: c.blocco, lavori: [] };
    voce.lavori.push({ id: c.id, titolo: titolo ?? "Lavoro" });
    voci.set(chiave, voce);
  }
  return [...voci.values()].sort((a, b) => Number(b.blocco) - Number(a.blocco) || b.lavori.length - a.lavori.length);
}

/** Le cose da sistemare nella giornata, prima quelle che fermano la pubblicazione. Un tocco sul lavoro lo apre. */
export function ElencoControlli({ controlli, giornata, apri }: { controlli: readonly Controllo[]; giornata: Giornata | null; apri: (id: string) => void }) {
  const [aperta, setAperta] = useState<string | null>(null);
  const voci = raggruppaControlli(controlli, giornata);
  if (!voci.length) return <p className="px-4 py-3 text-sm text-muted-foreground">Niente da sistemare nella giornata.</p>;
  return <>{([[true, "Fermano la pubblicazione"], [false, "Da completare"]] as const).map(([blocco, titolo]) => {
    const righe = voci.filter((v) => v.blocco === blocco);
    if (!righe.length) return null;
    return (
      <section key={titolo} aria-label={titolo} className="border-b">
        <h3 className={cn("px-4 pb-1 pt-2.5 text-xs font-semibold", blocco ? "text-rose-700 dark:text-rose-300" : "text-orange-700 dark:text-orange-300")}>{titolo} · <span className="tabular-nums">{righe.reduce((n, v) => n + v.lavori.length, 0)}</span></h3>
        <ul className="pb-1.5">
          {righe.map((v) => {
            const chiave = `${v.blocco}:${v.cosa}`, espansa = aperta === chiave, uno = v.lavori.length === 1 ? v.lavori[0] : null;
            return <li key={chiave}>
              <button type="button" aria-expanded={uno ? undefined : espansa} disabled={!!uno && !uno.id}
                onClick={() => uno ? uno.id && apri(uno.id) : setAperta(espansa ? null : chiave)}
                className="flex min-h-9 w-full items-center gap-2 px-4 py-1 text-left text-[13px] hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400">
                <span className="min-w-0 flex-1">{v.cosa}{uno && v.cosa !== uno.titolo && !v.cosa.includes(uno.titolo) && <span className="text-muted-foreground"> · {uno.titolo}</span>}</span>
                {uno ? <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  : <><span className="shrink-0 tabular-nums text-muted-foreground">{v.lavori.length} lavori</span><ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", espansa && "rotate-180")} aria-hidden="true" /></>}
              </button>
              {espansa && !uno && <ul className="flex flex-wrap gap-1.5 px-4 pb-2 pt-1">
                {v.lavori.map((l, k) => <li key={`${l.id}:${k}`}><button type="button" onClick={() => l.id && apri(l.id)} className="rounded-md border bg-muted/30 px-2 py-1 text-xs font-medium hover:bg-muted">{l.titolo}</button></li>)}
              </ul>}
            </li>;
          })}
        </ul>
      </section>
    );
  })}</>;
}
