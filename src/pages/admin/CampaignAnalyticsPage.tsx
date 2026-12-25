import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, BarChart3, Trophy } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCampaignDetail, type CampaignVariant } from "@/hooks/superadmin/useCampaigns";

// ─── Utilità ──────────────────────────────────────────────

/** Calcola la percentuale su sent_count, restituisce 0 se sent_count è 0 */
function calcolaPerc(contatore: number, inviati: number): number {
  if (inviati === 0) return 0;
  return Math.round((contatore / inviati) * 1000) / 10;
}

/** Il numero e la sua quota sugli inviati, su una riga. */
function conPerc(contatore: number, inviati: number) {
  return <>{contatore.toLocaleString("it-IT", { useGrouping: "always" })} <span className="text-xs text-muted-foreground">({calcolaPerc(contatore, inviati).toLocaleString("it-IT", { minimumFractionDigits: 1 })}%)</span></>;
}

// ─── Calcolo vincitore ─────────────────────────────────────

/**
 * Restituisce il nome della variante vincitrice se:
 * - differenza open_rate > 5%
 * - sent_count di entrambe > 100
 */
function calcolaVincitrice(varianti: CampaignVariant[]): string | null {
  const a = varianti.find(v => v.variant_name === "A");
  const b = varianti.find(v => v.variant_name === "B");

  if (!a || !b) return null;
  if (a.sent_count <= 100 || b.sent_count <= 100) return null;

  const openRateA = calcolaPerc(a.open_count, a.sent_count);
  const openRateB = calcolaPerc(b.open_count, b.sent_count);
  const diff = Math.abs(openRateA - openRateB);

  if (diff <= 5) return null;

  return openRateA > openRateB ? "A" : "B";
}

// ─── Pagina principale ─────────────────────────────────────

/** Pagina analytics per una singola campagna con confronto A/B */
export default function CampaignAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: campagna, isLoading } = useCampaignDetail(id ?? "");

  const torna = <Button variant="ghost" className={BOTTONE_SECONDARIO} onClick={() => navigate("/admin/campagne")}><ArrowLeft />Campagne</Button>;

  if (isLoading || !campagna) {
    return (
      <PaginaAzienda titolo="Analisi campagna" icona={BarChart3} azioni={torna}>
        {isLoading
          ? <div role="status" aria-label="Caricamento" className="space-y-3"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
          : <p className="text-sm text-muted-foreground">Campagna non trovata.</p>}
      </PaginaAzienda>
    );
  }

  const varianti = campagna.variants;
  const nomeVincitrice = calcolaVincitrice(varianti);

  // Prepara i dati per il grafico a barre comparativo
  const quota = (nome: string, campo: "open_count" | "click_count" | "conversion_count") => {
    const v = varianti.find((x) => x.variant_name === nome);
    return calcolaPerc(v?.[campo] ?? 0, v?.sent_count ?? 0);
  };
  const datiGrafico = ([["Aperture %", "open_count"], ["Clic %", "click_count"], ["Conversioni %", "conversion_count"]] as const)
    .map(([metrica, campo]) => ({ metrica, A: quota("A", campo), B: quota("B", campo) }));

  return (
    <PaginaAzienda titolo={campagna.name} icona={BarChart3}
      azioni={<>
        {nomeVincitrice && <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300"><Trophy aria-hidden="true" className="h-3.5 w-3.5" />Variante {nomeVincitrice} sta vincendo</span>}
        {torna}
      </>}>
      <Riquadro titolo="Metriche comparate per variante" pieno>
        {varianti.length === 0
          ? <p className="py-8 text-center text-sm text-muted-foreground">Nessuna variante disponibile per questa campagna.</p>
          : <ElencoTabella nome="Metriche per variante" righe={varianti} chiave={(v: CampaignVariant) => v.id} colonne={[
              { titolo: "Variante", cella: (v) => v.variant_name },
              { titolo: "Esito", cella: (v) => v.variant_name === nomeVincitrice ? <Stato tono="buono">Vincente</Stato> : "—", telefono: "destra" },
              { titolo: "Inviati", cella: (v) => v.sent_count.toLocaleString("it-IT", { useGrouping: "always" }), numero: true },
              { titolo: "Aperture", cella: (v) => conPerc(v.open_count, v.sent_count), numero: true },
              { titolo: "Clic", cella: (v) => conPerc(v.click_count, v.sent_count), numero: true },
              { titolo: "Conversioni", cella: (v) => conPerc(v.conversion_count, v.sent_count), numero: true },
              { titolo: "Disiscrizioni", cella: (v) => conPerc(v.unsubscribe_count, v.sent_count), numero: true },
            ]} />}
      </Riquadro>

      {varianti.length >= 2 && (
        <Riquadro titolo="Confronto visivo varianti A e B">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={datiGrafico} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
              <XAxis dataKey="metrica" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
              <Tooltip formatter={(value: number) => [`${value.toLocaleString("it-IT", { minimumFractionDigits: 1 })}%`]} contentStyle={{ borderRadius: "8px", fontSize: "12px" }} />
              <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
              <Bar dataKey="A" name="Variante A" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={60} />
              <Bar dataKey="B" name="Variante B" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={60} />
            </BarChart>
          </ResponsiveContainer>
        </Riquadro>
      )}
    </PaginaAzienda>
  );
}
