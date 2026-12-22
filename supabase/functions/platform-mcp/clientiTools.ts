// Clienti (anagrafica dell'azienda) per il connettore AI.
//
// Prima del 18/12/2026 il connettore non sapeva né cercare né creare un cliente:
// `crea_commessa` nasceva senza intestatario («si completa poi dall'app») e chi
// chiedeva in chat «creami una commessa per Rossi» restava a metà. Qui:
//   - cerca_clienti: l'anagrafica clienti (non i contatti CRM, che sono i lead);
//   - crea_cliente: anagrafica senza accesso al portale, come «Nuovo cliente» veloce;
//   - risolviCliente: usato da crea_commessa — trova il cliente e crea una nuova anagrafica solo su richiesta.
//
// Il cliente è una riga di `profiles` col ruolo `customer` (vedi create-customer):
// senza portale non serve un account di accesso, l'id lo genera il codice.
import { type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str, intLimit } from "./lib.ts";

const DOMINIO_SENZA_EMAIL = "no-email.ediliziaincloud.local";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const COLONNE = "id, first_name, last_name, business_name, is_business, email, phone, address, city, province, vat_number, fiscal_code, site_address, site_city";

type RigaCliente = {
  id: string; first_name: string | null; last_name: string | null; business_name: string | null;
  is_business: boolean | null; email: string | null; phone: string | null; address: string | null;
  city: string | null; province: string | null; vat_number: string | null; fiscal_code: string | null;
  site_address: string | null; site_city: string | null;
};

export type ClienteTrovato = {
  id: string; nome: string; azienda: boolean; email: string | null; telefono: string | null;
  indirizzo: string | null; citta: string | null; partita_iva: string | null; codice_fiscale: string | null;
};

/** Pulisce un testo libero: spazi, caratteri invisibili, lunghezza. */
export function pulisci(v: unknown, max: number): string | null {
  const s = str(v);
  if (!s) return null;
  return s.replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim().slice(0, max) || null;
}

