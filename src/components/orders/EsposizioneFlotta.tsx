/**
 * EsposizioneFlotta — "quali cantieri sto finanziando io?", a livello di lista.
 *
 * Legge v_ordine_esposizione (stesse regole al centesimo della card "Chi
 * finanzia il cantiere" dentro la commessa) e mostra, dentro la testata navy
 * del Riepilogo commesse, il totale che l'azienda sta anticipando e le tre
 * commesse peggiori come chip cliccabili. Le commesse completate restano
 * fuori (una chiusa in perdita non è più un anticipo: è margine andato, e lo
 * racconta il Controllo di Gestione). Se nessun cantiere è a carico
 * dell'azienda non compare niente: il blocco esiste solo quando c'è il
 * problema.
 */
import { useState } from "react";
import {readAllOrderRows} from "@/lib/orders/listScope";
import { useQuery } from "@tanstack/react-query";
import { leggiIdFuoriDalVenduto } from "@/hooks/useCommesseGenerali";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrencyCompact } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface RigaEsposizione {
  id: string;
  order_code: string | null;
  description: string | null;
  saldo: number;
  current_status_id: string | null;
}

export function EsposizioneFlotta({
  companyId,
  excludeStatusIds = [],
}: {
  companyId: string | undefined;
  /** Stati da escludere (tipicamente la posizione "completato"). */
  excludeStatusIds?: (string | null | undefined)[];
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const { data: righe = [], isError, refetch } = useQuery({
    queryKey: ["esposizione-flotta", "complete-v2", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<RigaEsposizione[]> => {
      // Vista fuori dai tipi generati (migration recente)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const query = (supabase as any)
        .from("v_ordine_esposizione")
        .select("id, order_code, description, saldo, current_status_id")
        .eq("company_id", companyId!)
        .lt("saldo", -0.5)
        .order("saldo", { ascending: true }).order("id");
      // Una commessa generale non è un cantiere: i suoi costi comuni (il terreno) non vanno letti come scoperto.
      const [righe, generali] = await Promise.all([readAllOrderRows<RigaEsposizione>((from, to) => query.range(from, to)), leggiIdFuoriDalVenduto(companyId!)]);
      const fuori = new Set(generali);
      return righe.filter((r) => !fuori.has(r.id));
    },
  });

  const exclude = new Set(excludeStatusIds.filter(Boolean) as string[]);
  const aperte = righe.filter((r) => !r.current_status_id || !exclude.has(r.current_status_id));
  if (isError) return <div role="alert" className="p-3 text-sm text-white">{t("Esposizione cantieri non disponibile.")} <button type="button" onClick={() => void refetch()} className="underline">{t("Riprova")}</button></div>;
  if (aperte.length === 0) return null;

  const totale = aperte.reduce((s, r) => s + Math.abs(Number(r.saldo) || 0), 0);
  const peggiori = expanded ? aperte : aperte.slice(0, 3);

  return (
    // Telefono: una riga sola — «Finanzi tu» e la cifra a sinistra, i cantieri
    // (toccabili) che scorrono di lato. Era un riquadro di 120px sopra l'elenco.
    <div className="mt-2 rounded-lg border border-red-400/30 bg-red-500/10 p-2.5 max-sm:mt-0 max-sm:flex max-sm:items-center max-sm:gap-2 max-sm:p-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 max-sm:shrink-0 max-sm:flex-col max-sm:gap-0">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-red-200 max-sm:text-[11px]">
          <span className="max-sm:hidden">{t("Cantieri che stai finanziando tu")}</span>
          <span className="sm:hidden">{t("Finanzi tu")}</span>
        </span>
        <span className="text-lg font-bold text-white max-sm:text-base max-sm:leading-tight">−{formatCurrencyCompact(totale)}</span>
      </div>
      {/* Mobile: titolo, cifra e cantieri bastano; la spiegazione no. */}
      <p className="mt-0.5 text-xs text-blue-50/70 max-sm:hidden">
        {t(aperte.length === 1 ? "1 commessa aperta ha pagato più di quanto incassato. Tutte le commesse aperte, indipendentemente dai filtri." : "{n} commesse aperte hanno pagato più di quanto incassato. Tutte le commesse aperte, indipendentemente dai filtri.", { n: aperte.length })}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 max-sm:mt-0 max-sm:min-w-0 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
        {peggiori.map((r) => (
          <Link
            key={r.id}
            to={`/azienda/ordini/${r.id}`}
            title={r.description ?? undefined}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-xs text-white transition-colors hover:bg-white/20 max-sm:shrink-0"
          >
            <span className="font-medium">{r.order_code ?? "—"}</span>
            <span className="font-semibold text-red-200">−{formatCurrencyCompact(Math.abs(Number(r.saldo) || 0))}</span>
          </Link>
        ))}
        {aperte.length > 3 && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} className="rounded px-2 py-1 text-xs font-medium text-white underline underline-offset-2 focus-visible:outline focus-visible:outline-2 max-sm:shrink-0">
            {expanded ? t("Mostra meno") : t("Vedi tutte le {n} commesse", { n: aperte.length })}
          </button>
        )}
      </div>
    </div>
  );
}
