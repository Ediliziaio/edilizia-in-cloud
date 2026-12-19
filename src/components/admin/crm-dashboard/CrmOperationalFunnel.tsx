/**
 * CrmOperationalFunnel — l'HERO operativo della dashboard: il flusso end-to-end
 * Contatti → Email inviate → Aperte → Risposte → Opportunità → Vinti, con la
 * conversione tra ogni step, barre animate (cascata) e contatori che salgono.
 *
 * Dati REALI via count diretti scoped a companyId; le tabelle outreach
 * (outreach_send_queue / outreach_replies) non sono nei tipi generati e possono
 * non essere ancora su prod → query cast + fail-open a 0 (step onesto, non finto).
 */
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { colloDiBottiglia, percentuale } from "@/lib/admin/dashboardCrm";
import { Send, Loader2, AlertTriangle } from "lucide-react";

const PHASE = {
  reach: "hsl(217 91% 60%)",
  engage: "hsl(43 96% 56%)",
  convert: "hsl(160 84% 39%)",
} as const;

interface FunnelData {
  contatti: number;
  /** null = dato non leggibile o mai misurato: non va mostrato come zero. */
  inviate: number | null;
  aperte: number | null;
  risposte: number | null;
  opportunita: number | null;
  vinti: number | null;
}

/**
 * FunnelShape — funnel orizzontale a segmenti affusolati (SVG puro).
 * Ogni segmento interpola l'altezza dello stadio verso il successivo con curve
 * cubiche (look organico), con un alone soft dietro, il conteggio sopra, la
 * pill % (sul primo stadio) al centro e l'etichetta sotto. Scala col viewBox.
 */
function FunnelShape({ stages, base }: { stages: { label: string; n: number | null; color: string }[]; base: number }) {
  const W = 720;
  const H = 118;
  const top = 30;
  const bottom = 88;
  const cy = (top + bottom) / 2;
  const maxHalf = (bottom - top) / 2;
  const n = stages.length;
  if (n === 0) return null;
  const segW = W / n;
  // Altezza normalizzata: √ comprime i salti grossi; minimo visibile anche a 0.
  const h = stages.map((s) => Math.max((s.n ?? 0) > 0 ? 0.14 : 0.05, Math.sqrt((s.n ?? 0) / base)));
  const yT = (v: number) => cy - v * maxHalf;
  const yB = (v: number) => cy + v * maxHalf;
  const seg = (i: number, scale = 1) => {
    const hl = Math.min(1, h[i] * scale);
    const hr = Math.min(1, (h[i + 1] ?? h[i]) * scale);
    const x0 = i * segW;
    const x1 = (i + 1) * segW;
    const dx = segW * 0.45;
    return [
      `M ${x0} ${yT(hl)}`,
      `C ${x0 + dx} ${yT(hl)}, ${x1 - dx} ${yT(hr)}, ${x1} ${yT(hr)}`,
      `L ${x1} ${yB(hr)}`,
      `C ${x1 - dx} ${yB(hr)}, ${x0 + dx} ${yB(hl)}, ${x0} ${yB(hl)} Z`,
    ].join(" ");
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto w-full min-w-[520px] max-w-3xl" role="img" aria-label="Funnel conversioni outreach">
      {stages.map((s, i) => {
        const cx = i * segW + segW / 2;
        return (
          <motion.g
            key={s.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: i * 0.09, ease: "easeOut" }}
          >
            <path d={seg(i, 1.22)} fill={s.color} opacity={0.16} />
            <path d={seg(i)} fill={s.color} opacity={0.92} />
            <text x={cx} y={20} textAnchor="middle" className="fill-foreground" fontSize="14" fontWeight={700}>
              {s.n == null ? "—" : s.n.toLocaleString("it-IT")}
            </text>
            <rect x={cx - 27} y={cy - 12} width={54} height={24} rx={12} fill="hsl(222 47% 11%)" />
            <text x={cx} y={cy + 4} textAnchor="middle" fill="#fff" fontSize="11" fontWeight={700}>
              {s.n == null ? "n.d." : percentuale(s.n / base)}
            </text>
            <text x={cx} y={H - 8} textAnchor="middle" className="fill-muted-foreground" fontSize="11">
              {s.label}
            </text>
          </motion.g>
        );
      })}
    </svg>
  );
}

