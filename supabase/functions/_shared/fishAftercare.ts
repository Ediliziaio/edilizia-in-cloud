import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { FishAssistanceCase } from "../../../shared/fish/assistance.ts";
import type { fishActionConsent } from "./fishActionConsent.ts";
import { sincronizzaCalendariEsterni } from "./appuntamentiPubblici.ts";
import { italianVoiceDate, italianVoiceTime } from "./fishItalianSpeech.ts";

type Turns = Parameters<typeof fishActionConsent>[0];
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
const yes =
  /^(?:si|confermo|va bene|proceda)(?:[, ]+(?:confermo|grazie|proceda|va bene|esatto|pure|certamente))*[.!]*$/;
function mentions(text: string, date: string, time: string) {
  const d = italianVoiceDate(date),
    h = italianVoiceTime(time);
  if (!d || !h) return false;
  const day = date.split("-").reverse().join("/");
  const when = [
    date,
    day,
    normalize(d),
    normalize(d).split(" ").slice(1).join(" "),
  ];
  const at = [time, normalize(h).replace(/^le /, "")];
  // Una corrispondenza parziale non basta: le dieci e mezza non sono le dieci.
  const dateMatches = when.some((value) =>
    (" " + text + " ").includes(" " + value + " "),
  );
  return (
    dateMatches &&
    at.some((value) =>
      ["alle ", "ore "].some((prefix) =>
        text.replace(/[?.!,]+$/, "").endsWith(prefix + value),
      ),
    )
  );
}
export function aftercareConfirmed(
  turns: Turns,
  params: Record<string, string>,
) {
  const [q, a] = turns
    .filter(
      (t) =>
        t.final !== false &&
        (!t.type || t.type === "message") &&
        ["agent", "assistant", "user"].includes(t.role),
    )
    .slice(-2);
  if (!q || !a || q.role === "user" || a.role !== "user") return false;
  const question = normalize(q.text ?? q.content ?? "");
  const answer = normalize(a.text ?? a.content ?? "");
  if (
    !yes.test(answer) ||
    !question.endsWith("?") ||
    question.split("?").length !== 2 ||
    /\b(non|oppure|anche se|o)\b/.test(question)
  )
    return false;
  const wa = /whats\s*app/.test(question);
  if (params.azione === "consenso")
    return (
      wa &&
      /conferm/.test(question) &&
      /promemoria/.test(question) &&
      /questo numero/.test(question) &&
      !/disattiv|revoc|annull|spost/.test(question)
    );
  if (params.azione === "revoca")
    return (
      wa &&
      /disattiv|revoc/.test(question) &&
      /promemoria/.test(question) &&
      !/annull|spost/.test(question)
    );
  if (
    wa ||
    !/appuntamento/.test(question) ||
    (params.azione === "annulla" &&
      !mentions(question, params.data_originale, params.ora_originale))
  )
    return false;
  if (params.azione === "annulla")
    return /annull|disdic/.test(question) && !/spost/.test(question);
  if (
    params.azione !== "sposta" ||
    !/spost/.test(question) ||
    /annull|disdic/.test(question)
  )
    return false;
  const parts = question.split(/\s+(?:al|a|per il)\s+/);
  return (
    parts.length === 2 &&
    mentions(parts[0], params.data_originale, params.ora_originale) &&
    mentions(parts[1], params.data, params.ora)
  );
}

export async function fishAftercare(
  db: SupabaseClient,
  current: FishAssistanceCase,
  phone: string,
  tool: string,
  p: Record<string, string>,
  turns: Turns,
  sync = sincronizzaCalendariEsterni,
) {
  const failed = {
    ok: false,
    risposta:
      "Operazione non confermata. Proponi la verifica con l’ufficio. Non creare un secondo appuntamento.",
  };
  if (!current.identity_verified_at || !current.customer_id || !phone)
    return failed;
  const common = {
    p_case: current.id,
    p_company: current.company_id,
    p_phone: phone,
  };
  const action = p.azione;
  if (tool === "avvisi_whatsapp") {
    if (
      !["consenso", "revoca"].includes(action) ||
      !aftercareConfirmed(turns, p)
    )
      return {
        ok: false,
        risposta:
          "Chiedi conferma separata per gli avvisi WhatsApp su questo numero.",
      };
    const { data, error } = await db.rpc("centralino_wa_consent", {
      ...common,
      p_allow: action === "consenso",
    });
    return !error && data === true
      ? {
          ok: true,
          risposta:
            action === "consenso"
              ? "Richiesta di avvisi registrata. Non dichiarare avvenuta la consegna."
              : "Avvisi di assistenza in attesa disattivati.",
        }
      : {
          ok: false,
          risposta:
            "Avvisi non confermati. Fai verificare il canale dall’ufficio.",
        };
  }
  if (
    tool !== "gestisci_prenotazione" ||
    !["verifica", "sposta", "annulla"].includes(action) ||
    !italianVoiceDate(p.data_originale) ||
    !italianVoiceTime(p.ora_originale)
  )
    return failed;
  if (action !== "verifica" && (!p.verifica || !aftercareConfirmed(turns, p)))
    return {
      ok: false,
      risposta:
        "Ripeti la verifica e chiedi un nuovo sì dopo aver riepilogato esattamente data e ora dell’operazione.",
    };
  const { data, error } = await db.rpc("centralino_manage_booking", {
    ...common,
    p_action: action,
    p_original: p.data_originale,
    p_time: p.ora_originale,
    p_nonce: action === "verifica" ? null : p.verifica,
    p_date: action !== "annulla" && p.data ? p.data : null,
    p_start: action === "sposta" ? p.ora : null,
  });
  if (error || !data) return failed;
  if (action === "verifica") {
    if (!data.verifica) return failed;
    const slot = Array.isArray(data.slot) ? data.slot : null;
    return {
      verifica: data.verifica,
      slot,
      risposta: slot
        ? slot.length
          ? "Proponi al massimo due orari tra quelli restituiti per la nuova data. Chiedi conferma di entrambi gli orari. Non leggere il codice."
          : "Nessun orario compatibile per il giorno scelto. L’appuntamento resta invariato. Chiedi un altro giorno e ripeti la verifica."
        : "Appuntamento individuato. Non leggere il codice. Per spostare ripeti verifica con la nuova data richiesta. Per annullare chiedi conferma.",
    };
  }
  if (data.ok !== true || !data.appointment) return failed;
  try {
    await sync(
      {
        azione: action === "sposta" ? "update-event" : "delete-event",
        appointmentId: data.appointment,
        companyId: current.company_id,
        userId: data.staff,
        strict: true,
      },
      db,
    );
  } catch {
    return {
      ok: true,
      risposta:
        "Modifica salvata in agenda. L’ufficio deve verificare la sincronizzazione esterna. Non ripetere.",
    };
  }
  return {
    ok: true,
    risposta:
      action === "sposta"
        ? "Appuntamento spostato. Il ticket resta aperto."
        : "Appuntamento disdetto. Il ticket resta aperto.",
  };
}
