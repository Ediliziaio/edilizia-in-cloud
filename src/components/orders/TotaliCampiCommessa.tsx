/**
 * I numeri dei campi propri della commessa, sopra l'elenco dei rapportini.
 * Da telefono i totali si vedono, perché si leggono soltanto.
 *
 * 28/11/2026 — «Esporta Excel» è uscito da questa riga: su una commessa senza campi propri la
 * riga esisteva solo per quel pulsante, e una barra intera per un pulsante non si vedeva.
 * Adesso è `EsportaRapportiniExcel`, in testa all'elenco accanto agli altri pulsanti (dal
 * 08/12 in un file suo, perché ha il pannellino delle colonne).
 *
 * 08/12/2026 (Lotto 6) — oltre al totale **sulla commessa**, che arriva da
 * `rapportini_campi_totali` e conta tutto quello che la persona può leggere, c'è il totale
 * **del periodo che si sta guardando**, calcolato sulle righe già in mano all'elenco: compare
 * solo quando un filtro è attivo, così i due numeri non si possono confondere, e non costa un
 * altro giro di rete. Le due strade contano allo stesso modo (rapportini mandati e approvati,
 * niente bozze né annullati): la regola sta scritta una volta in `totaliCampi`.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { valoreInTesto } from "../../../supabase/functions/_shared/moduliCantiere";
import { totaliCampi, type CampoElenco, type RigaConCampi } from "@/lib/campo/campiElenco";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTestoModulo } from "@/lib/campo/lingua/TestiModulo";

interface Totale { chiave: string; etichetta: string; tipo: string; unita: string | null; phase_id: string | null; fase_nome: string | null; approvati: number; da_approvare: number }

const quanto = (t: { chiave: string; etichetta: string; tipo: string; unita?: string | null }, n: number, tr: ReturnType<typeof useT>) => t.tipo === "boolean"
  ? tr("{n} sì", { n })
  : valoreInTesto({ chiave: t.chiave, etichetta: t.etichetta, tipo: "number", valore: Number(n), stampa: "mai", ...(t.unita ? { unita: t.unita } : {}) });

type RigaTotalizzabile = RigaConCampi & { stato?: string | null; annullato_at?: string | null };

interface Props {
  orderId: string;
  /** Le righe che si stanno guardando: con un filtro attivo diventano la riga «in questo periodo». */
  righe?: readonly RigaTotalizzabile[];
  campi?: readonly CampoElenco[];
  /** Vero se un filtro è attivo: senza filtri il periodo è la commessa e la riga non serve. */
  filtrato?: boolean;
  /** Come si chiama il periodo guardato («dicembre 2026», «con questi filtri»). */
  periodo?: string;
}

export function TotaliCampiCommessa({ orderId, righe = [], campi = [], filtrato = false, periodo }: Props) {
  const tr = useT();
  // L'etichetta arriva dai documenti (italiana): dentro l'area di cantiere si legge tradotta, in ufficio resta com'è.
  const testoModulo = useTestoModulo();
  const { data: totali = [] } = useQuery<Totale[]>({
    queryKey: ["rapportini-campi-totali", orderId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (f: string, a: unknown) => Promise<{ data: Totale[] | null; error: { code?: string } | null }>)(
        "rapportini_campi_totali", { p_order_id: orderId });
      if (error?.code === "PGRST202" || error?.code === "42883") return [];
      if (error) throw error;
      return data ?? [];
    },
  });

  const delPeriodo = useMemo(
    () => (filtrato ? totaliCampi(righe, campi) : []),
    [filtrato, righe, campi],
  );

  if (totali.length === 0 && delPeriodo.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-lg border bg-card px-3 py-2 text-sm">
      {totali.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {delPeriodo.length > 0 && <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{tr("Sulla commessa")}</span>}
          {totali.map((t) => (
            <div key={`${t.chiave}@${t.phase_id ?? ""}`} className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-muted-foreground">{testoModulo(t.etichetta)}{t.fase_nome ? ` · ${t.fase_nome}` : ""}</span>
              <span className="font-semibold tabular-nums">{quanto(t, Number(t.approvati), tr)}</span>
              {Number(t.da_approvare) > 0 && <span className="text-xs text-amber-700">{tr("{quanti} da approvare", { quanti: quanto(t, Number(t.da_approvare), tr) })}</span>}
            </div>
          ))}
        </div>
      )}
      {delPeriodo.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {periodo ? tr("In {periodo}", { periodo }) : tr("Con questi filtri")}
          </span>
          {delPeriodo.map((t) => (
            <div key={t.chiave} className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-muted-foreground">{testoModulo(t.etichetta)}</span>
              <span className="font-semibold tabular-nums">{quanto(t, t.totale, tr)}</span>
              <span className="text-xs text-muted-foreground">{tr("su {n} rapportini", { n: t.documenti })}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
