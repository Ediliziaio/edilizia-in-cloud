/**
 * Connettore assistente AI (Claude · ChatGPT).
 *
 * Un'azienda collega il proprio gestionale a Claude o a ChatGPT: l'assistente
 * parla direttamente con i dati della SUA azienda tramite il server MCP nativo
 * (edge function platform-mcp). La chiave creata qui è già limitata all'azienda
 * (api_keys.company_id), quindi l'ambito è forzato dal server, non dal client.
 *
 * Tre livelli:
 * - «consulente»: legge ed estrae (contatti, opportunità, attività, commesse,
 *   statistiche) — non cambia niente;
 * - «proponi»: vede e prepara ogni azione di scrittura, ma non la esegue —
 *   finisce in una coda («Da approvare») ed esegue una sola volta quando un
 *   amministratore clicca Approva. Per un agente non presidiato (automazioni
 *   senza supervisione diretta): le stesse capacità di "operativo", senza il
 *   rischio di un'azione partita da sola.
 * - «operativo»: in più agisce (crea contatti/opportunità/attività/commesse,
 *   listino, proposte d'ordine). Gli invii veri solo con l'opt-in separato.
 *
 * Client: con una CHIAVE nell'header si collegano Claude Code e Claude Desktop
 * (config con mcp-remote). Con l'ACCESSO OAuth (live dal 27/09/2026: pagina
 * /oauth/consent, registrazione dinamica dei client) si collegano claude.ai —
 * sito, app desktop e telefono — e ChatGPT, che accetta solo OAuth (connettore
 * personalizzato in Modalità sviluppatore). Con l'OAuth azienda e livello si
 * scelgono nella pagina di consenso, non qui.
 *
 * Gli scope corrispondono uno a uno a quelli che gli strumenti del server
 * controllano (vedi supabase/functions/platform-mcp/index.ts).
 */
import { MCP_ENDPOINT, claudeCodeCommand, claudeDesktopConfig } from "@/lib/platformApi";

export type LivelloConnettore = "consulente" | "proponi" | "operativo";

const SCOPE_LETTURA = [
  "contacts:read",
  "opportunities:read",
  "tasks:read",
  "orders:read",
  "products:read",
  "quotes:read",
  "warehouse:read",
  "hr:read",
  "safety:read",
  "email:read",
  "appointments:read",
  "stats:read",
] as const;

const SCOPE_AZIONI = [
  "quotes:write",
  "contacts:write",
  "opportunities:write",
  "tasks:write",
  "orders:write",
  "products:write",
  "warehouse:write",
  "hr:write",
  "appointments:write",
] as const;

// Invii reali e strumenti a pagamento: solo se l'azienda lo attiva
// esplicitamente (spento di serie anche nel livello operativo).
const SCOPE_SENSIBILI = [
  "actions:sensitive",
  "email:send",
] as const;

/** Le chiavi non hanno una coda di approvazione. Proponi richiede OAuth. */
export function scopePerLivello(livello: LivelloConnettore, includiSensibili = false): string[] {
  if (livello === "consulente") return [...SCOPE_LETTURA];
  if (livello !== "operativo") throw new Error("Per proporre azioni da approvare usa il collegamento OAuth.");
  return [...SCOPE_LETTURA, ...SCOPE_AZIONI, ...(includiSensibili ? SCOPE_SENSIBILI : [])];
}

