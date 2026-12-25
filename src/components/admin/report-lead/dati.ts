import { z } from "zod";

const testo = z.string().nullable();
const schemaAzienda = z.object({ id: z.string(), nome: testo, stato: testo, creata: z.string(), paga: z.boolean() });
const schemaPersona = z.object({
  id: z.string(), nome: testo, azienda: testo, telefono: testo, email: testo, fonte: testo, importata: z.boolean(), campagna: testo, arrivo: z.string(),
  trattativa: testo, stato: testo, pipeline: testo, passo: testo, nel_passo_dal: testo, primo_passo: z.boolean().nullable(),
  demo: z.boolean(), demo_il: testo, esito_demo: z.enum(["fatta", "futura", "assente", "da_segnare"]).nullable(),
  demo_id: testo, demo_stato: testo,
  cliente: schemaAzienda.extend({ gia_cliente: z.boolean() }).nullable(),
});
export const schemaReport = z.object({ dal: z.string(), al: z.string(), persone: z.array(schemaPersona), senza_contatto: z.array(schemaAzienda) });
export type Persona = z.infer<typeof schemaPersona>;
export type AziendaRegistrata = z.infer<typeof schemaAzienda>;
export type Report = z.infer<typeof schemaReport>;

export const periodi = { "30": "Ultimi 30 giorni", "90": "Ultimi 90 giorni", "365": "Ultimi 12 mesi", tutto: "Ultimi 24 mesi" } as const;
export type Periodo = keyof typeof periodi;
export const raggruppamenti = { provenienza: "Provenienza", campagna: "Campagna", percorso: "Percorso di vendita", mese: "Mese di arrivo" } as const;
export type Raggruppamento = keyof typeof raggruppamenti;

/** Le fonti sono scritte da moduli e funzioni diverse: qui diventano poche voci, in parole chiare. */
export function provenienza(fonte: string | null): string {
  const f = (fonte ?? "").trim().toLowerCase();
  if (!f) return "Non indicata";
  if (f === "demo" || f.startsWith("prenotazione")) return "Richiesta demo dal sito";
  if (f === "home_quick_modal") return "Riquadro in home page";
  if (f === "form" || f.startsWith("form_") || f.endsWith("_form")) return "Altri moduli del sito";
  if (f === "meta lead ads" || f === "facebook") return "Pubblicità Facebook e Instagram";
  if (f === "facebook messenger" || f === "instagram") return "Messaggi Facebook e Instagram";
  if (f === "outreach_email") return "Risposte alle email a freddo";
  if (f.startsWith("outreach_whatsapp")) return "Risposte ai WhatsApp a freddo";
  if (f === "lista_importata") return "Liste importate, registrate da sole";
  if (f.startsWith("accesso_")) return "Accesso senza azienda";
  if (f === "manuale" || f === "aedix_service_client") return "Inserite a mano";
  return (fonte ?? "").replace(/_+/g, " ").trim();
}

/** Ogni numero della tabella è un filtro sulle persone: il numero e l'elenco che si apre non possono divergere. */
export const misure = {
  persone: { nome: "Persone", filtro: () => true },
  ferme: { nome: "Ferme al primo passo", filtro: (p: Persona) => p.primo_passo === true && !p.demo && !p.cliente },
  demo: { nome: "Con demo", filtro: (p: Persona) => p.demo },
  esito: { nome: "Demo senza esito", filtro: (p: Persona) => p.esito_demo === "da_segnare" },
  prove: { nome: "Aziende registrate", filtro: (p: Persona) => !!p.cliente && !p.cliente.gia_cliente },
  clienti: { nome: "Clienti paganti", filtro: (p: Persona) => !!p.cliente && !p.cliente.gia_cliente && p.cliente.paga },
} satisfies Record<string, { nome: string; filtro: (p: Persona) => boolean }>;
export type Misura = keyof typeof misure;

