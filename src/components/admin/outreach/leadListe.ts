import { classifyEmail } from "../../../../supabase/functions/_shared/email-quality";
import { numeroWhatsAppOperativo } from "../../../../supabase/functions/_shared/telefonoE164";
import { separaCitazione } from "./postaViste";

/** Logica pura di «Lead & Liste»: nomi dei tag, lettura dei file, note delle chiamate. */

// ── Liste ───────────────────────────────────────────────────────────────────

/** «dip:0-9» → «Dipendenti 0-9»: i tag di servizio letti da una persona. */
export function etichettaTag(tag: string): string {
  const m = /^(dip|fatt):(.+)$/.exec(tag);
  if (m) return `${m[1] === "dip" ? "Dipendenti" : "Fatturato"} ${m[2].replace(/M$/, " Mln €")}`;
  const testo = tag.replace(/[_-]+/g, " ").trim();
  return testo ? testo[0].toUpperCase() + testo.slice(1) : tag;
}

/** La rubrica aperta già filtrata sulla lista: Contatti legge il filtro da `filtri`, non da `tag`. */
export function linkRubricaTag(tag: string): string {
  return `/admin/marketing/contatti?filtri=${encodeURIComponent(JSON.stringify([[{ c: "tags", o: "is", v: tag }]]))}`;
}

// ── Importazione ────────────────────────────────────────────────────────────

export type CampoLead = "first_name" | "last_name" | "email" | "phone" | "company_name" | "notes" | "city" | "province" | "website" | "vat_number";
export type Mappa = Partial<Record<CampoLead, string>>;
export type RigaFile = Record<string, string>;

const NOMI_COLONNA: [CampoLead, string[]][] = [
  ["company_name", ["ragione sociale", "nome azienda", "nome impresa", "company name", "denominazione", "azienda", "impresa", "ditta", "societa", "company", "business"]],
  ["vat_number", ["partita iva", "p iva", "piva", "vat number", "vat"]],
  ["email", ["indirizzo email", "e mail", "email", "mail", "posta elettronica"]],
  ["phone", ["numero di telefono", "telefono", "cellulare", "phone", "mobile", "tel", "cell"]],
  ["website", ["sito web", "sito internet", "sito", "website", "web", "url"]],
  ["last_name", ["cognome", "last name", "lastname", "surname"]],
  ["first_name", ["nome e cognome", "nome cognome", "nome referente", "first name", "firstname", "nome", "referente", "name"]],
  ["province", ["provincia", "province", "prov", "sigla"]],
  ["city", ["citta", "comune", "localita", "city"]],
  ["notes", ["note", "notes", "commento", "comment", "descrizione", "messaggio"]],
];

const parole = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Abbina le colonne per parole intere, ogni colonna una volta sola: cercando un
 * pezzo di testo, «Cognome» conteneva «nome» e diventava il nome.
 */
export function abbinaColonne(intestazioni: string[]): Mappa {
  const mappa: Mappa = {};
  const usate = new Set<string>();
  const prove: [CampoLead, string][] = NOMI_COLONNA.flatMap(([campo, nomi]) => nomi.map((n): [CampoLead, string] => [campo, n]));
  const prendi = (campo: CampoLead, va: (h: string) => boolean) => {
    if (mappa[campo]) return;
    const h = intestazioni.find((x) => !usate.has(x) && va(parole(x)));
    if (h) { mappa[campo] = h; usate.add(h); }
  };
  for (const [campo, nome] of prove) prendi(campo, (h) => h === nome);
  // Il nome più lungo prima: «Nome azienda principale» è l'azienda, non il nome.
  for (const [campo, nome] of [...prove].sort((a, b) => b[1].length - a[1].length)) {
    prendi(campo, (h) => ` ${h} `.includes(` ${nome} `) && !(campo === "email" && / pec /.test(` ${h} `)));
  }
  return mappa;
}

/** I CSV salvati da Excel in Italia sono spesso in windows-1252: in UTF-8 gli accenti si rompono. */
export function decodificaTesto(dati: ArrayBuffer): string {
  const utf8 = new TextDecoder("utf-8").decode(dati);
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(dati) : utf8;
}