/** Testo sicuro dentro un filtro `or()` di PostgREST. */
function perFiltro(s: string): string {
  return s.replace(/[,()%_*\\"]/g, " ").replace(/\s+/g, " ").trim();
}

/** «Mario Rossi» → {Mario, Rossi}: l'ultima parola è il cognome. */
export function spezzaNome(testo: string): { first_name: string; last_name: string } {
  const pezzi = testo.trim().split(/\s+/);
  if (pezzi.length === 1) return { first_name: pezzi[0], last_name: "—" };
  return { first_name: pezzi.slice(0, -1).join(" "), last_name: pezzi[pezzi.length - 1] };
}

/** Sembra una ragione sociale? Serve solo quando nessuno dice se è un'azienda. */
export function sembraAzienda(nome: string): boolean {
  return /\b(s\.?\s?r\.?\s?l\.?s?|s\.?\s?p\.?\s?a|s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s|soc\.?|societ[aà]|coop\.?|cooperativa|condominio|impresa|studio|associazione|comune di|parrocchia|ditta|group|holding|immobiliare|costruzioni|edil\w*)\b/i.test(nome);
}

function nomeDi(r: RigaCliente): string {
  const azienda = (r.business_name ?? "").trim();
  if (azienda) return azienda;
  return [r.first_name, r.last_name].map((x) => (x ?? "").trim()).filter((x) => x && x !== "—").join(" ") || "(senza nome)";
}

function comeCliente(r: RigaCliente): ClienteTrovato {
  const email = r.email && !r.email.endsWith(`@${DOMINIO_SENZA_EMAIL}`) ? r.email : null;
  return {
    id: r.id, nome: nomeDi(r), azienda: r.is_business === true, email, telefono: r.phone,
    indirizzo: r.address ?? r.site_address, citta: r.city ?? r.site_city,
    partita_iva: r.vat_number, codice_fiscale: r.fiscal_code,
  };
}

function normalizza(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Tiene solo i profili che sono davvero clienti (ruolo `customer`). */
async function soloClienti(admin: SupabaseClient, righe: RigaCliente[]): Promise<RigaCliente[]> {
  if (!righe.length) return [];
  const { data, error } = await admin.from("user_roles").select("user_id")
    .eq("role", "customer").in("user_id", righe.map((r) => r.id));
  if (error) throw new ToolError("Ricerca clienti non riuscita: riprova.");
  const ok = new Set((data ?? []).map((r: { user_id: string }) => r.user_id));
  return righe.filter((r) => ok.has(r.id));
}

export async function cercaClienti(
  admin: SupabaseClient, companyId: string,
  filtro: { testo?: string | null; email?: string | null; telefono?: string | null; partitaIva?: string | null; limite?: number },
): Promise<ClienteTrovato[]> {
  const limite = filtro.limite ?? 10;
  const base = () => admin.from("profiles").select(COLONNE).eq("company_id", companyId).is("deleted_at", null);
  let righe: RigaCliente[] = [];
  const leggi = async (q: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await q;
    if (error) throw new ToolError("Ricerca clienti non riuscita: riprova.");
    return (data ?? []) as RigaCliente[];
  };

  const email = filtro.email?.trim().toLowerCase();
  const piva = filtro.partitaIva?.replace(/\D/g, "");
  const cifre = filtro.telefono?.replace(/\D/g, "") ?? "";
  if (email) righe = await leggi(base().ilike("email", perFiltro(email).replace(/ /g, "")).limit(limite));
  if (!righe.length && piva && piva.length >= 11) righe = await leggi(base().eq("vat_number", piva).limit(limite));
  if (!righe.length && cifre.length >= 7) righe = await leggi(base().ilike("phone", `%${cifre.slice(-8)}%`).limit(limite));
  if (!righe.length && filtro.testo) {
    const parole = normalizza(filtro.testo).split(" ").filter((p) => p.length >= 2);
    const prima = perFiltro(filtro.testo).split(" ").filter((p) => p.length >= 2).sort((a, b) => b.length - a.length)[0];
    if (prima) {
      const like = `%${prima}%`;
      const trovate = await leggi(base()
        .or(`first_name.ilike.${like},last_name.ilike.${like},business_name.ilike.${like},email.ilike.${like}`).limit(80));
      // Tutte le parole cercate devono comparire nel nome: «Mario Rossi» non prende «Mario Bianchi».
      righe = trovate.filter((r) => {
        const n = normalizza(`${r.first_name ?? ""} ${r.last_name ?? ""} ${r.business_name ?? ""} ${r.email ?? ""}`);
        return parole.every((p) => n.includes(p));
      });
    }
  }
  return (await soloClienti(admin, righe)).slice(0, limite).map(comeCliente);
}

export type DatiClienteNuovo = {
  nome: string; azienda?: boolean | null; email?: string | null; telefono?: string | null;
  indirizzo?: string | null; citta?: string | null; provincia?: string | null; cap?: string | null;
  partita_iva?: string | null; codice_fiscale?: string | null; note?: string | null;
};

/** Crea l'anagrafica di un cliente SENZA accesso al portale (come create-customer). */
export async function creaClienteAnagrafica(admin: SupabaseClient, companyId: string, d: DatiClienteNuovo): Promise<ClienteTrovato> {
  const nome = pulisci(d.nome, 200);
  if (!nome) throw new ToolError("Serve il nome del cliente (o la ragione sociale).");
  const email = pulisci(d.email, 255)?.toLowerCase() ?? null;
  if (email && !EMAIL_RE.test(email)) throw new ToolError(`L'email «${email}» non è valida: correggila o lasciala vuota.`);
  const piva = d.partita_iva ? d.partita_iva.replace(/[^0-9A-Za-z]/g, "").toUpperCase() : null;
  const azienda = d.azienda ?? (!!piva || sembraAzienda(nome));
  const persona = spezzaNome(nome);
  const id = crypto.randomUUID();
  const { error } = await admin.from("profiles").insert({
    id, company_id: companyId,
    first_name: azienda ? "" : persona.first_name,
    last_name: azienda ? nome : persona.last_name,
    email: email ?? `cliente-${id}@${DOMINIO_SENZA_EMAIL}`,
    phone: pulisci(d.telefono, 40), address: pulisci(d.indirizzo, 300),
    city: pulisci(d.citta, 100), postal_code: pulisci(d.cap, 10),
    province: pulisci(d.provincia, 10)?.toUpperCase() ?? null, country: "IT",
    vat_number: piva, fiscal_code: pulisci(d.codice_fiscale, 20)?.toUpperCase() ?? null,
    notes: pulisci(d.note, 2000) ?? "Cliente creato dall'assistente AI (connettore).",
    is_business: azienda, business_name: azienda ? nome : null, customer_type: "privato",
    // Solo anagrafica: nessun accesso al portale clienti.
    portal_disabled: true, is_blocked: true,
  } as never);
  if (error) throw new ToolError("Il cliente non è stato creato: controlla i dati e riprova.");
  const { error: errRuolo } = await admin.from("user_roles").insert({ user_id: id, role: "customer" } as never);
  if (errRuolo) {
    await admin.from("profiles").delete().eq("id", id);
    throw new ToolError("Il cliente non è stato creato: riprova.");
  }
  return {
    id, nome, azienda, email, telefono: pulisci(d.telefono, 40), indirizzo: pulisci(d.indirizzo, 300),
    citta: pulisci(d.citta, 100), partita_iva: piva, codice_fiscale: pulisci(d.codice_fiscale, 20)?.toUpperCase() ?? null,
  };
}

function elenco(c: ClienteTrovato[]): string {
  return c.slice(0, 6).map((x) => `«${x.nome}»${x.citta ? ` (${x.citta})` : ""} id ${x.id}`).join("; ");
}

/**
 * Il cliente di una commessa o di un documento: per id, altrimenti per email,
 * P.IVA, telefono, nome. Uno solo → quello. Nessuno → lo crea (se `creaSeManca`).
 * Più d'uno → chiede di scegliere, con gli id, invece di tirare a indovinare.
 */
export async function risolviCliente(
  admin: SupabaseClient, companyId: string,
  d: DatiClienteNuovo & { id?: string | null }, creaSeManca: boolean, nuovoComunque = false,
): Promise<{ cliente: ClienteTrovato; creato: boolean }> {
  if (d.id) {
    if (!UUID_RE.test(d.id)) throw new ToolError("cliente_id non è un id valido: usa quello restituito da cerca_clienti.");
    const { data } = await admin.from("profiles").select(COLONNE).eq("id", d.id).eq("company_id", companyId).is("deleted_at", null).maybeSingle();
    const ok = data ? await soloClienti(admin, [data as RigaCliente]) : [];
    if (!ok.length) throw new ToolError("Cliente non trovato in questa azienda: cercalo con cerca_clienti.");
    return { cliente: comeCliente(ok[0]), creato: false };
  }
  const nome = pulisci(d.nome, 200);
  if (!nome) throw new ToolError("Indica il cliente: nome o ragione sociale, oppure cliente_id.");
  if (nuovoComunque) return { cliente: await creaClienteAnagrafica(admin, companyId, { ...d, nome }), creato: true };
  let trovati = await cercaClienti(admin, companyId, { testo: nome, email: d.email, telefono: d.telefono, partitaIva: d.partita_iva, limite: 10 });
  if (trovati.length > 1) {
    const uguali = trovati.filter((t) => normalizza(t.nome) === normalizza(nome));
    if (uguali.length === 1) trovati = uguali;
  }
  if (trovati.length === 1) {
    if (normalizza(trovati[0].nome) !== normalizza(nome)) {
      throw new ToolError(`Corrispondenza parziale: ${elenco(trovati)}. Chiedi conferma del cliente e ripeti con cliente_id.`);
    }
    return { cliente: trovati[0], creato: false };
  }
  if (trovati.length > 1) {
    throw new ToolError(`Ci sono più clienti che corrispondono a «${nome}»: ${elenco(trovati)}. Chiedi all'utente quale e ripeti con cliente_id; se è un cliente nuovo ripeti con cliente_nuovo=true.`);
  }
  if (!creaSeManca) throw new ToolError(`Nessun cliente «${nome}» in anagrafica. Chiedi conferma per creare anche il cliente prima di usare crea_cliente_se_manca=true.`);
  return { cliente: await creaClienteAnagrafica(admin, companyId, { ...d, nome }), creato: true };
}

/**
 * A chi è intestato un preventivo. Nell'app il preventivo è legato a un CLIENTE
 * dell'anagrafica oppure, per chi cliente non è ancora, a un CONTATTO del CRM.
 * Qui: cliente se esiste; altrimenti il contatto (per email, telefono o nome
 * intero), creato se manca. Senza questo legame il preventivo restava col solo
 * nome scritto, e la commessa che ne nasceva non aveva cliente.
 */
export async function intestatarioPreventivo(
  admin: SupabaseClient, companyId: string,
  d: { cliente_id?: string | null; contatto_id?: string | null; nome: string; email?: string | null; telefono?: string | null; soloContatto?: boolean },
): Promise<{ customer_id: string | null; contact_id: string | null; nota: string }> {
  if (d.cliente_id) {
    const { cliente } = await risolviCliente(admin, companyId, { id: d.cliente_id, nome: d.nome }, false);
    return { customer_id: cliente.id, contact_id: null, nota: `Collegato al cliente «${cliente.nome}».` };
  }
  if (d.contatto_id) {
    if (!UUID_RE.test(d.contatto_id)) throw new ToolError("contatto_id non è un id valido: usa quello di cerca_contatti.");
    const { data } = await admin.from("marketing_contacts").select("id").eq("company_id", companyId).eq("id", d.contatto_id).maybeSingle();
    if (!data) throw new ToolError("Contatto non trovato in questa azienda: cercalo con cerca_contatti.");
    return { customer_id: null, contact_id: d.contatto_id, nota: "Collegato al contatto indicato." };
  }
  const nome = pulisci(d.nome, 200) ?? "";
  const email = pulisci(d.email, 255)?.toLowerCase() ?? null;
  const cifre = d.telefono?.replace(/\D/g, "") ?? "";
  // Le opportunità si legano solo a un contatto del CRM: lì il cliente in anagrafica non si cerca.
  const clienti = d.soloContatto ? [] : await cercaClienti(admin, companyId, { testo: nome, email, telefono: d.telefono, limite: 5 });
  const esatti = clienti.filter((c) => normalizza(c.nome) === normalizza(nome) || (!!email && c.email?.toLowerCase() === email));
  if (esatti.length === 1) return { customer_id: esatti[0].id, contact_id: null, nota: `Collegato al cliente «${esatti[0].nome}» già in anagrafica.` };

  type Contatto = { id: string; first_name: string | null; last_name: string | null };
  const base = () => admin.from("marketing_contacts").select("id, first_name, last_name").eq("company_id", companyId);
  let contatti: Contatto[] = [];
  if (email) contatti = ((await base().ilike("email", perFiltro(email).replace(/ /g, "")).limit(3)).data ?? []) as Contatto[];
  if (!contatti.length && cifre.length >= 7) contatti = ((await base().ilike("phone", `%${cifre.slice(-8)}%`).limit(3)).data ?? []) as Contatto[];
  if (!contatti.length && nome) {
    const parola = perFiltro(nome).split(" ").filter((p) => p.length >= 2).sort((a, b) => b.length - a.length)[0];
    if (parola) {
      const righe = ((await base().or(`first_name.ilike.%${parola}%,last_name.ilike.%${parola}%`).limit(60)).data ?? []) as Contatto[];
      contatti = righe.filter((r) => normalizza(`${r.first_name ?? ""} ${r.last_name ?? ""}`) === normalizza(nome));
    }
  }
  if (contatti.length === 1) return { customer_id: null, contact_id: contatti[0].id, nota: "Collegato al contatto già presente nel CRM." };
  if (contatti.length > 1) return { customer_id: null, contact_id: null, nota: "Più contatti con questi dati: preventivo non collegato. Chiedi quale e collega dalla scheda, oppure ricrea con contatto_id." };
  if (!nome) return { customer_id: null, contact_id: null, nota: "Nessun nome: preventivo non collegato a un contatto." };
  const p = spezzaNome(nome);
  const { data: nuovo, error } = await admin.from("marketing_contacts").insert({
    company_id: companyId, first_name: p.first_name, last_name: p.last_name === "—" ? null : p.last_name,
    email, phone: pulisci(d.telefono, 40), source: "assistente_ai",
  } as never).select("id").single();
  if (error || !nuovo) return { customer_id: null, contact_id: null, nota: "Contatto non creato: preventivo salvato col solo nome." };
  return { customer_id: null, contact_id: (nuovo as { id: string }).id, nota: "Creato il contatto nel CRM e collegato al preventivo." };
}

const CAMPI_CLIENTE = {
  email: { type: "string", description: "Email del cliente (facoltativa)" },
  telefono: { type: "string", description: "Telefono (facoltativo)" },
  indirizzo: { type: "string", description: "Via e numero civico (facoltativo)" },
  citta: { type: "string" }, provincia: { type: "string", description: "Sigla, es. MI" }, cap: { type: "string" },
  partita_iva: { type: "string" }, codice_fiscale: { type: "string" },
};

export const CLIENTI_TOOLS: ToolDef[] = [
  {
    name: "cerca_clienti",
    description: "Cerca nell'anagrafica CLIENTI dell'azienda (chi ha commesse, preventivi e fatture; i lead sono in cerca_contatti) per nome, ragione sociale, email, telefono o partita IVA. Restituisce gli id da usare in crea_commessa.",
    scope: "orders:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Nome, cognome o ragione sociale" },
        email: { type: "string" }, telefono: { type: "string" }, partita_iva: { type: "string" },
        limit: { type: "number", description: "Max risultati (default 10, max 30)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin: SupabaseClient, ctx: KeyCtx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const testo = pulisci(args.query, 200);
      if (!testo && !str(args.email) && !str(args.telefono) && !str(args.partita_iva)) {
        throw new ToolError("Indica cosa cercare: nome, email, telefono o partita IVA.");
      }
      const clienti = await cercaClienti(admin, az.id, {
        testo, email: str(args.email), telefono: str(args.telefono), partitaIva: str(args.partita_iva),
        limite: intLimit(args.limit, 10, 30),
      });
      return {
        azienda: az.name, clienti,
        ...(clienti.length ? {} : { nota: "Nessun cliente trovato. Chiedi conferma prima di usare crea_cliente o crea_commessa con crea_cliente_se_manca=true." }),
      };
    },
  },
  {
    name: "crea_cliente",
    conferma: true,
    description: "Dopo conferma esplicita crea un cliente nell'anagrafica dell'azienda (persona o azienda), senza accesso al portale. Basta il nome. Prima controlla con cerca_clienti che non esista già: se esiste un cliente con la stessa email, P.IVA o lo stesso nome, restituisce quello invece di crearne un doppione.",
    scope: "orders:write",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nome e cognome, oppure ragione sociale" },
        azienda: { type: "boolean", description: "true se è un'azienda o un ente. Se manca si deduce dal nome e dalla P.IVA." },
        ...CAMPI_CLIENTE,
        note: { type: "string" },
        crea_comunque: { type: "boolean", description: "true per crearlo anche se esiste un omonimo (cliente diverso con lo stesso nome)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    handler: async (admin: SupabaseClient, ctx: KeyCtx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const nome = pulisci(args.nome, 200);
      if (!nome) throw new ToolError("Serve il nome del cliente (o la ragione sociale).");
      const dati: DatiClienteNuovo = {
        nome, azienda: typeof args.azienda === "boolean" ? args.azienda : null,
        email: str(args.email), telefono: str(args.telefono), indirizzo: str(args.indirizzo), citta: str(args.citta),
        provincia: str(args.provincia), cap: str(args.cap), partita_iva: str(args.partita_iva),
        codice_fiscale: str(args.codice_fiscale), note: str(args.note),
      };
      if (args.crea_comunque !== true) {
        const simili = await cercaClienti(admin, az.id, { testo: nome, email: dati.email, telefono: dati.telefono, partitaIva: dati.partita_iva, limite: 6 });
        const stesso = simili.filter((s) => normalizza(s.nome) === normalizza(nome)
          || (!!dati.email && s.email?.toLowerCase() === dati.email.toLowerCase())
          || (!!dati.partita_iva && s.partita_iva === dati.partita_iva.replace(/[^0-9A-Za-z]/g, "").toUpperCase()));
        if (stesso.length) {
          return { creato: false, gia_esistente: true, azienda: az.name, cliente: stesso[0],
            nota: "Esisteva già: uso questo. Per crearne comunque uno nuovo ripeti con crea_comunque=true." };
        }
      }
      const cliente = await creaClienteAnagrafica(admin, az.id, dati);
      return { creato: true, azienda: az.name, cliente };
    },
  },
];

/** Parametri del cliente dentro crea_commessa (stessi nomi, col prefisso). */
export const CAMPI_CLIENTE_COMMESSA = {
  cliente: { type: "string", description: "Nome o ragione sociale del cliente. Collega un nome esatto e univoco. Per una nuova anagrafica chiedi conferma." },
  cliente_id: { type: "string", description: "Id del cliente da cerca_clienti (da usare quando i nomi sono ambigui)" },
  cliente_email: CAMPI_CLIENTE.email, cliente_telefono: CAMPI_CLIENTE.telefono,
  cliente_azienda: { type: "boolean", description: "true se il cliente è un'azienda o un ente" },
  cliente_partita_iva: CAMPI_CLIENTE.partita_iva, cliente_codice_fiscale: CAMPI_CLIENTE.codice_fiscale,
  cliente_indirizzo: { type: "string", description: "Indirizzo del cliente (residenza o sede)" },
  cliente_nuovo: { type: "boolean", description: "Solo dopo conferma esplicita, true per creare un cliente nuovo anche se esiste un omonimo" },
  crea_cliente_se_manca: { type: "boolean", description: "Solo dopo conferma esplicita della nuova anagrafica. Di default si ferma se manca." },
};
