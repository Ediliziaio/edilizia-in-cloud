/**
 * Dashboard SMS con 4 KPI card, grafico trend 6 mesi e top 3 campagne.
 * Skeleton loader durante il caricamento.
 */
import { useSmsMarketingAccess } from "@/hooks/useSmsMarketingAccess";
import { useMemo } from "react";
import { MessageSquare, Send, CheckCircle2, Euro, Phone } from "lucide-react";
import { format, parseISO } from "date-fns";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useSmsDashboard } from "@/hooks/useSmsDashboard";
import { useSmsWallet } from "@/hooks/useSmsWallet";
import { useTelnyxSetup } from "@/hooks/useTelnyxSetup";
import { SmsStatsBadge } from "./SmsStatsBadge";
import { useT, dateFnsCampo, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

function formatMese(key: string): string {
  try {
    return format(parseISO(`${key}-01`), "MMM yyyy", { locale: dateFnsCampo() });
  } catch {
    return key;
  }
}

interface SmsDashboardProps {
  onRicarica?: () => void;
}

export function SmsDashboard({ onRicarica }: SmsDashboardProps) {
  const tr = useT();
  const access = useSmsMarketingAccess();
  const { dashboard, isLoading } = useSmsDashboard();
  const { wallet, creditiResidui, isSottoSoglia, isBlocco } = useSmsWallet();
  const { numero } = useTelnyxSetup();

  const chartData = useMemo(
    () => dashboard.trend.map((t) => ({ ...t, mese: formatMese(t.mese) })),
    [dashboard.trend]
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}><CardContent className="p-4 space-y-2">
              <Skeleton className="h-4 w-24" /><Skeleton className="h-8 w-20" />
            </CardContent></Card>
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  const kpis = [
    { label: tr("Campagne inviate"), value: dashboard.campagneInviate.toLocaleString(intlCampo()), icon: MessageSquare, color: "text-blue-600" },
    { label: tr("SMS inviati"), value: dashboard.smsTotali.toLocaleString(intlCampo()), icon: Send, color: "text-violet-600" },
    { label: tr("Tasso consegna"), value: `${dashboard.tassoConsegnaMedio.toFixed(1).replace(".", ",")}%`, icon: CheckCircle2, color: "text-emerald-600" },
    { label: tr("Costo totale"), value: new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(dashboard.costoTotale), icon: Euro, color: "text-orange-600" },
  ];

  // Telefono: il credito sta già in alto accanto al titolo; restano i quattro
  // numeri 2×2 (nome e cifra), le campagne migliori e il numero attivo.
  return (
    <div className="space-y-6 max-md:space-y-3">
      {/* Banner wallet */}
      {access.native && wallet && (
        <div className={`rounded-lg p-4 border max-md:hidden ${isBlocco() ? "bg-destructive/5 border-destructive/30" : isSottoSoglia() ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-bold tabular-nums">
                  {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(creditiResidui)}
                </span>
                <span className="text-sm text-muted-foreground">{tr("crediti disponibili")}</span>
              </div>
              {isBlocco() && <p className="text-xs text-destructive mt-0.5">{tr("Crediti esauriti — ricarica per sbloccare i nuovi invii")}</p>}
              {isSottoSoglia() && !isBlocco() && <p className="text-xs text-amber-700 mt-0.5">{tr("Crediti in esaurimento — ricarica presto")}</p>}
              <div className="mt-2 h-1.5 bg-white/60 rounded-full overflow-hidden max-w-xs">
                <div
                  className={`h-full rounded-full transition-all ${isBlocco() ? "bg-destructive" : isSottoSoglia() ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${Math.min(100, (creditiResidui / Math.max(wallet.totale_ricaricato, 50)) * 100)}%` }}
                />
              </div>
            </div>
            {onRicarica && (isSottoSoglia() || isBlocco()) && (
              <Button size="sm" onClick={onRicarica} variant={isBlocco() ? "destructive" : "outline"} className="shrink-0">
                + {tr("Ricarica")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-md:gap-2">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="p-4 max-md:px-2.5 max-md:py-2">
                <div className="flex items-center justify-between mb-2 max-md:mb-0.5">
                  <span className="text-xs text-muted-foreground font-medium uppercase tracking-wide max-md:truncate max-md:text-[11px] max-md:normal-case max-md:tracking-normal">{kpi.label}</span>
                  <Icon className={`h-4 w-4 max-md:hidden ${kpi.color}`} />
                </div>
                <div className="text-2xl font-bold tabular-nums max-md:text-base">{kpi.value}</div>
                <div className="text-xs text-muted-foreground mt-1 max-md:hidden">{tr("Mese corrente")}</div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid md:grid-cols-3 gap-4 max-md:gap-3">
        {/* Grafico trend */}
        <Card className="md:col-span-2 max-md:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{tr("Andamento ultimi 6 mesi")}</CardTitle>
          </CardHeader>
          <CardContent>
            {chartData.some((d) => d.invii > 0) ? (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="mese" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip formatter={(v: number) => v.toLocaleString(intlCampo())} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="invii" name={tr("Inviati")} stroke="#8b5cf6" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="consegnati" name={tr("Consegnati")} stroke="#10b981" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">
                {tr("Nessun dato disponibile per il grafico")}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top campagne */}
        <Card>
          <CardHeader className="pb-2 max-md:p-3 max-md:pb-1.5">
            <CardTitle className="text-sm font-medium">{tr("Top campagne")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-md:space-y-2 max-md:p-3 max-md:pt-0">
            {dashboard.topCampagne.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr("Nessuna campagna completata")}</p>
            ) : (
              dashboard.topCampagne.map((c) => (
                <div key={c.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">{c.nome}</span>
                    <SmsStatsBadge stato={c.stato} />
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {c.inviati > 0
                      ? tr("{valore}% consegnati", { valore: Math.round((c.consegnati / c.inviati) * 100) })
                      : tr("Nessun invio")
                    }
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Numero attivo */}
      {access.native && numero && (
        <Card>
          <CardContent className="p-4 max-md:px-3 max-md:py-2.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 max-md:hidden">
                <Phone className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{tr("Numero SMS attivo")}</p>
                <p className="text-base font-mono font-semibold">{numero.numero_display}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
