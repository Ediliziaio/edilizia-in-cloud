import type { ReactNode } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RichiestaWithProfilo } from "@/hooks/useRichieste";
import { inizialiRichiedente, nomeRichiedente } from "@/lib/personale/richieste";
import { nomeTipoRichiesta } from "@/lib/personale/tipiRichiesta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { durataRichiesta, periodoRichiesta, STATO_RICHIESTA } from "./testiRichiesta";

/** Una riga dell'elenco: chi, che cosa, quando, cosa resta. Chi approva decide da qui; il resto si legge nel dettaglio. */
export function RichiestaRow({ richiesta: r, oggi, scelta = false, onClick, giaAssenti = [], stessaSquadra = false, saldo, onDecidi, inCorso = false }: {
  richiesta: RichiestaWithProfilo; oggi: string; scelta?: boolean; onClick: () => void; giaAssenti?: string[];
  /** Uno dei colleghi già assenti è della sua squadra. */
  stessaSquadra?: boolean; saldo?: ReactNode;
  /** Solo per chi può approvare, e solo se la richiesta si può decidere. */
  onDecidi?: (stato: "approvata" | "rifiutata") => void; inCorso?: boolean;
}) {
  const t = useT();
  const attesa = r.stato === "in_attesa";
  const st = STATO_RICHIESTA[r.stato] ?? STATO_RICHIESTA.in_attesa;
  const assenti = [giaAssenti.length === 1 ? t("1 collega già assente") : t("{n} colleghi già assenti", { n: giaAssenti.length }), stessaSquadra && t("stessa squadra")].filter(Boolean).join(" · ");
  return (
    <div className={cn("flex items-center border-l-2 border-transparent transition-colors hover:bg-muted/50", scelta && "lg:border-primary lg:bg-primary/5")}>
    <button type="button" onClick={onClick} aria-current={scelta || undefined}
      className={cn("flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary")}>
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white max-sm:hidden"
        style={{ backgroundColor: r.profilo?.colore_avatar || "hsl(var(--primary))" }}>{inizialiRichiedente(r)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{r.profilo ? nomeRichiedente(r) : t(nomeRichiedente(r))}</span>
        <span className="block text-xs text-muted-foreground sm:truncate">
          <span className="font-medium text-foreground">{t(nomeTipoRichiesta(r.tipo))}</span> · {periodoRichiesta(r)} · {durataRichiesta(r, t)}
        </span>
        {onDecidi && giaAssenti.length > 0 && <span className="block truncate text-xs text-orange-700 dark:text-orange-300 sm:hidden">{assenti}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs">
        {!attesa && <span className={cn("rounded-full px-2 py-0.5 font-medium", st.className)}>{t(st.label)}</span>}
        {attesa && !r.profilo_id && <span className="font-medium text-orange-700">{t("Da collegare")}</span>}
        {attesa && r.data_fine < oggi && <span className="font-medium text-orange-700">{t("Data già passata")}</span>}
        {attesa && giaAssenti.length > 0 && (
          <span className={cn("text-orange-700 dark:text-orange-300 max-sm:hidden", stessaSquadra && "font-medium")} title={giaAssenti.join(", ")}>{assenti}</span>
        )}
        {attesa && saldo && <span className="max-sm:hidden">{saldo}</span>}
      </span>
    </button>
    {onDecidi && <span className="flex shrink-0 gap-1.5 pr-3">
      <Button type="button" size="sm" variant="outline" disabled={inCorso} className="h-8 gap-1 px-2 text-xs text-emerald-800 dark:text-emerald-300 max-sm:h-11 max-sm:w-11 max-sm:p-0" aria-label={`${t("Approva")}: ${nomeRichiedente(r)}`} onClick={() => onDecidi("approvata")}>
        <Check className="h-4 w-4" aria-hidden="true" /><span className="max-xl:hidden">{t("Approva")}</span></Button>
      <Button type="button" size="sm" variant="outline" disabled={inCorso} className="h-8 gap-1 px-2 text-xs max-sm:h-11 max-sm:w-11 max-sm:p-0" aria-label={`${t("Rifiuta")}: ${nomeRichiedente(r)}`} onClick={() => onDecidi("rifiutata")}>
        <X className="h-4 w-4" aria-hidden="true" /><span className="max-xl:hidden">{t("Rifiuta")}</span></Button>
    </span>}
    </div>
  );
}
