import { revisionePreventivo } from "./revisionePreventivo.ts";
import { emailPreventivo } from "./emailPreventivo.ts";
import { generaPdfChat } from "./pdfChat.ts";
import { nomiComputi, righeComputo } from "./modelliVendita.mjs";
import { type KeyCtx, num, str, type ToolDef, ToolError } from "./lib.ts";
import { clienteUtente, URL_APP } from "./aziendaTools.ts";
import {
  catalogoInterventi,
  chiaveModello,
  preparaIntervento,
} from "./modelliVendita.mjs";

type Intervento = {
  chiave: string;
  area: string;
  modulo: string;
  nome: string;
  id: string;
  descrizione: string;
  dati: string[];
};
const edizioni: Intervento[] = catalogoInterventi;
const prefissiModelli: Record<string, string> = {
  bagni: "bgn",
  tetti: "tet",
  ristrutturazione: "rst",
  serramenti: "sr",
  climatizzazione: "clm",
  elettrico: "ele",
  pavimenti: "pav",
  piscine: "pis",
  termoidraulico: "idr",
  fotovoltaico: "fv",
};
function disponibile(ctx: KeyCtx, i: Intervento) {
  return !!ctx.company_id && ctx.ambito === "azienda" &&
    ctx.attore?.moduli?.has("modulo_" + i.modulo + "_attivo");
}
// Controllo anche prima di leggere la ricevuta di una scrittura precedente.
export function interventoNegato(ctx: KeyCtx, nome: string, chiave: unknown) {
  if (
    nome !== "bozza_email_preventivo" &&
    nome !== "crea_preventivo_intervento" &&
    nome !== "dettaglio_preventivo_intervento" &&
    nome !== "pdf_preventivo_chat" && nome !== "cerca_preventivi_intervento"
  ) return null;
  const modello = edizioni.find((i) => i.chiave === chiave);
  return modello && disponibile(ctx, modello)
    ? null
    : "Modello non disponibile per questo collegamento.";
}
function cercaEdizione(ctx: KeyCtx, valore: unknown) {
  const i = edizioni.find((m) => m.chiave === valore);
  if (!i || !disponibile(ctx, i)) {
    throw new ToolError(
      "Modello non disponibile. Consulta catalogo_modelli_vendita.",
    );
  }
  if (i.modulo === "fotovoltaico") {
    throw new ToolError(
      "Usa crea_preventivo_fotovoltaico con modello " + i.id +
        " e i dati tecnici richiesti.",
    );
  }
  return i;
}
const testoModello = { type: "string", minLength: 1, maxLength: 500 };
const normalizzaModello = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(
    /[^a-z0-9]+/g,
    " ",
  ).trim();
const idModello = { type: "string", format: "uuid" };

