import { SMS_DESTINATARIO_IN_FRASE, SMS_EVENTO_IN_FRASE, type SmsAutomationEvento, type SmsTipoDestinatario } from "@/types/sms";
import { durataAttesa } from "@/lib/automations/fraseAutomazione";

/** «Quando una fattura è scaduta, dopo 2 giorni, manda un SMS al cliente.» */
export function fraseRegolaSms(
  r: { trigger_evento: SmsAutomationEvento; delay_minuti: number; tipo_destinatario: SmsTipoDestinatario },
  t: (frase: string, valori?: Record<string, string | number>) => string,
) {
  const m = r.delay_minuti;
  const valori = { evento: t(SMS_EVENTO_IN_FRASE[r.trigger_evento] ?? "succede qualcosa"), chi: t(SMS_DESTINATARIO_IN_FRASE[r.tipo_destinatario]) };
  return r.delay_minuti > 0
    ? t("Quando {evento}, dopo {attesa}, manda un SMS {chi}.", { ...valori, attesa: durataAttesa({ delay_durata: m % 1440 === 0 ? m / 1440 : m % 60 === 0 ? m / 60 : m, delay_unita: m % 1440 === 0 ? "giorni" : m % 60 === 0 ? "ore" : "minuti" }, t) })
    : t("Quando {evento}, manda subito un SMS {chi}.", valori);
}
