// MP-FINAL — Riepilogo WhatsApp per il hub.
//
// 23/12/2026: quattro riquadri bassi su una riga, gli stessi di Centralino e Agenti AI. Gli errori hanno il
// loro riquadro solo quando ce ne sono, con la cifra accesa: a zero sarebbe un riquadro intero per dire niente.

import { AlertTriangle, Euro, MessageCircle, Smartphone, Sparkles, type LucideIcon } from "lucide-react";
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { Skeleton } from "@/components/ui/skeleton";
import { useWAMetrics } from "@/hooks/whatsapp/useWAMetrics";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export function WhatsAppStatsBar() {
  const t = useT();
  const { data: m, isLoading } = useWAMetrics();

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={t("Caricamento del riepilogo WhatsApp")}>
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[3.25rem] rounded-xl" />)}
      </div>
    );
  }

  if (!m) return null;

  // Spesa in euro con due decimali: «€ 0.0000» (quattro decimali, punto
  // all'inglese) sembrava un codice. Sotto il centesimo si dice «< 0,01 €».
  const spesa = m.total_spend_today > 0 && m.total_spend_today < 0.01
    ? "< 0,01 €"
    : m.total_spend_today.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const [dellAi, spesaDiOggi = "spesa di oggi"] = t("dell'AI · spesa di oggi").split("·").map((pezzo) => pezzo.trim());
  const ultimoGiorno = t("nelle ultime 24 ore");

  const riquadri: { icona: LucideIcon; valore: string | number; etichetta: string; arancio?: boolean; urgente?: boolean }[] = [
    { icona: Smartphone, valore: m.active_numbers, etichetta: m.active_numbers === 1 ? t("numero attivo") : t("numeri attivi") },
    { icona: MessageCircle, arancio: true, valore: m.messages_last_24h, etichetta: `${m.messages_last_24h === 1 ? t("messaggio") : t("messaggi")} ${ultimoGiorno}` },
    { icona: Sparkles, valore: m.tool_calls_last_24h, etichetta: `${m.tool_calls_last_24h === 1 ? t("azione") : t("azioni")} ${dellAi}` },
    { icona: Euro, arancio: true, valore: spesa, etichetta: spesaDiOggi },
    ...(m.errors_last_24h > 0
      ? [{ icona: AlertTriangle, arancio: true, urgente: true, valore: m.errors_last_24h, etichetta: `${m.errors_last_24h === 1 ? t("errore") : t("errori")} ${ultimoGiorno}` }]
      : []),
  ];

  return (
    <div role="region" aria-label={t("Riepilogo WhatsApp")} className={cn("grid grid-cols-2 gap-2", riquadri.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
      {riquadri.map(({ icona, valore, etichetta, arancio, urgente }) => (
        <div key={etichetta} className="eic-numero" data-colore={arancio ? "arancio" : undefined} data-cifra={urgente ? "urgente" : undefined}>
          <ContenutoNumero icon={icona} valore={valore} etichetta={etichetta} />
        </div>
      ))}
    </div>
  );
}
