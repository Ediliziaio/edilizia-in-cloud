/**
 * «Da sistemare»: la prima scheda della Sicurezza cantiere (25/12/2026). Dice in un colpo solo cosa non è in regola,
 * dove, chi se ne occupa ed entro quando; il clic porta dove si risolve. I numeri in alto filtrano l'elenco.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useSicurezzaDaSistemare } from "@/hooks/useSicurezzaDaSistemare";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { GruppoSicurezza, VoceDaSistemare } from "@/lib/sicurezza/daSistemare";
import { cn } from "@/lib/utils";

const GRUPPI: Array<{ id: GruppoSicurezza; nome: string }> = [
  { id: "segnalazioni", nome: "Segnalazioni aperte" },
  { id: "attestati", nome: "Attestati e visite" },
  { id: "documenti", nome: "Documenti e scadenze" },
  { id: "pos", nome: "POS da finire" },
  { id: "senza_pos", nome: "Cantieri senza POS" },
];
const PASSO = 40;

/** Una riga sola dal tablet in su; da telefono cosa e quando sopra, dove e chi sotto. */
const COLONNE = "md:grid md:grid-cols-[minmax(12rem,1.5fr)_minmax(9rem,1.2fr)_minmax(8rem,.8fr)_12rem_1rem] md:items-center md:gap-3";

function Riga({ v }: { v: VoceDaSistemare }) {
  const t = useT();
  return (
    <li>
      <Link to={v.to} className={cn("group block px-3 py-2 text-[13px] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-md:min-h-14 max-md:pr-8 max-md:relative", COLONNE)}>
        <span className="flex min-w-0 items-center gap-2 font-medium" title={v.cosa}>
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", v.grave ? "bg-red-600" : "bg-orange-500")} />
          {v.grave && <span className="sr-only">{t("Urgente:")}</span>}
          <span className="truncate">{v.cosa}</span>
        </span>
        <span className="block truncate text-muted-foreground max-md:pl-4 max-md:text-xs" title={v.dove ?? undefined}>{v.dove ?? "—"}</span>
        <span className="flex min-w-0 gap-1 max-md:justify-between max-md:gap-3 max-md:pl-4 max-md:text-xs md:contents">
          <span className={cn("truncate", !v.chi && "text-muted-foreground")} title={v.chi ?? undefined}>{v.chi ?? t("Nessun responsabile")}</span>
          <span className={cn("truncate max-md:shrink-0", v.grave ? "font-medium text-red-700 dark:text-red-300" : "text-orange-800 dark:text-orange-300")}>{v.quando}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground max-md:absolute max-md:right-2.5 max-md:top-1/2 max-md:-translate-y-1/2 rtl:rotate-180" />
      </Link>
    </li>
  );
}

export function QuadroSicurezza({ companyId, vedePersone }: { companyId: string; vedePersone: boolean }) {
  const t = useT();
  const { voci, inAttesa, errore, riprova } = useSicurezzaDaSistemare(companyId, vedePersone);
  const [gruppo, setGruppo] = useState<GruppoSicurezza | null>(null);
  const [quante, setQuante] = useState(PASSO);
  const scegli = (g: GruppoSicurezza | null) => { setGruppo(g); setQuante(PASSO); };
  const mostrate = gruppo ? voci.filter((v) => v.gruppo === gruppo) : voci;

  return (
    <div className="space-y-3">
      <FasciaNumeri label={t("Da sistemare")} titolo={t("Da sistemare")} icona={ShieldCheck}>
        <Dato nome={t("Tutto")} valore={voci.length} tono="fare" inAttesa={inAttesa} attivo={!gruppo} onClick={() => scegli(null)} />
        {GRUPPI.map((g) => {
          const sue = voci.filter((v) => v.gruppo === g.id), gravi = sue.some((v) => v.grave);
          return <Dato key={g.id} nome={t(g.nome)} valore={sue.length} tono={gravi ? "urgente" : "fare"} inAttesa={inAttesa} attivo={gruppo === g.id}
            onClick={() => scegli(gruppo === g.id ? null : g.id)} />;
        })}
      </FasciaNumeri>
      {errore && (
        <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-orange-800 dark:text-orange-300">
          {t("Una parte dei dati non si è caricata: l'elenco può essere incompleto.")}
          <button type="button" className="underline" onClick={riprova}>{t("Riprova")}</button>
        </p>
      )}
      {inAttesa ? <Skeleton className="h-64 w-full rounded-xl" /> : mostrate.length === 0 ? (
        !errore && <p className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden="true" />{t("Niente da sistemare nei prossimi 30 giorni.")}
        </p>
      ) : (
        <section aria-label={t("Elenco delle cose da sistemare")} className="overflow-hidden rounded-xl border bg-card">
          <div aria-hidden="true" className={cn("hidden border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground", COLONNE)}>
            <span>{t("Cosa")}</span><span>{t("Dove")}</span><span>{t("Chi")}</span><span>{t("Quando")}</span><span />
          </div>
          <ul className="divide-y">{mostrate.slice(0, quante).map((v) => <Riga key={v.id} v={v} />)}</ul>
          {mostrate.length > quante && (
            <div className="border-t p-2 text-center">
              <Button type="button" variant="ghost" size="sm" onClick={() => setQuante((n) => n + PASSO)}>{t("Mostra altre {n}", { n: Math.min(PASSO, mostrate.length - quante) })}</Button>
            </div>
          )}
        </section>
      )}
      {!vedePersone && <p className="text-xs text-muted-foreground">{t("Gli attestati dei dipendenti non sono compresi: li vede chi ha il permesso «Persone».")}</p>}
    </div>
  );
}
