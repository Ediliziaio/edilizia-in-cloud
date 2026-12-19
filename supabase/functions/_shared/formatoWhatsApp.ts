/**
 * Testi per WhatsApp (27/09/2026).
 *
 * I modelli scrivono in Markdown da web: **grassetto**, # titoli, [testo](link).
 * Su WhatsApp il grassetto è UN asterisco, i titoli non esistono e i link si
 * scrivono per intero: senza conversione gli asterischi doppi restano a vista
 * (primo messaggio vero del bot operativo al titolare di Demo Azienda 2).
 */

const cella = (riga: string) => riga.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
const eSeparatore = (riga: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(riga.trim());

/**
 * Le tabelle Markdown su WhatsApp escono come righe piene di barre (piano del
 * cantiere, 07/12/2026). Ogni riga diventa un punto: la prima colonna in testa,
 * le altre «Titolo: valore» separate da « · ».
 */
function tabelleInElenchi(testo: string): string {
  const righe = testo.split("\n");
  const out: string[] = [];
  for (let i = 0; i < righe.length; i++) {
    if (righe[i].trim().startsWith("|") && i + 1 < righe.length && eSeparatore(righe[i + 1])) {
      const titoli = cella(righe[i]);
      i += 2;
      for (; i < righe.length && righe[i].trim().startsWith("|"); i++) {
        const valori = cella(righe[i]);
        const altre = valori.slice(1).map((v, k) => (v && titoli[k + 1] ? `${titoli[k + 1]}: ${v}` : v)).filter(Boolean);
        out.push(`• ${valori[0] ?? ""}${altre.length ? ` — ${altre.join(" · ")}` : ""}`);
      }
      i--;
      continue;
    }
    out.push(righe[i]);
  }
  return out.join("\n");
}

/** Converte il Markdown del modello nella formattazione di WhatsApp. */
export function formatoWhatsApp(testo: string): string {
  return tabelleInElenchi(testo)
    // Titoli «# …»: una riga in grassetto WhatsApp (senza eventuali ** dentro).
    .replace(/^#{1,6}[ \t]+(.+?)[ \t]*$/gm, (_m, t: string) => `*${t.replace(/\*+/g, "").trim()}*`)
    // **grassetto** e __corsivo__ del Markdown → *grassetto* e _corsivo_.
    .replace(/\*\*([^*\n]+?)\*\*/g, "*$1*")
    .replace(/__([^_\n]+?)__/g, "_$1_")
    // [testo](https://…) → «testo: https://…» (WhatsApp mostra il link intero).
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1: $2")
    // Asterischi doppi rimasti spaiati.
    .replace(/\*\*/g, "")
    // Link in grassetto/corsivo (08/12/2026): su alcuni telefoni l'asterisco
    // finale entra nel link e la pagina non si apre. Il link resta nudo:
    // «*https://…*» → «https://…», «*Apri qui: https://…*» → «*Apri qui:* https://…».
    .replace(/([*_~])(https?:\/\/[^\s*~]+?)\1(?=[\s.,;:!?)]|$)/gm, "$2")
    .replace(/\*([^*\n]*?\S)[ \t]+(https?:\/\/[^\s*]+)\*/g, "*$1* $2")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * La riga con data e ora da dare al modello: senza, «questo mese» o
 * «prossime due settimane» non hanno un punto di partenza.
 */
export function adessoPerIlPrompt(adesso: Date): string {
  const giorno = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(adesso);
  const ora = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(adesso);
  return `OGGI: ${giorno}, ore ${ora} (ora italiana).`;
}

/**
 * I prossimi giorni già calcolati (07/12/2026): «entro venerdì» detto lunedì 7/12
 * è diventato «venerdì 12 dicembre», che era sabato. Il modello sbaglia i conti
 * del calendario: glieli diamo fatti, con la data da usare negli strumenti.
 */
export function prossimiGiorniPerIlPrompt(adesso: Date, giorni = 14): string {
  // Si parte dal mezzogiorno di oggi in Italia: niente giorni saltati col cambio d'ora.
  const oggi = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(adesso);
  const settimana = new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", weekday: "short" });
  const righe: string[] = [];
  for (let i = 0; i <= giorni; i++) {
    const d = new Date(Date.parse(`${oggi}T12:00:00Z`) + i * 86_400_000);
    const data = d.toISOString().slice(0, 10);
    righe.push(`${i === 0 ? "oggi " : i === 1 ? "domani " : ""}${settimana.format(d)} ${d.getUTCDate()}/${d.getUTCMonth() + 1} = ${data}`);
  }
  return `CALENDARIO (usa queste date, non calcolarle tu; «venerdì» = il primo venerdì dell'elenco): ${righe.join("; ")}.`;
}
