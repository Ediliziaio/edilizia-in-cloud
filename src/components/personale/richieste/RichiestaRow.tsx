import type { RichiestaWithProfilo } from "@/hooks/useRichieste";
import { inizialiRichiedente, nomeRichiedente } from "@/lib/personale/richieste";
import { nomeTipoRichiesta } from "@/lib/personale/tipiRichiesta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { durataRichiesta, periodoRichiesta, STATO_RICHIESTA } from "./testiRichiesta";

/** Una riga dell'elenco: chi, che cosa, quando. Si decide nel dettaglio, dove si vede tutto il resto. */
export function RichiestaRow({ richiesta: r, oggi, scelta = false, onClick, giaAssenti = [] }: {
  richiesta: RichiestaWithProfilo; oggi: string; scelta?: boolean; onClick: () => void; giaAssenti?: string[];
}) {
  const t = useT();
  const attesa = r.stato === "in_attesa";
  const st = STATO_RICHIESTA[r.stato] ?? STATO_RICHIESTA.in_attesa;
  return (
    <button type="button" onClick={onClick} aria-current={scelta || undefined}
      className={cn("flex w-full items-center gap-3 border-l-2 border-transparent px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
        scelta && "lg:border-primary lg:bg-primary/5")}>
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white max-sm:hidden"
        style={{ backgroundColor: r.profilo?.colore_avatar || "hsl(var(--primary))" }}>{inizialiRichiedente(r)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{r.profilo ? nomeRichiedente(r) : t(nomeRichiedente(r))}</span>
        <span className="block truncate text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{t(nomeTipoRichiesta(r.tipo))}</span> · {periodoRichiesta(r)} · {durataRichiesta(r, t)}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs">
        {!attesa && <span className={cn("rounded-full px-2 py-0.5 font-medium", st.className)}>{t(st.label)}</span>}
        {attesa && !r.profilo_id && <span className="font-medium text-amber-700">{t("Da collegare")}</span>}
        {attesa && r.data_fine < oggi && <span className="font-medium text-amber-700">{t("Data già passata")}</span>}
        {attesa && giaAssenti.length > 0 && (
          <span className="text-amber-700 max-sm:hidden">
            {giaAssenti.length === 1 ? t("1 collega già assente") : t("{n} colleghi già assenti", { n: giaAssenti.length })}
          </span>
        )}
      </span>
    </button>
  );
}
