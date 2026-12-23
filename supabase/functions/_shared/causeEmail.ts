/**
 * Perché un'email non parte: un solo elenco per la pagina «Salute piattaforma»
 * e per l'avviso al titolare (ops-canarino, modo «guasti»). Modulo puro.
 */
export type CausaEmail =
  | "piano" | "account" | "credito-servizio" | "quota" | "chiave" | "dominio" | "limite" | "indirizzo" | "azienda-credito" | "altro";

/** Tanti guasti di fila, senza un invio riuscito dopo, bastano per dire che il servizio è fermo. */
export const GUASTI_DI_FILA = 5;
/** E devono durare: una raffica respinta in pochi minuti («troppi invii») non è un servizio fermo. */
export const GUASTI_PER_MINUTI = 30;

export const CAUSE: Record<CausaEmail, { nome: string; causa: string; rimedio: string }> = {
  piano: { nome: "Piano scaduto", causa: "Il piano del servizio email è scaduto.", rimedio: "Rinnova il piano nel pannello del servizio." },
  account: { nome: "Account sospeso", causa: "Il servizio email ha sospeso o bloccato l’account.", rimedio: "Apri il pannello del servizio e chiedi lo sblocco." },
  quota: { nome: "Invii del piano finiti", causa: "Sono finiti gli invii compresi nel piano.", rimedio: "Aspetta il rinnovo degli invii o passa a un piano più grande." },
  "credito-servizio": { nome: "Credito del servizio finito", causa: "Il credito del servizio email è finito.", rimedio: "Ricarica il credito nel pannello del servizio." },
  chiave: { nome: "Chiave rifiutata", causa: "Il servizio non accetta la chiave o la password di accesso.", rimedio: "Controlla la chiave nelle impostazioni email." },
  dominio: { nome: "Dominio non verificato", causa: "Il dominio del mittente non è verificato o non è permesso.", rimedio: "Verifica il dominio del mittente nel pannello del servizio." },
  limite: { nome: "Troppi invii insieme", causa: "Le email partono troppo in fretta per il servizio.", rimedio: "Aspetta: se continua, riduci la velocità di invio." },
  indirizzo: { nome: "Indirizzo sbagliato o bloccato", causa: "La casella del destinatario non esiste o è stata bloccata dopo un rifiuto.", rimedio: "Niente da fare sulla piattaforma: va corretto l’indirizzo." },
  "azienda-credito": { nome: "Azienda senza credito", causa: "L’azienda ha finito il credito per le email.", rimedio: "L’azienda deve ricaricare il credito email." },
  altro: { nome: "Altro errore", causa: "Il servizio ha rifiutato l’invio.", rimedio: "Apri la scheda Email e leggi il messaggio registrato." },
};

// L'ordine conta: «Insufficient credits» dell'azienda va riconosciuto prima del credito del servizio.
const REGOLE: Array<[CausaEmail, RegExp]> = [
  ["azienda-credito", /insufficient credits|deductemailcredits|crediti email insufficienti/i],
  ["indirizzo", /suppression list|nessun destinatario|mailbox (is )?full|(mailbox|user|recipient)[^.]{0,20}over quota|indirizzo email non valido|casella inesistente|invalid (e-?mail address|recipient|`?to`? )|(mailbox|user) (unavailable|unknown|not found|does not exist)|no such user|recipient address rejected|5\.1\.1\b/i],
  ["piano", /plan[_ ](has )?expired|subscription (has )?(expired|inactive)|renew your|piano scaduto/i],
  ["account", /account (is |has been |was |temporarily |permanently )*(suspended|disabled|blocked|deactivated|inactive)|account sospeso/i],
  ["credito-servizio", /maximum credits exceeded|not enough credit|out of credits?|no credits? left|insufficient (balance|funds)|payment required|credit balance/i],
  ["chiave", /api[ _-]?key|access denied|unauthorized|authentication (failed|unsuccessful|credentials invalid)|invalid (login|credentials)|username and password not accepted|\b535\b|\b401\b/i],
  ["dominio", /not verified|unverified|verify (a|your) domain|from e-?mail address.*not allowed|sender.*not (allowed|authori[sz]ed)|\b5\.7\.26\b/i],
  ["limite", /rate[ _-]?limit|too many (requests|messages|emails)|throttl/i],
  ["quota", /quota|(sending|daily|monthly|email) limit/i],
  ["limite", /\b429\b/i],
];

export function causaEmail(messaggio: string | null): CausaEmail {
  return REGOLE.find(([, regola]) => regola.test(messaggio ?? ""))?.[0] ?? "altro";
}

export const DELL_ACCOUNT = new Set<CausaEmail>(["piano", "account", "credito-servizio", "quota", "chiave"]);
/** Caselle delle singole aziende: una password sbagliata non ferma la piattaforma. */
export const CASELLE = new Set(["smtp", "gmail", "outlook"]);
export const eGuasto = (causa: CausaEmail) => causa !== "indirizzo" && causa !== "azienda-credito";

const SERVIZI: Record<string, { nome: string; url?: string }> = {
  elastic_email: { nome: "Elastic", url: "https://app.elasticemail.com/" },
  resend: { nome: "Resend", url: "https://resend.com/overview" },
  sendgrid: { nome: "SendGrid", url: "https://app.sendgrid.com/" },
  brevo: { nome: "Brevo", url: "https://app.brevo.com/" },
  mailgun: { nome: "Mailgun", url: "https://app.mailgun.com/" },
  smtp: { nome: "SMTP (caselle collegate)" },
  gmail: { nome: "Gmail" },
  outlook: { nome: "Outlook" },
  internal: { nome: "Invio interno" },
};
export const servizioEmail = (provider: string | null) =>
  provider ? SERVIZI[provider] ?? { nome: provider } : { nome: "Servizio non registrato" };

/** Il testo del servizio, senza indirizzi in chiaro: resta solo il dominio. */
export function messaggioEmail(messaggio: string | null) {
  const testo = messaggio?.trim() || "Nessun dettaglio registrato";
  const dalJson = /"(?:error|errore|message)"\s*:\s*"((?:[^"\\]|\\.)+)"/i.exec(testo)?.[1];
  return (dalJson ?? testo).replaceAll('\\"', '"').replace(/[^\s<>()"',;:=]+@([^\s<>()"',;:=]+)/g, "…@$1").slice(0, 400);
}

