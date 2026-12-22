// Render dal connettore AI (18/12/2026). Prima non c'era nessuno strumento: chi
// chiedeva «fammi il render di questa stanza» non aveva strada.
//
// Si fa lo STESSO percorso della pagina «Render stanza» dell'app: foto in
// `stanza-originals`, riga in `render_stanza_sessions`, poi `generate-room-render`
// col token dell'utente. Addebito del credito, rimborso se fallisce e risultato
// in galleria restano tutti in quella funzione: qui non si tocca un euro.
// La funzione risponde subito (202) e lavora in background: il risultato si
// chiede con stato_render.
import { type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str } from "./lib.ts";
import { clienteUtente, funzioneComeUtente, URL_APP } from "./aziendaTools.ts";

const STANZE = ["cucina", "soggiorno", "camera_da_letto", "bagno", "studio", "ingresso", "taverna", "sala_da_pranzo", "corridoio", "altro"];
const STILI = ["moderno", "scandinavo", "industriale", "classico", "rustico", "minimalista", "mediterraneo", "art_deco", "giapponese", "provenzale", "eclettico", "luxe_contemporaneo"];
const INTENSITA = ["leggero", "medio", "radicale"];
const PAVIMENTI = ["gres_porcellanato", "parquet", "laminato", "resina", "marmo", "cotto", "vinilico"];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Copia dei valori di partenza del modulo (src/components/render-stanza/StanzaConfigForm.tsx,
 *  DEFAULT_STANZA_CONFIG): tutto spento, si accende solo ciò che l'utente chiede. */
function configDiPartenza(): Record<string, unknown> {
  return {
    tipo_stanza: "soggiorno", stile_target: "moderno", intensita: "medio", qualita_render: "standard",
    verniciatura: { attivo: false, colore_hex: "#FFFFFF", finitura: "satinato", applica_a: "tutte", colore_accento_hex: "#4A90D9" },
    pavimento: { attivo: false, tipo: "gres_porcellanato", colore_hex: "#C4A882", finitura: "opaco", effetto_visivo: "cemento", pattern: "dritto", formato_piastrella: "60x60", fuga_larghezza_mm: 2, fuga_colore: "tono_su_tono", battiscopa_azione: "mantieni" },
    arredo: { attivo: false, intensita_cambio: "stile_mantenendo_layout", materiale: "legno_chiaro", colore_principale_hex: "#8B7355", mantieni_elettrodomestici: true },
    soffitto: { attivo: false, tipo: "piano", colore_hex: "#FFFFFF" },
    illuminazione: { attivo: false, tipo: "misto", temperatura: "calda_2700k", intensita_luce: "normale" },
    carta_da_parati: { attivo: false, stile_pattern: "geometrico", applica_a: "parete_principale" },
    rivestimento_pareti: { attivo: false, tipo: "boiserie_legno", applica_a: "parete_principale" },
    tende: { attivo: false, tipo: "tende_classiche", colore_hex: "#E8DDD0" },
    restyling_cucina: { attivo: false, materiale_frontali: "laccato", colore_frontali_hex: "#FFFFFF", piano_lavoro_materiale: "quarzo", colore_piano_lavoro_hex: "#D4D0CA", maniglie: "senza_maniglia", cambia_piano_cottura: false },
    spazi_dettagli: { attivo: false, layout_strategy: "mantieni_layout" },
    note_libere: "",
  };
}

function scelta(v: unknown, ammessi: string[], campo: string): string | null {
  const s = str(v);
  if (!s) return null;
  if (!ammessi.includes(s)) throw new ToolError(`${campo}: valore non ammesso. Usa uno di: ${ammessi.join(", ")}.`);
  return s;
}
function colore(v: unknown, campo: string): string | null {
  const s = str(v);
  if (!s) return null;
  if (!HEX.test(s)) throw new ToolError(`${campo}: scrivi il colore come #RRGGBB (es. #F5F0E6).`);
  return s.toUpperCase();
}

/** Dalla richiesta dell'utente alla configurazione del modulo. Esportata per i test. */
export function configRender(args: Record<string, unknown>): Record<string, unknown> {
  const c = configDiPartenza() as Record<string, Record<string, unknown> | string>;
  c.tipo_stanza = scelta(args.tipo_stanza, STANZE, "tipo_stanza") ?? "soggiorno";
  c.stile_target = scelta(args.stile, STILI, "stile") ?? "moderno";
  c.intensita = scelta(args.intensita, INTENSITA, "intensita") ?? "medio";
  const pareti = colore(args.colore_pareti, "colore_pareti");
  if (pareti) Object.assign(c.verniciatura as object, { attivo: true, colore_hex: pareti });
  const pavimento = scelta(args.pavimento, PAVIMENTI, "pavimento");
  const colorePavimento = colore(args.colore_pavimento, "colore_pavimento");
  if (pavimento || colorePavimento) {
    Object.assign(c.pavimento as object, { attivo: true, ...(pavimento ? { tipo: pavimento } : {}), ...(colorePavimento ? { colore_hex: colorePavimento } : {}) });
  }
  if (args.cambia_arredo === true) Object.assign(c.arredo as object, { attivo: true });
  if (args.cambia_illuminazione === true) Object.assign(c.illuminazione as object, { attivo: true });
  c.note_libere = (str(args.note) ?? "").slice(0, 1500);
  const qualcosa = pareti || pavimento || colorePavimento || args.cambia_arredo === true || args.cambia_illuminazione === true || c.note_libere;
  if (!qualcosa) throw new ToolError("Dimmi cosa cambiare nella stanza: colore delle pareti, pavimento, arredo, illuminazione, oppure descrivilo nelle note.");
  return c;
}

