import type { FishLeadBooking } from "./fishSalesTools.ts";
import type { sincronizzaCalendariEsterni } from "./appuntamentiPubblici.ts";
import { italianVoiceDate, italianVoiceTime } from "./fishItalianSpeech.ts";
import {
  slotLiberiCalendario,
  prenotaSuCalendario,
} from "./calendarioPrenotazione.ts";
import {
  normalizzaData,
  normalizzaOra,
  suffissoTelefono,
  trovaContattoPerTelefono,
} from "./ediliziaCustomerTools.ts";
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
function preferred(slots: string[], params: Record<string, unknown>) {
  const part = String(params.fascia || "qualsiasi").toLowerCase();
  const after = String(params.dalle || "00:00");
  const until = String(params.entro || "23:59");
  if (
    !clock.test(after) ||
    !clock.test(until) ||
    after > until ||
    !["qualsiasi", "mattina", "pomeriggio", "sera"].includes(part)
  )
    return null;
  return [...new Set(slots)]
    .sort()
    .filter(
      (t) =>
        clock.test(t) &&
        t >= after &&
        t <= until &&
        (part === "qualsiasi" ||
          (part === "mattina"
            ? t < "12:00"
            : part === "pomeriggio"
              ? t >= "12:00" && t < "18:00"
              : t >= "18:00")),
    );
}
function proposal(date: string, slots: string[]) {
  const choices = slots.slice(0, 2);
  return {
    data: date,
    slot: slots,
    giorno_pronuncia: italianVoiceDate(date),
    orari_pronuncia: choices.map(italianVoiceTime),
    risposta: `Per ${italianVoiceDate(date)} posso proporre ${choices.map(italianVoiceTime).join(" oppure ")}. Quale orario preferisce?`,
  };
}
/** Uses the existing calendar rules, owner, external busy slots and atomic booking RPC. */
export async function fishCalendarTool(
  db: any,
  companyId: string,
  calendarId: string,
  phone: string,
  name: string,
  params: Record<string, unknown>,
  assistance?: { caseId: string; phone: string },
  effects?: {
    syncCalendar?: typeof sincronizzaCalendariEsterni;
    leadBooking?: FishLeadBooking;
  },
) {
  const rawDate = String(params.data || "").trim();
  const date = normalizzaData(rawDate);
  if (
    !date ||
    !/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})$/.test(rawDate) ||
    !italianVoiceDate(date)
  )
    return {
      creato: false,
      risposta: "Mi indica una data valida, con giorno, mese e anno?",
    };
  async function search(start: string, days: number, exclude?: string) {
    if (!preferred([], params))
      return {
        creato: false,
        risposta:
          "Mi precisa la fascia oraria desiderata e gli orari di inizio e fine?",
      };
    for (let i = 0; i < days; i++) {
      const day = new Date(Date.parse(start + "T12:00:00Z") + i * 86400000)
        .toISOString()
        .slice(0, 10);
      let result;
      try {
        result = await slotLiberiCalendario(db, calendarId, day, { companyId });
      } catch {
        return {
          creato: false,
          calendario_indisponibile: true,
          risposta:
            "Non riesco a verificare l’agenda. Posso raccogliere una richiesta di richiamo.",
        };
      }
      if (!result?.calendario)
        return {
          creato: false,
          calendario_indisponibile: true,
          risposta:
            "Il calendario dell’azienda non è disponibile. Posso raccogliere una richiesta di richiamo.",
        };
      const slots = preferred(
        result.slot.filter((t) => i !== 0 || t !== exclude),
        params,
      )!;
      if (slots.length) return { trovato: true, ...proposal(day, slots) };
    }
    return {
      trovato: false,
      slot: [] as string[],
      risposta:
        "Non ho trovato disponibilità nella fascia richiesta. Preferisce cambiare orario, verificare i prossimi giorni o essere richiamato?",
    };
  }
  if (name === "disponibilita")
    return search(date, params.prossimi_giorni === "si" ? 5 : 1);
  const rawTime = String(params.ora || "").trim();
  const time = normalizzaOra(rawTime);
  if (!time || !/^\d{1,2}(?:[:.]\d{2})?$/.test(rawTime) || !clock.test(time))
    return {
      creato: false,
      risposta: "Mi conferma l’orario scelto, oltre al giorno?",
    };
  if (!preferred([time], params)?.length)
    return {
      creato: false,
      risposta:
        "L’orario non corrisponde alla fascia richiesta. Verifica le preferenze e chiedi una nuova conferma.",
    };
  const linked = effects?.leadBooking;
  const contactId =
    linked?.contactId ??
    (
      await trovaContattoPerTelefono(
        db,
        companyId,
        suffissoTelefono(phone),
        phone,
      )
    )?.id ??
    null;
  const booked = await prenotaSuCalendario(db, {
    calendarId,
    companyId,
    dataIso: date,
    ora: time,
    contactId,
    opportunityId: linked?.opportunityId ?? null,
    requestKey: linked?.requestKey,
    titolo: `${String(params.motivo || "Sopralluogo").slice(0, 200)}${params.nome ? ` — ${String(params.nome).slice(0, 120)}` : ""}`,
    descrizione: `Richiesta confermata durante la chiamata Fish. Recapito: ${phone}${params.indirizzo ? `\nIndirizzo dichiarato e confermato: ${String(params.indirizzo).slice(0, 400)}` : ""}`,
    tipo: "agente_ai",
    assistance,
    syncCalendar: effects?.syncCalendar,
  });
  if (booked.ok === false && booked.motivo === "non_libero") {
    const alternatives = await search(date, 1, time);
    return {
      ...alternatives,
      creato: false,
      conflitto: true,
      risposta: `L’appuntamento non è confermato. L’orario scelto non è più libero. ${alternatives.risposta} Prima di prenotare chiedi una nuova conferma di giorno e ora.`,
    };
  }
  return booked.ok === true
    ? {
        giorno_pronuncia: italianVoiceDate(booked.dataIso),
        ora_pronuncia: italianVoiceTime(booked.ora),
        creato: true,
        appointment_id: booked.appointmentId,
        risposta: `Appuntamento confermato per ${booked.quando}.`,
      }
    : {
        creato: false,
        risposta: `L’appuntamento non è confermato. ${booked.messaggio} Possiamo controllare un altro orario.`,
      };
}
