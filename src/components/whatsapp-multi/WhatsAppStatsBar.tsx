// MP-FINAL — Riepilogo WhatsApp per il hub.
//
// 23/12/2026: quattro numeri in fascia. Gli errori hanno la loro voce solo quando ce ne sono, con la cifra accesa.

import { AlertTriangle, Euro, MessageCircle, Smartphone, Sparkles, type LucideIcon } from "lucide-react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useWAMetrics } from "@/hooks/whatsapp/useWAMetrics";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function WhatsAppStatsBar() {
  const t = useT();
  const { data: m, isLoading } = useWAMetrics();

  if (isLoading) {
    return (
      <FasciaNumeri label={t("Caricamento del riepilogo WhatsApp")}>
        {[t("numeri attivi"), t("messaggi"), t("azioni"), t("dell'AI · spesa di oggi").split("·").pop()!.trim()].map((nome) => <Dato key={nome} nome={nome} valore={null} inAttesa />)}
      </FasciaNumeri>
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

  const riquadri: { icona: LucideIcon; valore: string | number; etichetta: string; urgente?: boolean }[] = [
    { icona: Smartphone, valore: m.active_numbers, etichetta: m.active_numbers === 1 ? t("numero attivo") : t("numeri attivi") },
    { icona: MessageCircle, valore: m.messages_last_24h, etichetta: `${m.messages_last_24h === 1 ? t("messaggio") : t("messaggi")} ${ultimoGiorno}` },
    { icona: Sparkles, valore: m.tool_calls_last_24h, etichetta: `${m.tool_calls_last_24h === 1 ? t("azione") : t("azioni")} ${dellAi}` },
    { icona: Euro, valore: spesa, etichetta: spesaDiOggi },
    ...(m.errors_last_24h > 0
      ? [{ icona: AlertTriangle, urgente: true, valore: m.errors_last_24h, etichetta: `${m.errors_last_24h === 1 ? t("errore") : t("errori")} ${ultimoGiorno}` }]
      : []),
  ];

  return (
    <FasciaNumeri label={t("Riepilogo WhatsApp")}>
      {riquadri.map(({ icona, valore, etichetta, urgente }) => <Dato key={etichetta} nome={etichetta} valore={valore} icona={icona} tono={urgente ? "fare" : undefined} />)}
    </FasciaNumeri>
  );
}
