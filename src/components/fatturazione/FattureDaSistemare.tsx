/**
 * Le fatture ricevute con qualcosa che non torna, in un elenco solo (23/11/2026). Ogni riga porta al
 * riepilogo della fattura, dove ci sono le azioni: «Dividi bolla per bolla» (con la registrazione delle
 * bolle mancanti), «Dividi come le bolle», «Conferma le consegne», il confronto col listino.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ListChecks } from "lucide-react";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useIsMobile } from "@/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { riepilogoFatturaHref } from "@/lib/operazioni/operazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const db = supabase as unknown as {
  rpc(nome: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export interface FatturaDaSistemare {
  fattura_id: string;
  numero: string | null;
  data_fattura: string | null;
  fornitore: string | null;
  totale: number | null;
  bolle_citate: number;
  bolle_caricate: number;
  divisione_da_rifare: boolean;
}

type Filtro = "tutte" | "bolle" | "divisione";

export function FattureDaSistemare() {
  const t = useT();
  const companyId = useAuth().effectiveCompany?.id ?? null;
  const telefono = useIsMobile(640);
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const q = useQuery({
    queryKey: ["fatture-da-sistemare", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("fatture_da_sistemare", { p_company: companyId, p_limite: 500 });
      if (error) throw new Error(error.message);
      return (data ?? []) as FatturaDaSistemare[];
    },
  });
  if (q.isLoading) return <p role="status" className="text-sm text-muted-foreground">{t("Cerco le fatture da sistemare…")}</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">{t("Elenco non disponibile.")} <button type="button" className="underline" onClick={() => void q.refetch()}>{t("Riprova")}</button></p>;
  const tutte = q.data ?? [];
  if (tutte.length === 0) return <p className="text-sm text-emerald-700 dark:text-emerald-400">{t("Nessuna fattura da sistemare: bolle caricate e divisioni allineate.")}</p>;
  const conBolle = tutte.filter((f) => f.bolle_caricate < f.bolle_citate);
  const daRifare = tutte.filter((f) => f.divisione_da_rifare);
  const visibili = filtro === "bolle" ? conBolle : filtro === "divisione" ? daRifare : tutte;
  const voci = [
    { id: "tutte" as Filtro, label: t("Tutte"), n: tutte.length },
    { id: "bolle" as Filtro, label: t("Bolle da caricare"), n: conBolle.length, daFare: true },
    { id: "divisione" as Filtro, label: t("Divisione da rifare"), n: daRifare.length, daFare: true },
  ];
  return (
    <div className="space-y-3">
      {telefono ? (
        <KpiMobili voci={voci.map((v) => ({
          label: v.label, valore: v.n, attivo: filtro === v.id, onClick: () => setFiltro(v.id),
          tono: v.daFare && v.n > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]",
        }))} />
      ) : (
        <OperationalSummary compatto fascia label={t("Filtra le fatture da sistemare")} title={t("Riepilogo")} icon={ListChecks}
          destra={<OperationalHelp>{t("Fatture con bolle citate ma non caricate, o divise fra le commesse in modo diverso da come dicono le bolle. Apri la fattura per sistemarla.")}</OperationalHelp>}>
          {voci.map((v) => (
            <OperationalSummaryMetric key={v.id} label={v.label} value={v.n} tone={v.daFare ? "orange" : "blue"} active={filtro === v.id} onClick={() => setFiltro(v.id)} />
          ))}
        </OperationalSummary>
      )}
      <ul className="divide-y rounded-xl border bg-card" aria-label={t("Fatture da sistemare")}>
        {visibili.map((f) => {
          const mancanti = f.bolle_citate - f.bolle_caricate;
          return (
            <li key={f.fattura_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium">N. {f.numero ?? "—"} <span className="font-normal text-muted-foreground">· {f.data_fattura ? formatDateIt(f.data_fattura) : "—"} · {f.fornitore ?? t("Fornitore")}</span></p>
                <p className="flex flex-wrap gap-x-3 text-xs">
                  {mancanti > 0 && <span className="text-orange-700 dark:text-orange-300">{t(mancanti === 1 ? "{n} bolla su {tot} da caricare" : "{n} bolle su {tot} da caricare", { n: mancanti, tot: String(f.bolle_citate ?? "") })}</span>}
                  {f.divisione_da_rifare && <span className="text-orange-700 dark:text-orange-300">{t("Divisa fra le commesse diversamente dalle bolle")}</span>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {f.totale != null && <span className="tabular-nums text-muted-foreground">{formatCurrency(Number(f.totale))}</span>}
                <Link className="text-sm font-medium text-primary underline-offset-4 hover:underline" to={riepilogoFatturaHref(f.fattura_id)}>{t("Apri")}</Link>
              </div>
            </li>
          );
        })}
      </ul>
      {tutte.length >= 500 && <p className="text-xs text-muted-foreground">{t("Mostrate le 500 più recenti.")}</p>}
    </div>
  );
}
