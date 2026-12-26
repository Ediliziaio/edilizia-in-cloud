import { caricaBozzaMcp } from "./computoNativo.ts";
import { dettaglioComputoMcp } from "./modelliVendita.mjs";
import { conversioneIntervento } from "./commessaIntervento.ts";
import { leggiProgetto, revisionePreventivo } from "./revisionePreventivo.ts";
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
    nome !== "anteprima_commessa_intervento" &&
    nome !== "converti_commessa_intervento" &&
    nome !== "collega_preventivo_opportunita" &&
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

function scegliIntervento(ctx: KeyCtx, chiave: unknown) {
  const modello = edizioni.find((m) => m.chiave === chiave);
  if (!modello || !disponibile(ctx, modello)) {
    throw new ToolError("Modello non disponibile.");
  }
  return { modello, pref: prefissiModelli[modello.modulo] };
}
export const MODELLI_VENDITA_TOOLS: ToolDef[] = [
  {
    name: "simula_margine_preventivo",
    scope: "quotes:read",
    description:
      "Simula il prezzo minimo per un margine percentuale sul ricavo netto IVA, distinto dal ricarico sul costo. Usa costi complessivi confermati e, se disponibile, il prezzo finale già scontato senza IVA. Per il computo indica bozza_id e revisione al posto della vendita. Per un lavoro extra di manodopera indica ore_extra e costo_orario_eur. Massimo due decimali. Non modifica il preventivo e non stima costi mancanti.",
    inputSchema: {
      type: "object",
      properties: {
        bozza_id: { type: "string", format: "uuid" },
        revisione: { type: "integer", minimum: 1 },
        ore_extra: { type: "number", minimum: 0.01, maximum: 100000 },
        costo_orario_eur: { type: "number", minimum: 0.01, maximum: 10000 },
        costo_netto_eur: { type: "number", minimum: 0.01, maximum: 1000000000 },
        margine_obiettivo_pct: { type: "number", minimum: 0, maximum: 99.99 },
        vendita_netta_eur: {
          type: "number",
          minimum: 0.01,
          maximum: 1000000000,
        },
      },
      required: ["costo_netto_eur", "margine_obiettivo_pct"],
      additionalProperties: false,
    },
    handler: async (_, _ctx, a) => {
      const centesimi = (valore: unknown) => {
        const n = Number(valore);
        const c = Math.round(n * 100);
        if (c / 100 !== n) throw new ToolError("Usa al massimo due decimali.");
        return c;
      };
      if ((a.ore_extra == null) !== (a.costo_orario_eur == null)) throw new ToolError("Specifica sia le ore extra sia il costo orario.");
      if ((a.bozza_id == null) !== (a.revisione == null) || (a.bozza_id && a.vendita_netta_eur != null))
        throw new ToolError("Usa bozza e revisione insieme, in alternativa alla vendita manuale.");
      const extra = a.ore_extra == null ? 0 : Math.round(centesimi(a.ore_extra) * centesimi(a.costo_orario_eur) / 100);
      const costo = centesimi(a.costo_netto_eur) + extra;
      if (costo > 100000000000) throw new ToolError("Costo totale fuori intervallo.");
      let ricavo = a.vendita_netta_eur;
      if (a.bozza_id) {
        const { data } = await caricaBozzaMcp(_ctx, a);
        const riepilogo = dettaglioComputoMcp(data.payload, 0).importi;
        if (riepilogo?.imponibile == null || riepilogo.imponibile <= 0 || data.total == null || Number(data.total) !== riepilogo.totale)
          throw new ToolError("Imponibile non riconciliato. Verifica le voci e il totale in EIC.");
        ricavo = riepilogo.imponibile;
      }
      const punti = centesimi(a.margine_obiettivo_pct);
      // Arrotonda in alto al centesimo per non scendere sotto la soglia richiesta.
      const minimo = Math.ceil(costo * 10000 / (10000 - punti));
      const vendita = ricavo === undefined
        ? minimo
        : centesimi(ricavo);
      return {
        simulazione: true,
        iva_inclusa: false,
        ...(a.bozza_id ? { bozza_id: a.bozza_id, revisione: a.revisione } : {}),
        ...(extra ? { costo_extra_eur: extra / 100, costo_iniziale_eur: a.costo_netto_eur } : {}),
        costo_netto_eur: costo / 100,
        margine_obiettivo_pct: punti / 100,
        prezzo_minimo_eur: minimo / 100,
        vendita_netta_eur: vendita / 100,
        utile_lordo_eur: (vendita - costo) / 100,
        margine_pct: Math.round((vendita - costo) * 10000 / vendita) / 100,
        ricarico_pct: Math.round((vendita - costo) * 10000 / costo) / 100,
        obiettivo_raggiunto: vendita >= minimo,
        sconto_ulteriore_massimo_eur: Math.max(0, vendita - minimo) / 100,
        aumento_necessario_eur: Math.max(0, minimo - vendita) / 100,
      };
    },
  },
  ...emailPreventivo(scegliIntervento),
  ...conversioneIntervento(scegliIntervento),
  {
    name: "collega_preventivo_opportunita",
    scope: "opportunities:write",
    conferma: true,
    description:
      "Collega una bozza specializzata, anche FV, alla trattativa del medesimo cliente. Usa revisione di dettaglio_preventivo_intervento e id, updated_at, contact.id di lista_opportunita. Conferma cliente, bozza e opportunità avvisando che il valore CRM può cambiare. Non sostituisce collegamenti. Rileggi la revisione dopo la modifica.",
    inputSchema: {
      type: "object",
      properties: {
        chiave: testoModello,
        progetto_id: idModello,
        opportunita_id: idModello,
        contatto_id: idModello,
        revisione: { type: "string", pattern: "^[a-f0-9]{64}$" },
        aggiornato_il: {
          type: "string",
          format: "date-time",
          pattern: "(Z|[+-][0-9]{2}:[0-9]{2})$",
        },
      },
      required: [
        "chiave",
        "progetto_id",
        "opportunita_id",
        "contatto_id",
        "revisione",
        "aggiornato_il",
      ],
      additionalProperties: false,
    },
    handler: async (_, ctx, a) => {
      const i = edizioni.find((m) => m.chiave === a.chiave);
      if (!i || !disponibile(ctx, i)) {
        throw new ToolError("Modello non disponibile.");
      }
      const db = clienteUtente(ctx);
      const cid = ctx.company_id!;
      const verifica = await revisionePreventivo(
        db,
        cid,
        prefissiModelli[i.modulo],
        String(a.progetto_id),
        i,
      );
      if (
        verifica.stato !== "bozza" || !verifica.aggiornato_il ||
        verifica.revisione !== a.revisione
      ) {
        throw new ToolError(
          "Rileggi la bozza e conferma la revisione corrente.",
        );
      }
      const { data, error } = await db.rpc("mcp_collega_opportunita", {
        p_company: cid,
        p_modulo: i.modulo,
        p_modello: i.id,
        p_progetto: a.progetto_id,
        p_versione: verifica.aggiornato_il,
        p_opportunita: a.opportunita_id,
        p_versione_crm: a.aggiornato_il,
        p_contatto: a.contatto_id,
      });
      if (error || data !== a.progetto_id) {
        throw new ToolError(
          "Collegamento non confermato. Verifica cliente, bozza, collegamenti esistenti e versione della trattativa.",
        );
      }
      return {
        collegato: true,
        progetto_id: data,
        opportunita_id: a.opportunita_id,
      };
    },
  },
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
      const db = clienteUtente(ctx), cid = ctx.company_id!;
      const pref = prefissiModelli[i.modulo], id = String(a.progetto_id);
      const p = await leggiProgetto(db, cid, pref, id, i);
      const dettaglio = await revisionePreventivo(
        db,
        cid,
        pref,
        id,
        i,
        Number(a.offset ?? 0),
        p,
      );
      const permessi = ctx.attore?.permessi;
      if (
        !ctx.attore?.moduli?.has("crm_modulo") || (!ctx.attore.admin &&
          (!permessi?.can_view_marketing_contacts ||
            !permessi.can_view_marketing_opportunities))
      ) {
        return dettaglio;
      }
      const opp = pref === "fv" ? p.opportunita_crm_id : p.opportunita_id;
      if (!opp) return { ...dettaglio, opportunita_id: null };
      const { data, error } = await db.from("marketing_opportunities").select(
        "id",
      )
        .eq("company_id", cid).eq("id", opp).is("deleted_at", null)
        .maybeSingle();
      return !error && data?.id === opp
        ? { ...dettaglio, opportunita_id: opp }
        : dettaglio;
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
      "Crea la bozza nativa con il modello scelto da catalogo_modelli_vendita, la copia aziendale se presente e le voci reali. Conferma cliente, indirizzo, modello, IVA e prezzi netti. Nessuna detrazione automatica. Per i serramenti ogni infisso vuole tipologia, pezzi interi e misure in mm; posa, smaltimento, trasporto e altre voci libere si aggiungono senza tipologia. Una voce senza famiglia_id è libera: descrizione e prezzo li decide l'utente. Per il fotovoltaico usa lo strumento dedicato. Per ritrovare articoli usa lista_listino, per aggiungerli carica_voce_listino, poi passa famiglia_id.",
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
            : error?.code === "42501"
              ? "Bozza NON creata: non hai i permessi per questo preventivatore (servono «Preventivi» e «Opportunità» in modifica). Chiedi a un amministratore."
              : error
                ? "Bozza NON creata per un errore del gestionale. Riprova; se si ripete, crea la bozza dall'app."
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