export function CrmOperationalFunnel({ companyId }: { companyId: string }) {
  const q = useQuery({
    queryKey: ["crm-dash", "operational-funnel", companyId],
    staleTime: 60_000,
    queryFn: async (): Promise<FunnelData> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const cnt = (r: { count: number | null; error: unknown }) => (r.error ? null : r.count ?? 0);
      const [contatti, inviate, aperte, risposte, opp, won] = await Promise.all([
        supabase.from("marketing_contacts").select("id", { count: "exact", head: true }).eq("company_id", companyId),
        sb.from("outreach_send_queue").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "sent"),
        sb.from("outreach_send_queue").select("id", { count: "exact", head: true }).eq("company_id", companyId).not("opened_at", "is", null),
        // Senza le risposte automatiche (ferie, conferme di ricezione): non sono risposte ottenute.
        sb.from("outreach_replies").select("id", { count: "exact", head: true }).eq("company_id", companyId).or("intent.is.null,intent.neq.auto_reply"),
        // Tutte le opportunità non eliminate, non solo le aperte: le vinte ne sono
        // una parte, e solo così «opportunità → vinte» è una percentuale vera.
        supabase.from("marketing_opportunities").select("id", { count: "exact", head: true }).eq("company_id", companyId).is("deleted_at", null),
        supabase.from("marketing_opportunities").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "won").is("deleted_at", null),
      ]);
      if (contatti.error) throw contatti.error;
      return {
        contatti: contatti.count ?? 0,
        inviate: cnt(inviate),
        // Zero aperture in assoluto su email spedite vuol dire che non le misura
        // nessuno: prima diventava «collo di bottiglia: passa solo lo 0%».
        aperte: cnt(aperte) || null,
        risposte: cnt(risposte),
        opportunita: cnt(opp),
        vinti: cnt(won),
      };
    },
  });

  const d = q.data;
  // Colore = fase (legenda) con sfumatura progressiva dentro la fase, così il
  // funnel a segmenti resta leggibile e coerente con Raggiungere/Coinvolgere/Convertire.
  const stages = d
    ? [
        { key: "contatti", label: "Contatti", phase: "hsl(217 91% 62%)", n: d.contatti },
        { key: "inviate", label: "Email inviate", phase: "hsl(217 86% 52%)", n: d.inviate },
        { key: "aperte", label: "Aperte", phase: "hsl(217 78% 42%)", n: d.aperte },
        { key: "risposte", label: "Risposte", phase: "hsl(43 96% 50%)", n: d.risposte },
        { key: "opportunita", label: "Opportunità", phase: "hsl(160 84% 42%)", n: d.opportunita },
        { key: "vinti", label: "Vinte", phase: "hsl(160 84% 30%)", n: d.vinti },
      ]
    : [];
  const base = Math.max(1, stages[0]?.n ?? 1);
  const collo = colloDiBottiglia(stages);

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          Dal contatto al cliente
          <span className="text-xs font-normal text-muted-foreground">· da sempre, indipendente dal periodo</span>
          <span className="ml-auto hidden items-center gap-3 text-[11px] font-normal text-muted-foreground sm:flex">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: PHASE.reach }} /> Raggiungere</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: PHASE.engage }} /> Coinvolgere</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: PHASE.convert }} /> Convertire</span>
          </span>
        </div>

        {q.isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          </div>
        ) : q.isError ? (
          <p role="alert" className="py-10 text-center text-sm text-muted-foreground">Dati del funnel non disponibili. Usa «Aggiorna» in alto.</p>
        ) : (
          <>
            {/* Funnel a segmenti affusolati (SVG): altezza ∝ √(n/base), pill = % sul
                primo stadio, conteggio sopra, etichetta sotto. Curvatura cubica tra
                stadio e stadio + alone soft dietro ogni segmento. Dati reali. */}
            <div className="mt-3 overflow-x-auto">
              <FunnelShape stages={stages.map((s) => ({ label: s.label, n: s.n, color: s.phase }))} base={base} />
            </div>

            {collo && (
              <p className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300/60 p-2.5 text-[12px] dark:border-amber-800/60">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>
                  <strong>Dove si perde di più:</strong> da «{collo.da}» a «{collo.a}» ({percentuale(collo.quota)}).
                </span>
              </p>
            )}
            <p className="mt-2 text-[11px] text-muted-foreground">
              Percentuali sul totale dei contatti. Le opportunità arrivano anche da sito e campagne, non solo dalle email.
              {d?.aperte == null && " Le aperture delle email non vengono misurate."}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