const GIORNO = 86_400_000;
export function nelPeriodo<T>(righe: T[], quando: (r: T) => string, periodo: Periodo, al: string, indietro = 0): T[] {
  if (periodo === "tutto") {
    if (indietro) return [];
    // Come nel database: dal primo giorno del mese di 24 mesi fa, a oggi.
    const oggi = new Date(al);
    const inizio = Date.UTC(oggi.getUTCFullYear() - 2, oggi.getUTCMonth(), 1) - GIORNO;
    return righe.filter((r) => { const t = Date.parse(quando(r)); return t >= inizio && t <= oggi.getTime(); });
  }
  const durata = Number(periodo) * GIORNO;
  const fine = Date.parse(al) - indietro * durata;
  return righe.filter((r) => { const t = Date.parse(quando(r)); return t > fine - durata && t <= fine; });
}

/** Si confronta solo se i contatti cominciano prima del periodo precedente: altrimenti lo zero vorrebbe dire «non c'erano dati». */
export function confrontabile(persone: Persona[], periodo: Periodo, al: string): boolean {
  if (periodo === "tutto") return false;
  const inizio = Date.parse(al) - 2 * Number(periodo) * GIORNO;
  return persone.some((p) => Date.parse(p.arrivo) <= inizio);
}

const meseDi = (iso: string) => {
  const [anno, mese] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit" }).format(new Date(iso)).split("-");
  return anno + "-" + mese;
};
export const nomeMese = (chiave: string) => new Date(chiave + "-15T12:00:00Z").toLocaleDateString("it-IT", { month: "long", year: "numeric" });

export function gruppoDi(p: Persona, per: Raggruppamento): string {
  if (per === "mese") return meseDi(p.arrivo);
  if (per === "campagna") return p.campagna ?? "Senza campagna";
  if (per === "percorso") return p.pipeline ?? "Senza trattativa";
  return provenienza(p.fonte);
}

export interface Gruppo { chiave: string; nome: string; persone: Persona[]; prima: number }
export function raggruppa(persone: Persona[], prima: Persona[], per: Raggruppamento): Gruppo[] {
  const gruppi = new Map<string, Gruppo>();
  const prendi = (p: Persona) => {
    const chiave = gruppoDi(p, per);
    let g = gruppi.get(chiave);
    if (!g) gruppi.set(chiave, g = { chiave, nome: per === "mese" ? nomeMese(chiave) : chiave, persone: [], prima: 0 });
    return g;
  };
  for (const p of persone) prendi(p).persone.push(p);
  // Per mese il periodo prima è un'altra riga della stessa tabella, non un confronto.
  if (per !== "mese") for (const p of prima) prendi(p).prima++;
  return [...gruppi.values()].sort((a, b) => per === "mese" ? b.chiave.localeCompare(a.chiave)
    : b.persone.length - a.persone.length || b.prima - a.prima || a.nome.localeCompare(b.nome, "it"));
}

/** Il database dà ogni azienda a una persona sola: contare le persone è contare le aziende. */
export const quante = (persone: Persona[], misura: Misura) => persone.filter(misure[misura].filtro).length;

export const quota = (parte: number, tutto: number) => tutto ? (parte / tutto * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%" : "—";
export const numero = (v: number) => v.toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions);
/** Le date senza ora (la demo) sono già giorni italiani: non vanno spostate di fuso. */
export const giorno = (iso: string | null) => iso
  ? new Date(iso.length === 10 ? iso + "T12:00:00Z" : iso).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short", year: "numeric" }) : "—";

export function testoDemo(p: Persona): string {
  if (!p.esito_demo) return "—";
  const quando = p.demo_il ? " " + giorno(p.demo_il) : "";
  return { fatta: "Fatta" + quando, futura: "Fissata" + quando, assente: "Non presentata" + quando, da_segnare: "Senza esito" + quando }[p.esito_demo];
}
const stati: Record<string, string> = { active: "Attiva", trial: "In prova", expired: "Scaduta", free: "Gratuita", suspended: "Sospesa" };
export const statoAzienda = (a: AziendaRegistrata) => a.paga ? "Pagante" : stati[a.stato ?? ""] ?? a.stato ?? "—";
export const nomePersona = (p: Persona) => p.nome ?? p.azienda ?? p.email ?? p.telefono ?? "Senza nome";

export function cercaPersone(persone: Persona[], testoCercato: string): Persona[] {
  const t = testoCercato.trim().toLocaleLowerCase("it");
  return t ? persone.filter((p) => [p.nome, p.azienda, p.email, p.telefono, p.passo, p.cliente?.nome].some((v) => v?.toLocaleLowerCase("it").includes(t))) : persone;
}
