/**
 * LavorazioneLeadPanel — "lavorazione lead" del call center nel periodo:
 * chiamate a lead NUOVI (creati nel periodo) vs VECCHI (riattivazione), tasso di
 * risposta per gruppo, tempo medio al 1° contatto riuscito sui lead nuovi e
 * distribuzione delle chiamate per età del lead. Dati da get_callcenter_lead_handling.
 */
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import type { ComponentType } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PhoneCall, Sparkles, History, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LeadHandling } from "@/hooks/useCallCenterReport";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { testoPercento } from "@/lib/reporting/callCenterNumeri";

/** I tassi di risposta arrivano già calcolati dal database (`null` se non ci sono chiamate): qui solo «—» o «N%». */
function pct(n: number | null | undefined) {
  return testoPercento(n);
}
function num(n: number | null | undefined) {
  return (n ?? 0).toLocaleString(intlCampo());
}
function oreLabel(h: number | null | undefined) {
  if (h === null || h === undefined) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${Math.round(h / 24)} gg`;
}

function Stat({ icon: Icon, label, value, sub }: { icon: ComponentType<{ className?: string }>; label: string; value: string; sub?: string }) {
  return <Dato nome={label} valore={value} icona={Icon} nota={sub} spiega={sub} />;
}

export function LavorazioneLeadPanel({
  data,
  isLoading,
}: {
  data: LeadHandling | null | undefined;
  isLoading: boolean;
}) {
  const t = useT();
  if (isLoading) return <Skeleton className="h-56 w-full rounded-xl" />;

  if (!data || data.chiamate_totali === 0) {
    // Telefono: una riga sola, senza la spiegazione su come registrare le chiamate.
    return (
      <Card>
        <CardHeader className="max-sm:p-3 max-sm:pb-1">
          <CardTitle className="text-base flex items-center gap-2 max-sm:text-sm">
            <PhoneCall className="h-4 w-4 text-primary max-sm:hidden" /> {t("Lavorazione lead")}
          </CardTitle>
        </CardHeader>
        <CardContent className="max-sm:p-3 max-sm:pt-0">
          <p className="text-sm text-muted-foreground max-sm:text-[13px]">
            {t("Nessuna chiamata registrata nel periodo.")}
            <span className="max-sm:hidden">
              {" "}{t("Registra le chiamate dal contatto o dall'opportunità (\"Registra chiamata\") per popolare queste statistiche.")}
            </span>
          </p>
        </CardContent>
      </Card>
    );
  }

  const aging = [
    { label: t("0–7 gg"), v: data.chiamate_eta_0_7, color: "bg-emerald-500" },
    { label: t("8–30 gg"), v: data.chiamate_eta_8_30, color: "bg-sky-500" },
    { label: t("31–60 gg"), v: data.chiamate_eta_31_60, color: "bg-amber-500" },
    { label: t(">60 gg"), v: data.chiamate_eta_oltre_60, color: "bg-rose-500" },
  ];
  const agingMax = Math.max(...aging.map((a) => a.v), 1);

  return (
    <Card>
      <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
        <CardTitle className="text-base flex items-center gap-2 max-sm:text-sm">
          <PhoneCall className="h-4 w-4 text-primary max-sm:hidden" /> {t("Lavorazione lead")}
        </CardTitle>
        <p className="text-xs text-muted-foreground max-sm:hidden">
          {t("Chiamate del periodo per età del lead, tasso di risposta e velocità di primo contatto.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-5 max-sm:space-y-3 max-sm:p-3 max-sm:pt-0">
        <FasciaNumeri>
          <Stat
            icon={Sparkles}
            label={t("Chiamate a lead nuovi")}
            value={num(data.chiamate_nuovi)}
            sub={t("{n} lead · risposta {percentuale}", { n: num(data.lead_nuovi_chiamati), percentuale: pct(data.tasso_risposta_nuovi) })}
          />
          <Stat
            icon={History}
            label={t("Chiamate a lead vecchi")}
            value={num(data.chiamate_vecchi)}
            sub={t("{n} lead · risposta {percentuale}", { n: num(data.lead_vecchi_chiamati), percentuale: pct(data.tasso_risposta_vecchi) })}
          />
          <Stat
            icon={Clock}
            label={t("Tempo al 1° contatto (nuovi)")}
            value={oreLabel(data.tempo_medio_primo_contatto_ore)}
            sub={t("risposta totale {percentuale} · {n} chiamate", { percentuale: pct(data.tasso_risposta_totale), n: num(data.chiamate_totali) })}
          />
        </FasciaNumeri>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t("Chiamate per età del lead al momento della chiamata")}</p>
          <div className="space-y-1.5">
            {aging.map((a) => (
              <div key={a.label} className="flex items-center gap-2 text-xs">
                <span className="w-16 shrink-0 text-muted-foreground">{a.label}</span>
                <div className="h-2 flex-1 overflow-hidden rounded bg-muted">
                  <div className={cn("h-full rounded", a.color)} style={{ width: `${(a.v / agingMax) * 100}%` }} />
                </div>
                <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{a.v}</span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default LavorazioneLeadPanel;