export const LIVELLI: { id: LivelloConnettore; titolo: string; descrizione: string; esempi: string[] }[] = [
  {
    id: "consulente",
    titolo: "Consulente (sola lettura)",
    descrizione: "Fa domande sui tuoi dati e li estrae, senza cambiare niente.",
    esempi: [
      "Quanti preventivi aperti ho questo mese?",
      "Elenca le commesse in ritardo e il loro margine",
      "Chi sono i contatti che non sento da 30 giorni?",
    ],
  },
  {
    id: "proponi",
    titolo: "Propone (serve un altro amministratore)",
    descrizione: "Le azioni delegabili attendono un altro amministratore in «Da approvare». Per le operazioni personali serve il livello Operativo.",
    esempi: [
      "Propone un contatto per Mario Rossi: resta in attesa fino all’approvazione",
      "Prepara un'opportunità da 12.000 € da aprire con un clic",
      "Mette in coda l'aggiunta a listino di «Piastrella gres» a 28 €/mq",
    ],
  },
  {
    id: "operativo",
    titolo: "Operativo (lettura + azioni)",
    descrizione: "Oltre a leggere: crea contatti, opportunità, attività e commesse, carica voci di listino e prepara proposte d'ordine.",
    esempi: [
      "Crea un contatto per Mario Rossi e un'opportunità da 12.000 €",
      "Apri una commessa «Ristrutturazione via Roma 5» da 45.000 €",
      "Aggiungi al listino prodotti «Piastrella gres» a 28 €/mq",
    ],
  },
];

/** Ambito di un collegamento OAuth: un'azienda o l'area superadmin. */
export type AmbitoConnettore = "azienda" | "piattaforma";

/** I livelli spiegati per l'area superadmin (stessi id, poteri diversi). */
export const LIVELLI_SUPERADMIN: { id: LivelloConnettore; titolo: string; descrizione: string; esempi: string[] }[] = [
  {
    id: "consulente",
    titolo: "Consulente (sola lettura)",
    descrizione: "Statistiche, MRR, insoluti, aziende, piani, salute della piattaforma, CRM e gestionale delle aziende. Non cambia niente.",
    esempi: ["Com'è andato l'MRR negli ultimi 6 mesi?", "Quali aziende in prova scadono questa settimana?"],
  },
  {
    id: "proponi",
    titolo: "Propone (serve un altro amministratore)",
    descrizione: "Le azioni delegabili attendono un altro Superadmin in «Da approvare». Non puoi approvare le proposte del tuo collegamento.",
    esempi: ["Propone di prorogare di 14 giorni la prova di Demo Azienda: resta in attesa", "Mette in coda la creazione dell'azienda Rossi Serramenti"],
  },
  {
    id: "operativo",
    titolo: "Operativo (lettura + azioni)",
    descrizione: "In più crea aziende, cambia stato, prova e piano, regala piani, aggiunge crediti e lavora nel CRM. Ogni azione chiede conferma.",
    esempi: ["Crea l'azienda Rossi Serramenti con piano Pro", "Proroga di 14 giorni la prova di Demo Azienda"],
  },
];

/** L'endpoint del server MCP: lo stesso per tutti i client. */
export { MCP_ENDPOINT };

/** Comando per Claude Code. */
export function comandoClaudeCode(chiave: string): string {
  return claudeCodeCommand(chiave);
}

/** Config JSON per Claude Desktop (Impostazioni → Sviluppatore → MCP). */
export function configClaudeDesktop(chiave: string): string {
  return claudeDesktopConfig(chiave);
}

/** Le card di Integrazioni. */
export type AssistenteAi = "claude" | "chatgpt" | "gemini";

/**
 * Gemini accetta server MCP esterni («Custom apps») solo negli Stati Uniti, con account Google personale e in
 * inglese (support.google.com/gemini/answer/17209137, letto il 22/12/2026). Finché è così la card non si mostra ai
 * clienti, tranne a chi ha già un collegamento. Quando Google apre l'Italia: `true`, e via la frase sui limiti.
 */
export const GEMINI_APERTO_IN_ITALIA = false;

/**
 * A quale card appartiene un collegamento OAuth, dal nome che il client si è
 * registrato. Un nome sconosciuto non dimostra un collegamento con Claude.
 */
export function assistenteDelClient(clientName: string | null | undefined): AssistenteAi | null {
  const n = (clientName ?? "").toLowerCase();
  if (n.includes("chatgpt") || n.includes("openai")) return "chatgpt";
  if (/\bgemini\b|^google\b/.test(n)) return "gemini";
  return n.includes("claude") || n.includes("anthropic") ? "claude" : null;
}

