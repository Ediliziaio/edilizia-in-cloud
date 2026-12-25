/** Consumi del mese, furgone per furgone, e sotto i rifornimenti da guardare. */
import { TriangleAlert } from "lucide-react";
import { usePedaggi } from "@/hooks/usePedaggi";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { consumi, type Segnale } from "@/lib/mezzi/consumi";
import { formatData } from "@/types/mezzi";

const numero = (n: number, d = 0) => n.toLocaleString(intlCampo(), { minimumFractionDigits: d, maximumFractionDigits: d });

export function ConsumiCarburante({ mese, fine }: { mese: string; fine: string }) {
  const t = useT();
  // Novantadue giorni: il mese che si guarda, più quelli prima per avere un confronto.
  const dal = new Date(Date.parse(`${fine}T00:00:00Z`) - 92 * 86_400_000).toISOString().slice(0, 10);
  const { data } = usePedaggi(dal, fine, true, "carburante");
  const righe = data ? consumi(data.movimenti, `${mese}-01`) : [];
  if (!righe.length) return null;
  const testo: Record<Segnale, string> = {
    chilometri: t("chilometri da controllare"), due_volte: t("due rifornimenti lo stesso giorno"),
    consumo_alto: t("consumo molto più alto del solito"), prezzo: t("prezzo al litro insolito"),
  };
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <h2 className="border-b bg-muted/50 px-3 py-2 text-sm font-semibold">{t("Consumi del mese")}</h2>
      <ul className="divide-y text-sm">
        {righe.map((r) => (
          <li key={r.mezzo_id} className="px-3 py-1.5">
            <div className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate font-medium">{data?.mezzi.find((m) => m.id === r.mezzo_id)?.nome ?? t("Furgone non indicato")}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{numero(r.litri, 1)} L{r.km > 0 && ` · ${numero(r.km)} km`}</span>
              <span className="min-w-24 text-right tabular-nums">{r.media == null ? <span className="text-xs text-muted-foreground">{t("Mancano i km")}</span> : <strong>{t("{n} L/100 km", { n: numero(r.media, 1) })}</strong>}</span>
            </div>
            {r.segnali.map((s) => (
              <p key={`${s.id}-${s.segnale}`} className="mt-0.5 flex items-start gap-1 text-xs text-orange-800 dark:text-orange-300">
                <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{formatData(s.giorno)}: {testo[s.segnale]}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
