/**
 * Una riga sola su ciò che manca da completare: i primi tre punti con il loro pulsante, gli altri per nome. Se non manca
 * niente, o se non lo si sa, non compare. Da telefono resta chiusa e si apre con un tocco.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { iconaDellaSezione } from "@/lib/impostazioni/iconeImpostazioni";
import type { PuntoAvvio } from "@/lib/impostazioni/cosaManca";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export function CosaManca({ mancano, totale, telefono }: { mancano: PuntoAvvio[]; totale: number; telefono: boolean }) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  if (mancano.length === 0) return null;
  const titolo = mancano.length === 1 ? t("Manca una cosa per partire") : t("Mancano {n} cose per partire", { n: mancano.length });
  const conto = t("{fatti} di {totale} a posto", { fatti: totale - mancano.length, totale });
  const primi = telefono ? mancano : mancano.slice(0, 3);
  const altri = mancano.slice(primi.length);
  return (
    <section aria-label={titolo} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      {telefono ? (
        <button type="button" aria-expanded={aperta} onClick={() => setAperta((v) => !v)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-orange-500" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-[color:var(--testo-titolo)]">{titolo}</span><span className="block text-xs text-muted-foreground">{conto}</span></span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground", aperta && "rotate-180")} />
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
          <h2 className="text-[15px] font-bold text-[color:var(--testo-titolo)]">{titolo}</h2>
          {altri.length > 0 && <p className="text-xs text-muted-foreground">{t("Poi:")} {altri.map((p, i) => <span key={p.to}>{i > 0 && ", "}<Link to={p.to} className="underline underline-offset-2 hover:text-foreground">{t(p.titolo)}</Link></span>)}</p>}
          <span className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 aria-hidden="true" className="h-4 w-4" />{conto}</span>
        </div>
      )}
      <ul hidden={telefono && !aperta} className={cn("border-t", telefono ? "divide-y" : cn("grid divide-x", ["", "grid-cols-1", "grid-cols-2", "grid-cols-3"][primi.length]))}>
        {primi.map((p, i) => {
          const Icona = iconaDellaSezione(p.sezione);
          return (
            <li key={p.to} className="flex min-w-0 items-center gap-3 px-4 py-3">
              <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600 max-lg:hidden dark:bg-orange-500/15 dark:text-orange-300"><Icona className="h-[18px] w-[18px]" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold leading-snug">{t(p.titolo)}</span><span className="block text-xs leading-snug text-muted-foreground">{t(p.perche)}</span></span>
              <Button asChild size="sm" variant={i ? "outline" : "default"} className={cn(i ? BOTTONE_SECONDARIO : BOTTONE_NUOVO, "shrink-0 justify-center", telefono && "h-11")}><Link to={p.to} aria-label={`${t("Apri")}: ${t(p.titolo)}`}>{t("Apri")}</Link></Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