export const MODELLI_VENDITA_TOOLS: ToolDef[] = [
  ...emailPreventivo((ctx, chiave) => {
    const modello = edizioni.find((m) => m.chiave === chiave);
    if (!modello || !disponibile(ctx, modello)) {
      throw new ToolError("Modello non disponibile.");
    }
    return { modello, pref: prefissiModelli[modello.modulo] };
  }),
  {
    name: "dettaglio_preventivo_intervento",
    scope: "quotes:read",
    description:
      "Rileggi righe di vendita, quantità, prezzi e totali salvati di un preventivo specializzato, anche FV. Segui prossimo_offset e controlla che la revisione resti uguale. Per il PDF usa la stessa revisione. Non sommare righe opzionali o sostituire i totali salvati.",
    inputSchema: {
      type: "object",
      properties: {
        chiave: testoModello,
        progetto_id: idModello,
        offset: { type: "integer", minimum: 0 },
      },
      required: ["chiave", "progetto_id"],
      additionalProperties: false,
    },
    handler: async (_, ctx, a) => {
      const i = edizioni.find((m) => m.chiave === a.chiave);
      if (!i || !disponibile(ctx, i)) {
        throw new ToolError("Modello non disponibile.");
      }
      return revisionePreventivo(
        clienteUtente(ctx),
        ctx.company_id!,
        prefissiModelli[i.modulo],
        String(a.progetto_id),
        i,
        Number(a.offset ?? 0),
      );
    },
  },
  {
    name: "pdf_preventivo_chat",
    scope: "quotes:read",
    description:
      "Genera in chat una copia PDF del modello salvato del progetto, senza emettere o inviare. Usa la chiave di catalogo_modelli_vendita e progetto_id. Per FV esegui prima documento_fotovoltaico se manca il calcolo. Mostra il link temporaneo. Usa solo_firmato=true per richiedere esclusivamente l’originale firmato verificato. Usa incorpora solo per client MCP con supporto ai file binari.",
    inputSchema: {
      type: "object",
      properties: {
        chiave: testoModello,
        progetto_id: idModello,
        incorpora: { type: "boolean" },
        solo_firmato: { type: "boolean" },
        revisione: {
          type: "string",
          pattern: "^[a-f0-9]{64}$",
          description:
            "Impronta di dettaglio_preventivo_intervento per bloccare un PDF dopo modifiche.",
        },
      },
      required: ["chiave", "progetto_id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, a) => {
      const i = edizioni.find((m) => m.chiave === a.chiave);
      if (!i || !disponibile(ctx, i)) {
        throw new ToolError("Modello non disponibile.");
      }
      return generaPdfChat(
        admin,
        ctx,
        i,
        prefissiModelli[i.modulo],
        String(a.progetto_id),
        a.incorpora === true,
        a.solo_firmato === true,
        str(a.revisione) ?? undefined,
      );
    },
  },
  {
    name: "catalogo_modelli_vendita",
    scope: "quotes:read",
    description:
      "Cerca in tutti i modelli specializzati abilitati per nome, area o intervento, anche quelli personalizzati. Usa chiave esatta e dati richiesti. Se ci sono più alternative chiedi quale usare. Per offerte classiche usa modelli_preventivo.",
    inputSchema: {
      type: "object",
      properties: {
        cerca: { type: "string", maxLength: 120 },
        modulo: { type: "string" },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: async (_, ctx, a) => {
      const cid = ctx.company_id!;
      const parole = normalizzaModello(str(a.cerca) ?? "").split(" ").filter(
        Boolean,
      );
      const risultati = edizioni.filter((i) =>
        disponibile(ctx, i) && (!a.modulo || a.modulo === i.modulo)
      )
        .map((i) => {
          const titolo = normalizzaModello(
            i.chiave + " " + i.nome + " " + i.area + " " + i.modulo,
          );
          const testo = titolo + " " + normalizzaModello(i.descrizione);
          return {
            i,
            punti: i.chiave === a.cerca ? 4 : normalizzaModello(i.nome) ===
                normalizzaModello(str(a.cerca) ?? "")
              ? 3
              : parole.every((p) => titolo.includes(p))
              ? 2
              : parole.every((p) => testo.includes(p))
              ? 1
              : 0,
          };
        }).filter((x) => x.punti).sort((a, b) => b.punti - a.punti);
      const da = num(a.offset) ?? 0;
      const pagina = risultati.slice(da, da + 20).map((x) => x.i);
      if (!pagina.length) {
        return { totale: risultati.length, modelli: [], prossimo_offset: null };
      }
      const { data, error } = await clienteUtente(ctx).from(
        "modelli_libreria_azienda",
      ).select("chiave").eq("company_id", cid).in(
        "chiave",
        pagina.map((i) => chiaveModello(i, cid)),
      );
      if (error) throw new ToolError("Personalizzazioni non verificabili.");
      const copie = new Set(data.map((r) => r.chiave));
      return {
        totale: risultati.length,
        prossimo_offset: da + 20 < risultati.length ? da + 20 : null,
        modelli: pagina.map((i) => ({
          ...i,
          personalizzato: copie.has(chiaveModello(i, cid)),
          strumento: i.modulo === "fotovoltaico"
            ? "crea_preventivo_fotovoltaico"
            : "crea_preventivo_intervento",
          parametro: i.modulo === "fotovoltaico"
            ? { modello: i.id }
            : { chiave: i.chiave },
        })),
      };
    },
  },
  {
    name: "crea_preventivo_intervento",
    scope: "quotes:write",
    conferma: true,
    description:
      "Crea la bozza nativa con il modello scelto da catalogo_modelli_vendita, la copia aziendale se presente e le voci reali. Conferma cliente, indirizzo, modello, IVA e prezzi netti. Nessuna detrazione automatica. Per serramenti specifica tipologia, pezzi interi e misure in mm. Per il fotovoltaico usa lo strumento dedicato. Per ritrovare articoli usa lista_listino, per aggiungerli carica_voce_listino, poi passa famiglia_id.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chiave", "cliente", "indirizzo", "iva", "voci"],
      properties: {
        chiave: testoModello,
        cliente: testoModello,
        indirizzo: testoModello,
        iva: { type: "number", minimum: 0, maximum: 99.99 },
        voci: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["descrizione", "unita", "quantita", "prezzo_unitario"],
            properties: {
              capitolo: testoModello,
              descrizione: testoModello,
              unita: testoModello,
              quantita: { type: "number", minimum: 0.0001 },
              prezzo_unitario: { type: "number", minimum: 0 },
              famiglia_id: idModello,
              tipologia: testoModello,
              larghezza_mm: { type: "integer", minimum: 1 },
              altezza_mm: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
    handler: async (_, ctx, a) => {
      const i = cercaEdizione(ctx, a.chiave),
        cid = ctx.company_id!,
        db = clienteUtente(ctx);
      const pref = prefissiModelli[i.modulo];
      const copia = await db.from("modelli_libreria_azienda").select(
        "contenuto",
      ).eq("company_id", cid).eq("chiave", chiaveModello(i, cid)).maybeSingle();
      if (copia.error) {
        throw new ToolError("Impossibile verificare il modello aziendale.");
      }
      let base = {};
      if (!copia.data) {
        const { data, error } = await db.from(pref + "_template_pdf").select(
          "*",
        ).eq("company_id", cid).maybeSingle();
        if (error) {
          throw new ToolError("Configurazione aziendale non disponibile.");
        }
        base = data ?? {};
      }
      let preparato;
      try {
        preparato = preparaIntervento(
          i.chiave,
          cid,
          base,
          copia.data ? copia.data.contenuto ?? null : undefined,
        );
      } catch {
        throw new ToolError(
          "Il modello richiesto è incompleto o non valido. Nessuna bozza creata.",
        );
      }
      const { data, error } = await db.rpc("mcp_bozza_intervento", {
        p_company: cid,
        p_modulo: i.modulo,
        p_snapshot: preparato.snapshot,
        p_tipo: preparato.tipo ?? null,
        p_cliente: str(a.cliente),
        p_indirizzo: str(a.indirizzo),
        p_iva: a.iva,
        p_voci: a.voci,
      });
      if (error || !data?.progetto_id) {
        throw new ToolError(
          error?.code === "P0001"
            ? error.message
            : "Salvataggio non verificato. Controlla la bozza nel gestionale.",
        );
      }
      return {
        ...data,
        chiave: i.chiave,
        modello: i.nome,
        personalizzato: !!copia.data,
        apri: URL_APP + "/azienda/" + i.modulo + "/" + data.progetto_id +
          "/modifica?step=pdf",
        documento:
          "Verifica i dati tecnici e usa pdf_preventivo_chat con chiave e progetto_id per la copia PDF.",
      };
    },
  },
  {
    name: "cerca_preventivi_intervento",
    scope: "quotes:read",
    description:
      "Ritrova le bozze e le offerte di un modello specifico da catalogo_modelli_vendita. Per il fotovoltaico usa cerca_progetto_fotovoltaico.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chiave"],
      properties: {
        chiave: testoModello,
        numero: testoModello,
        offset: { type: "integer", minimum: 0 },
      },
    },
    handler: async (_, ctx, a) => {
      const i = cercaEdizione(ctx, a.chiave);
      const da = num(a.offset) ?? 0;
      let q = clienteUtente(ctx).from(prefissiModelli[i.modulo] + "_progetti")
        .select("id,code,cliente_nome,cliente_cognome,stato,updated_at")
        .eq("company_id", ctx.company_id).is("deleted_at", null).eq(
          "modello_snapshot->>modelId",
          i.id,
        );
      if (str(a.numero)) q = q.eq("code", str(a.numero));
      const { data, error } = await q.order("updated_at", { ascending: false })
        .order("id").range(da, da + 25);
      if (error) throw new ToolError("Impossibile verificare le offerte.");
      return {
        chiave: i.chiave,
        modello: i.nome,
        preventivi: data.slice(0, 25).map((r) => ({
          ...r,
          apri: URL_APP + "/azienda/" + i.modulo + "/" + r.id +
            "/modifica?step=pdf",
        })),
        prossimo_offset: data.length > 25 ? da + 25 : null,
      };
    },
  },
];
const campiMisure = [
  "lunghezza",
  "larghezza",
  "altezza",
  "rivestimento",
  "aperture",
  "vaniRivestiti",
  "sfrido",
];
const misureComputo = {
  type: "object",
  additionalProperties: false,
  required: campiMisure,
  properties: Object.fromEntries(
    campiMisure.map(
      (k) => [k, { type: "number", minimum: 0, maximum: 1000000 }],
    ),
  ),
};
export const COMPUTI_MCP: ToolDef[] = [
  {
    name: "modelli_computo",
    scope: "quotes:read",
    description:
      "Elenca i modelli delle lavorazioni standard e le versioni aziendali. Riguardano le righe del computo. Scegli a parte il modello grafico del preventivo.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cerca: { type: "string", maxLength: 100 },
        offset: { type: "integer", minimum: 0 },
      },
    },
    handler: async (_, ctx, a) => {
      const da = num(a.offset) ?? 0;
      const cerca = str(a.cerca);
      const standard = nomiComputi.filter((n: string) =>
        !cerca || n.toLowerCase().includes(cerca.toLowerCase())
      );
      let q = clienteUtente(ctx).from("computo_modelli_lavoro").select(
        "nome,versione,created_at",
      ).eq("company_id", ctx.company_id);
      if (cerca) q = q.ilike("nome", "%" + cerca.replace(/[%_*]/g, " ") + "%");
      const { data, error } = await q.order("nome").order("versione", {
        ascending: false,
      }).range(da, da + 30);
      if (error) throw new ToolError("Modelli di lavoro non verificabili.");
      return {
        standard: standard.slice(da, da + 30),
        aziendali: data.slice(0, 30),
        prossimo_offset: data.length > 30 || standard.length > da + 30
          ? da + 30
          : null,
      };
    },
  },
  {
    name: "voci_modello_computo",
    scope: "quotes:read",
    description:
      "Legge un modello standard o una precisa versione aziendale e calcola le quantità con le misure reali. Lunghezze e altezze in metri, aperture e vani rivestiti in m², sfrido in percentuale. Se mancano dati ometti misure e chiedili. Verifica inclusioni, quantità manuali e prezzi prima di creare il preventivo.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["origine", "nome"],
      properties: {
        origine: { type: "string", enum: ["standard", "azienda"] },
        nome: testoModello,
        versione: { type: "integer", minimum: 1 },
        misure: misureComputo,
        offset: { type: "integer", minimum: 0 },
      },
    },
    handler: async (_, ctx, a) => {
      let contenuto;
      if (a.origine === "azienda") {
        if (!a.versione) {
          throw new ToolError(
            "Indica la versione aziendale da modelli_computo.",
          );
        }
        const { data, error } = await clienteUtente(ctx).from(
          "computo_modelli_lavoro",
        ).select("contenuto").eq("company_id", ctx.company_id)
          .eq("nome", a.nome).eq("versione", a.versione).maybeSingle();
        if (error || !data?.contenuto) {
          throw new ToolError("Versione aziendale non disponibile.");
        }
        contenuto = data.contenuto;
      } else if (a.versione != null) {
        throw new ToolError("Le versioni sono riservate ai modelli aziendali.");
      }
      const da = num(a.offset) ?? 0;
      try {
        const righe = righeComputo(a.nome, contenuto, a.misure);
        return {
          nome: a.nome,
          origine: a.origine,
          versione: a.versione ?? null,
          righe: righe.slice(da, da + 40),
          prossimo_offset: righe.length > da + 40 ? da + 40 : null,
        };
      } catch {
        throw new ToolError(
          "Controlla nome, versione e misure del modello di lavoro.",
        );
      }
    },
  },
];