export const RENDER_TOOLS: ToolDef[] = [
  {
    name: "genera_render",
    description: "Genera il render di una stanza a partire da una FOTO: nuove pareti, pavimento, arredo, luci, nello stile scelto. La foto va prima portata nel gestionale con link_caricamento o carica_file_dalla_chat (tipo foto_render). Costa 1 credito render dell'azienda (rimborsato se il render fallisce): dillo all'utente e chiedi conferma. Parte in background: dopo 1-2 minuti leggi il risultato con stato_render. Il render resta nella galleria Render dell'app.",
    scope: "quotes:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        foto: { type: "string", description: "Percorso restituito da link_caricamento o carica_file_dalla_chat con tipo foto_render" },
        tipo_stanza: { type: "string", enum: STANZE },
        stile: { type: "string", enum: STILI },
        intensita: { type: "string", enum: INTENSITA, description: "Quanto cambia la stanza (default medio)" },
        colore_pareti: { type: "string", description: "Nuovo colore delle pareti, #RRGGBB" },
        pavimento: { type: "string", enum: PAVIMENTI, description: "Nuovo pavimento" },
        colore_pavimento: { type: "string", description: "#RRGGBB" },
        cambia_arredo: { type: "boolean", description: "true per rinnovare l'arredo nello stile scelto" },
        cambia_illuminazione: { type: "boolean" },
        note: { type: "string", description: "Richieste dell'utente a parole: cosa cambiare e cosa lasciare" },
        contatto_id: { type: "string", description: "Contatto CRM a cui legare il render (facoltativo)" },
      },
      required: ["foto"],
      additionalProperties: false,
    },
    handler: async (admin: SupabaseClient, ctx: KeyCtx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      if (!ctx.tokenUtente) throw new ToolError("Il render parte solo da un collegamento con accesso a livello Operativo (Claude.ai o ChatGPT), non da una chiave né da un'azione in coda.");
      const foto = str(args.foto) ?? "";
      if (!foto.startsWith(`${az.id}/`) || foto.includes("..")) throw new ToolError("Foto non valida: caricala con link_caricamento (tipo foto_render) e usa il percorso restituito.");
      const cartella = foto.slice(0, foto.lastIndexOf("/"));
      const { data: presenti } = await admin.storage.from("stanza-originals").list(cartella, { search: foto.slice(foto.lastIndexOf("/") + 1), limit: 1 });
      if (!presenti?.length) throw new ToolError("La foto non risulta caricata: caricala (tipo foto_render) e riprova.");
      const config = configRender(args);
      const contatto = str(args.contatto_id);
      if (contatto && !UUID_RE.test(contatto)) throw new ToolError("contatto_id non è un id valido.");

      const { data: sessione, error } = await clienteUtente(ctx).from("render_stanza_sessions").insert({
        company_id: az.id, created_by: ctx.created_by, status: "pending", original_photo_url: foto, config,
        ...(contatto ? { contact_id: contatto } : {}),
      } as never).select("id").single();
      if (error || !sessione) throw new ToolError("Render non avviato: non hai accesso al modulo Render, oppure la foto non è valida.");
      const id = (sessione as { id: string }).id;
      const esito = await funzioneComeUtente(ctx, "generate-room-render", { session_id: id, config });
      return {
        avviato: true, render_id: id, stato: String(esito.status ?? "in lavorazione"),
        nota: "Il render è in lavorazione: tra 1-2 minuti chiedi il risultato con stato_render. È stato usato 1 credito render (rimborsato se fallisce).",
        apri: `${URL_APP}/azienda/render/stanza/gallery`,
      };
    },
  },
  {
    name: "stato_render",
    description: "Stato e risultato di un render avviato con genera_render: in lavorazione, pronto (con i link alle immagini, validi un'ora) o fallito con il motivo.",
    scope: "quotes:read",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string" }, render_id: { type: "string" } },
      required: ["render_id"],
      additionalProperties: false,
    },
    handler: async (admin: SupabaseClient, ctx: KeyCtx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const id = str(args.render_id) ?? "";
      if (!UUID_RE.test(id)) throw new ToolError("render_id non valido: usa quello restituito da genera_render.");
      const { data, error } = await admin.from("render_stanza_sessions")
        .select("id, status, result_urls, error_message, created_at").eq("id", id).eq("company_id", az.id).maybeSingle();
      if (error) throw new ToolError("Stato del render non leggibile: riprova.");
      if (!data) throw new ToolError("Render non trovato in questa azienda.");
      const r = data as { status: string; result_urls: unknown; error_message: string | null };
      const percorsi = (Array.isArray(r.result_urls) ? r.result_urls : []).filter((u): u is string => typeof u === "string");
      const immagini: string[] = [];
      for (const p of percorsi.slice(0, 4)) {
        if (/^https?:\/\//.test(p)) { immagini.push(p); continue; }
        const { data: firmato } = await admin.storage.from("stanza-results").createSignedUrl(p, 3600);
        if (firmato?.signedUrl) immagini.push(firmato.signedUrl);
      }
      const pronto = immagini.length > 0 && !["pending", "processing"].includes(r.status);
      return {
        render_id: id, stato: r.status, pronto,
        ...(immagini.length ? { immagini, validita_link: "1 ora" } : {}),
        ...(r.error_message ? { errore: r.error_message } : {}),
        ...(!pronto && !r.error_message ? { nota: "Ancora in lavorazione: riprova tra un minuto." } : {}),
        apri: `${URL_APP}/azienda/render/stanza/gallery`,
      };
    },
  },
];