/** «333/1112223» e «0342 510637 - 333 1234567»: il primo numero buono della cella. */
export function telefonoDaCella(cella: string): string | null {
  for (const pezzo of [cella, ...cella.split(/[;,|]|\s[-/]\s/)]) {
    const n = numeroWhatsAppOperativo(pezzo.replace(/\//g, " "));
    if (n) return n;
  }
  return null;
}

export type ContattoDaImportare = Record<Exclude<CampoLead, "email" | "phone" | "first_name">, string | null>
  & { first_name: string; email: string | null; phone: string | null };

export interface Preparati {
  contatti: ContattoDaImportare[];
  senzaRecapito: number; doppi: number; conflitti: number; emailScartate: number; generici: number;
}

/**
 * Le righe pronte per la rubrica. Un'email sbagliata non fa perdere il
 * contatto: se c'è il telefono, entra con quello.
 */
export function preparaContatti(righe: RigaFile[], mappa: Mappa, opzioni: { escludiGenerici: boolean }): Preparati {
  const visti = new Set<string>();
  const telefoniPerEmail = new Map<string, Set<string>>();
  const emailPerTelefono = new Map<string, Set<string>>();
  const contatti: ContattoDaImportare[] = [];
  let senzaRecapito = 0, doppi = 0, emailScartate = 0, generici = 0;

  for (const riga of righe) {
    const leggi = (c: CampoLead) => (mappa[c] ? String(riga[mappa[c] as string] ?? "").trim() : "");
    let email = leggi("email").toLowerCase();
    const telefono = telefonoDaCella(leggi("phone"));
    if (email) {
      const q = classifyEmail(email);
      if (!q.syntaxValid || q.codaAttaccata || q.isDisposable) { emailScartate++; email = ""; }
      else if (q.isRole) {
        generici++;
        if (opzioni.escludiGenerici) email = "";
      }
    }
    if (!email && !telefono) { senzaRecapito++; continue; }
    const chiave = JSON.stringify([email, telefono]);
    if (visti.has(chiave)) { doppi++; continue; }
    visti.add(chiave);
    if (email && telefono) {
      telefoniPerEmail.set(email, (telefoniPerEmail.get(email) ?? new Set()).add(telefono));
      emailPerTelefono.set(telefono, (emailPerTelefono.get(telefono) ?? new Set()).add(email));
    }
    contatti.push({
      first_name: leggi("first_name") || leggi("company_name") || email.split("@")[0] || "Lead",
      last_name: leggi("last_name") || null,
      email: email || null,
      phone: telefono ? `+${telefono}` : null,
      company_name: leggi("company_name") || null,
      city: leggi("city") || null,
      province: leggi("province").toUpperCase().slice(0, 4) || null,
      website: leggi("website") || null,
      vat_number: leggi("vat_number").replace(/\s+/g, "") || null,
      notes: leggi("notes") || null,
    });
  }
  const puliti = contatti.filter((c) => (!c.email || (telefoniPerEmail.get(c.email)?.size ?? 0) <= 1)
    && (!c.phone || (emailPerTelefono.get(c.phone.slice(1))?.size ?? 0) <= 1));
  // Le righe con un solo recapito seguono quelle con entrambi, così la rubrica
  // riusa il contatto appena creato senza perderne il recapito.
  puliti.sort((a, b) => Number(!!b.email && !!b.phone) - Number(!!a.email && !!a.phone));
  return { contatti: puliti, senzaRecapito, doppi, emailScartate, generici, conflitti: contatti.length - puliti.length };
}

// ── Chiamate da fare ────────────────────────────────────────────────────────

export type TipoChiamata = "interessato" | "domanda" | "richiamo" | "altro";

export interface NotaChiamata {
  tipo: TipoChiamata;
  /** Le parole della persona, senza la nostra email riportata sotto. */
  testo: string;
  /** Il cellulare che la persona ha scritto nella risposta, in formato +39…. */
  cellulare: string | null;
}

/** La nota la scrive il server in una riga sola: qui torna leggibile. */
export function leggiNotaChiamata(nota: string | null): NotaChiamata {
  const grezza = (nota ?? "").trim();
  const m = /^(Ha risposto INTERESSATO|Ha fatto una DOMANDA|Aveva risposto «più avanti»)[^"]*?"([\s\S]*?)"?(?:\s*—[^"]*)?$/.exec(grezza);
  const tipo: TipoChiamata = !m ? "altro" : m[1].includes("INTERESSATO") ? "interessato" : m[1].includes("DOMANDA") ? "domanda" : "richiamo";
  let testo = separaCitazione(m ? m[2] : grezza).testo;
  // La nota è su una riga e tagliata a metà: la citazione può non arrivare a
  // «ha scritto:» («… Il giorno gio 1 ott 2026 alle», «… Da: Filippo <…> In»).
  const taglio = testo.search(/\s(?:(?:Da|From):?\s[^:]{2,120}(?:(?:Inviato|Data|Sent|Date|To|A|Cc):?\s|<[^>\s]+@)|Il\s(?:giorno\s)?(?:lun|mar|mer|gio|ven|sab|dom)[a-zì]*\s\d{1,2}\s[a-z]{3,9}\s\d{4})/i);
  if (m && taglio > 0) testo = testo.slice(0, taglio);
  testo = testo.replace(/\[cid:[^\]]*\]?/g, "").replace(/<(?:mailto:|https?:)[^>]*>?/gi, "").replace(/_{4,}/g, " ").replace(/\s+/g, " ").trim();
  const trovato = /(?:^|[^\d/])((?:\+?39[\s./-]?)?3\d{2}(?:[\s./-]*\d){6,7})(?!\d)/.exec(testo);
  const cifre = trovato?.[1].replace(/\D/g, "").replace(/^39(?=3\d{8,9}$)/, "");
  return { tipo, testo, cellulare: cifre ? `+39${cifre}` : null };
}

/** Lo stesso numero scritto in due modi («3334445556» e «+39 333 444 5556»). */
export function stessoNumero(a: string | null, b: string | null): boolean {
  const n = (x: string | null) => (x ? numeroWhatsAppOperativo(x.replace(/\//g, " ")) : null);
  return !!n(a) && n(a) === n(b);
}
