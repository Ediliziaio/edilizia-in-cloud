import { Link } from "react-router-dom";
import { AnteprimaPianta } from "./AnteprimaPianta";
import { useAnteprimePlanimetrie } from "@/lib/planimetrie/anteprime";
import { useElencoPlanimetrie } from "@/lib/planimetrie/archivio";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const QUANTE = 4;

/** Le ultime piante toccate, da riaprire nell'editor. Se non ce ne sono, o non si leggono, non compare niente. */
export function UltimePiante({ companyId }: { companyId: string }) {
  const t = useT();
  const { data } = useElencoPlanimetrie(companyId);
  const ultime = [...(data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, QUANTE);
  const anteprime = useAnteprimePlanimetrie(companyId, ultime);
  if (!ultime.length) return null;
  return <section aria-label={t("Riprendi una pianta")} className="space-y-2">
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-base font-semibold">{t("Riprendi una pianta")}</h2>
      <Link to={percorsiPlanimetrie.elenco} className="text-sm text-primary hover:underline max-md:hidden">{t("Tutte le planimetrie")}</Link>
    </div>
    <ul className="grid grid-cols-2 gap-2.5 md:grid-cols-4">{ultime.map((p) => {
      const a = anteprime.data?.[p.id];
      const vuota = !!a && !a.tavola && a.stanze === 0;
      return <li key={p.id}>
      <Link to={percorsiPlanimetrie.modifica(p.id)} className="block overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <AnteprimaPianta anteprima={vuota ? undefined : a} titolo={p.titolo} caricando={anteprime.isLoading} vuota={vuota} compact className="h-24 p-2" />
        <span className="block border-t px-3 py-2">
          <span className="block truncate text-sm font-medium">{p.titolo}</span>
          <span className="block text-xs text-muted-foreground">{new Date(p.updated_at).toLocaleDateString(intlCampo(), { day: "numeric", month: "short" })}</span>
        </span>
      </Link>
    </li>;
    })}</ul>
  </section>;
}