export function statoCollegamentoAi(
  assistente: AssistenteAi,
  grants: { client_name: string | null; last_used_at: string | null }[],
  keys: { name: string; is_active: boolean; expires_at: string | null; last_used_at?: string | null }[],
  now = Date.now(),
): { status: "connected" | "warning" | "disconnected"; detail: string | null } {
  const propri = grants.filter(g => assistenteDelClient(g.client_name) === assistente);
  // Le chiavi (Claude Code e Desktop) valgono solo per la card Claude. Anche il
  // loro ultimo utilizzo prova che il collegamento funziona: prima contava solo
  // quello dei consensi OAuth, e una chiave usata ogni giorno restava «da sistemare».
  const chiaviClaude = assistente === "claude"
    ? keys.filter(k => chiaveAssistenteAttiva(k, now))
    : [];
  const usati = [...propri, ...chiaviClaude]
    .map(g => Date.parse(g.last_used_at ?? ""))
    .filter(t => Number.isFinite(t) && t <= now);
  const ultimo = usati.length ? Math.max(...usati) : null;
  if (ultimo !== null) return {
    status: now - ultimo < 30 * 86400000 ? "connected" : "warning",
    detail: `Ultimo utilizzo ${new Date(ultimo).toLocaleDateString("it-IT")}`,
  };
  if (propri.length || chiaviClaude.length) return {
    status: "warning",
    detail: chiaviClaude.length && !propri.length
      ? "Chiave mai usata · revocala se non serve"
      : "Configurato · mai usato",
  };
  return { status: "disconnected", detail: null };
}

/** Una chiave API dell'assistente Claude ancora valida (attiva, non scaduta). */
export function chiaveAssistenteAttiva(
  k: { name: string; is_active: boolean; expires_at: string | null },
  now = Date.now(),
): boolean {
  return k.is_active && (!k.expires_at || Date.parse(k.expires_at) > now) && /claude|assistente ai/i.test(k.name);
}

/** Claude sito, app e telefono: connettore personalizzato con accesso, nessuna chiave. */
export const PASSI_CLAUDE_CONNETTORE: string[] = [
  "Su claude.ai apri Impostazioni → Connettori → «Aggiungi connettore personalizzato». Nei piani Team ed Enterprise lo aggiunge il proprietario, da Impostazioni organizzazione → Connettori.",
  "Dagli un nome (per esempio «Edilizia in Cloud») e incolla l'URL qui sotto.",
  "Premi «Connetti»: si apre Edilizia in Cloud, entri con il tuo account e scegli azienda e livello.",
  "Fatto: il connettore vale anche nell'app Claude sul telefono e in Claude Desktop.",
];

/** Collegamento personale da ChatGPT. */
export const PASSI_CHATGPT: string[] = [
  "Su chatgpt.com apri Plugin → Aggiungi → Aggiungi un server MCP personalizzato. Se vedi il menu Connettori, verifica la Modalità sviluppatore nelle impostazioni avanzate.",
  "Inserisci il nome «Edilizia in Cloud», incolla l’URL qui sotto e scegli OAuth.",
  "Verifica l’indirizzo del server, scegli «Crea come plugin» e poi «Connetti».",
  "In Edilizia in Cloud controlla azienda e livello. Lascia disattivati gli invii se vuoi solo preparare i messaggi.",
  "Apri il plugin e scegli «Prova in chat».",
];

/**
 * Disponibilità e autorizzazioni dipendono dal piano e dall'area di lavoro.
 */
export const NOTA_PIANI_CHATGPT =
  "Verifica nelle impostazioni del tuo piano la disponibilità della Modalità sviluppatore e delle app personalizzate. L'amministratore dell'area di lavoro può limitarne creazione e azioni. Piani, menu e dispositivi supportati possono cambiare.";
