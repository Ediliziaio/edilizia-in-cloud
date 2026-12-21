import {
  dataReale,
  resolveCompany,
  sha256Hex,
  str,
  type ToolDef,
  ToolError,
} from "./lib.ts";
import { clienteUtente, URL_APP } from "./aziendaTools.ts";
import { canonicalJson } from "./protocol.ts";
import { risolviCliente } from "./clientiTools.ts";
import {
  calcolaIvaContratto,
  controllaPiano,
  installmentsToLegacyColumns,
  normalizzaTipi,
  rateDaModello,
} from "../_shared/calcoloCommessa.mjs";

const dataPiano = { type: "string", format: "date" };
const nomePiano = { type: "string", minLength: 1, maxLength: 160 };
const baseDiretta = {
  company: { type: "string" },
  cliente_id: {
    type: "string",
    format: "uuid",
    description:
      "ID esistente da cerca_clienti. Non creare clienti da questo flusso.",
  },
  descrizione: { type: "string", minLength: 1, maxLength: 500 },
  indirizzo_cantiere: { type: "string", minLength: 1, maxLength: 300 },
  importo: {
    type: "number",
    minimum: 0.01,
    maximum: 99999999.99,
    description: "Imponibile in euro. Deve coincidere con le righe.",
  },
  iva: {
    type: "number",
    minimum: 0,
    maximum: 100,
    description: "Aliquota unica confermata, esplicita anche se zero.",
  },
  righe: {
    type: "array",
    minItems: 1,
    maxItems: 100,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["nome", "quantita", "unita", "prezzo_netto"],
      properties: {
        nome: nomePiano,
        quantita: { type: "number", minimum: 0.0001, maximum: 1000000 },
        unita: { type: "string", minLength: 1, maxLength: 30 },
        prezzo_netto: { type: "number", minimum: 0, maximum: 99999999.99 },
      },
    },
  },
  rate: {
    type: "array",
    minItems: 1,
    maxItems: 3,
    description:
      "Percentuali sul totale IVA inclusa, somma 100. Ultima rata a saldo. Date solo se note.",
    items: {
      type: "object",
      additionalProperties: false,
      required: ["nome", "percentuale"],
      properties: {
        nome: nomePiano,
        percentuale: { type: "number", minimum: 0.01, maximum: 100 },
        scadenza: dataPiano,
      },
    },
  },
  fasi: {
    type: "array",
    minItems: 1,
    maxItems: 60,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["nome"],
      properties: {
        nome: nomePiano,
        data_inizio: dataPiano,
        data_fine: dataPiano,
      },
    },
  },
  assegna_a_me: {
    type: "boolean",
    description:
      "Solo se chi ha collegato l’assistente è il responsabile richiesto.",
  },
};
type PianoDiretto = {
  descrizione: string;
  cliente_id: string;
  iva: number;
  importo: number;
  indirizzo_cantiere?: string;
  assegna_a_me?: boolean;
  righe: {
    nome: string;
    quantita: number;
    unita: string;
    prezzo_netto: number;
  }[];
  rate: { nome: string; percentuale: number; scadenza?: string }[];
  fasi: { nome: string; data_inizio?: string; data_fine?: string }[];
};
function preparaPianoDiretto(p: PianoDiretto) {
  const preciso = (v: number) =>
    Number.isFinite(v) && Math.abs(v - Math.round(v * 100) / 100) < 1e-9;
  if (
    !preciso(p.importo) || !preciso(p.iva) ||
    p.righe.some((r) => !preciso(r.prezzo_netto)) ||
    p.rate.some((r) => !preciso(r.percentuale))
  ) throw new ToolError("Usa al massimo due decimali per euro e percentuali.");
  const righe = p.righe.map((r, position) => ({
    position,
    name: r.nome.trim(),
    quantity: r.quantita,
    unita_misura: r.unita.trim(),
    unit_price: r.prezzo_netto,
    vat_rate: p.iva,
    status: "da_ordinare",
  }));
  const somma = righe.reduce(
    (s, r) =>
      s + Math.round((r.quantity * r.unit_price + Number.EPSILON) * 100),
    0,
  );
  if (somma !== Math.round(p.importo * 100)) {
    throw new ToolError(
      "La somma delle righe non coincide con l’imponibile. Verifica prezzi e quantità.",
    );
  }
  const fiscale = calcolaIvaContratto(p.importo, p.iva);
  const modello = normalizzaTipi(
    p.rate.map((r) => ({
      nome: r.nome.trim(),
      percent: r.percentuale,
      evento: "data_fissa",
      tipo: "deposit",
      numero: null,
      preavviso: 7,
    })),
  );
  if (
    controllaPiano(modello) ||
    p.rate.reduce((s, r) => s + Math.round(r.percentuale * 100), 0) !== 10000
  ) throw new ToolError("Le rate devono sommare esattamente 100%.");
  let precedente = "";
  for (const r of p.rate) {
    if (!r.scadenza) continue;
    if (!dataReale(r.scadenza) || r.scadenza < precedente) {
      throw new ToolError("Verifica date e ordine delle scadenze.");
    }
    precedente = r.scadenza;
  }
  const calcolate: {
    amount: number;
    label: string;
    type: string;
    position: number;
  }[] = rateDaModello({ righe: modello }, fiscale.gross);
  const rate = calcolate.map((r, i) => ({
    ...r,
    expected_date: p.rate[i].scadenza ?? null,
  }));
  if (
    rate.some((r) => r.amount <= 0) ||
    rate.reduce((s, r) => s + Math.round(r.amount * 100), 0) !==
      Math.round(fiscale.gross * 100)
  ) {
    throw new ToolError(
      "Rate non riconciliate al centesimo. Modifica le percentuali.",
    );
  }
  const nomi = new Set<string>();
  const fasi = p.fasi.map((f) => {
    const nome = f.nome.trim().replace(/\s+/g, " ");
    if (nomi.has(nome.toLowerCase())) {
      throw new ToolError("Ogni fase deve avere un nome distinto.");
    }
    nomi.add(nome.toLowerCase());
    if (
      (f.data_inizio || f.data_fine) &&
      (!f.data_inizio || !f.data_fine || !dataReale(f.data_inizio) ||
        !dataReale(f.data_fine) || f.data_inizio > f.data_fine)
    ) {
      throw new ToolError(
        "Per ciascuna fase indica entrambe le date in ordine o lasciale entrambe vuote.",
      );
    }
    return {
      nome,
      data_inizio: f.data_inizio ?? null,
      data_fine: f.data_fine ?? null,
      sottofasi: [],
    };
  });
  return { righe, rate, fasi, fiscale };
}
export const COMMESSA_DIRETTA: ToolDef[] = [false, true].map((scrivi) => ({
  name: scrivi ? "salva_commessa_completa" : "anteprima_commessa_diretta",
  description: scrivi
    ? "Salva la nuova commessa diretta mostrata in anteprima. Ripeti dati e revisione identici solo dopo conferma. Nessuna conversione di preventivi."
    : "Prepara una nuova commessa diretta con cliente esistente, righe libere, IVA unica, massimo tre rate percentuali e fasi. Nessun movimento di magazzino o turno. Per un preventivo usa invece la conversione.",
  scope: scrivi ? "orders:write" : "orders:read",
  conferma: scrivi,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      ...baseDiretta,
      ...(scrivi
        ? { revisione: { type: "string", minLength: 64, maxLength: 64 } }
        : {}),
    },
    required: [
      "descrizione",
      "cliente_id",
      "importo",
      "iva",
      "righe",
      "rate",
      "fasi",
      ...(scrivi ? ["revisione"] : []),
    ],
  },
  handler: async (admin, ctx, args) => {
    if (
      !ctx.company_id || !ctx.tokenUtente || ctx.kind !== "oauth" ||
      !ctx.created_by || ctx.ambito !== "azienda" ||
      (scrivi && ctx.livello !== "operativo")
    ) {
      throw new ToolError(
        "Serve un collegamento personale aziendale, operativo per il salvataggio.",
      );
    }
    const az = await resolveCompany(admin, ctx, args);
    const p = args as unknown as PianoDiretto;
    const { righe, rate, fasi, fiscale } = preparaPianoDiretto(p);
    const db = clienteUtente(ctx);
    const { cliente } = await risolviCliente(admin, az.id, {
      id: p.cliente_id,
      nome: "",
    }, false);
    const { data: codice, error } = await db.rpc("prossimo_numero_commessa", {
      p_company_id: az.id,
    });
    const stato = await db.from("order_statuses").select("id,name").eq(
      "company_id",
      az.id,
    )
      .order("is_default", { ascending: false, nullsFirst: false }).order(
        "position",
      ).order("created_at").order("id").limit(1).maybeSingle();
    if (error || !str(codice) || stato.error || !stato.data?.id) {
      throw new ToolError("Verifica numerazione e stato iniziale in EIC.");
    }
    const ordine = {
      company_id: az.id,
      customer_id: cliente.id,
      description: p.descrizione.trim(),
      order_code: codice,
      work_address: p.indirizzo_cantiere?.trim() ?? null,
      current_status_id: stato.data.id,
      total_amount: fiscale.net,
      vat_rate: p.iva,
      payment_type: "standard",
      assigned_to: p.assegna_a_me ? ctx.created_by : null,
      ...installmentsToLegacyColumns(rate),
    };
    const payload = {
      p_ordine: ordine,
      p_righe: righe,
      p_rate: rate,
      p_fasi: fasi,
    };
    const revisione = await sha256Hex(
      canonicalJson({
        grant: ctx.id,
        autore: ctx.created_by,
        cliente: cliente.nome,
        stato: stato.data.name,
        payload,
      }),
    );
    const riepilogo = {
      azienda: az.name,
      cliente: cliente.nome,
      codice,
      stato: stato.data.name,
      descrizione: ordine.description,
      cantiere: ordine.work_address,
      responsabile: ordine.assigned_to ? "utente collegato" : null,
      imponibile: fiscale.net,
      aliquota: p.iva,
      iva_eur: fiscale.vat,
      totale_ivato: fiscale.gross,
      righe,
      rate,
      fasi,
      da_completare: {
        scadenze: rate.filter((r) => !r.expected_date).map((r) => r.label),
        date_fasi: fasi.filter((f) => !f.data_inizio).map((f) => f.nome),
      },
      nota:
        "Rate sul totale IVA inclusa. Righe da ordinare, costi da verificare. Nessun turno o ordine fornitore generato.",
    };
    if (!scrivi) return { ...riepilogo, revisione, salvata: false };
    if (args.revisione !== revisione) {
      throw new ToolError(
        "Anteprima cambiata. Verifica se esiste già la commessa, poi richiedi una nuova anteprima e conferma.",
      );
    }
    const esito = await db.rpc("mcp_commessa_completa", {
      ...payload,
      p_request: ctx.requestId,
    });
    if (esito.error || !esito.data?.id || esito.data.verificata !== true) {
      throw new ToolError(
        `Salvataggio non verificato. Cerca ${codice} prima di riprovare, conserva lo stesso request_id.`,
      );
    }
    return {
      ...riepilogo,
      salvata: true,
      commessa_id: esito.data.id,
      apri: `${URL_APP}/azienda/ordini/${esito.data.id}`,
    };
  },
}));
