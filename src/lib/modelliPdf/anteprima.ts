import type {
  AziendaDocumento,
  DocumentoOperativo,
  TipoDocumentoOperativo,
} from "@/lib/documentiOperativi/modello";
import type { ContenutoVero } from "./documentiVeri";
import type { ModelloPdf, RaggruppamentoPeriodo, TipoModelloPdf } from "./catalogo";
/** Cosa mostrare nell'anteprima: un ordine coi prezzi, uno mandato a prezzi da confermare, uno che occupa più pagine. */
export type EsempioAnteprima = "prezzi" | "senza_prezzi" | "lungo";
/** Le stesse righe ripetute, numerate, finché il documento passa alla pagina dopo. */
const allunga = <T extends { descrizione: string }>(righe: T[], volte = 9): T[] =>
  Array.from({ length: volte }, (_, i) => righe.map((r) => (i ? { ...r, descrizione: `${r.descrizione} · ${i + 1}` } : r))).flat();

export function documentoEsempio(
  tipo: TipoDocumentoOperativo,
  esempio: EsempioAnteprima = "prezzi",
): DocumentoOperativo {
  const documento = documentoCorto(tipo);
  if (esempio === "senza_prezzi" && (tipo === "materiali" || tipo === "servizi")) return { ...documento, prezziDaConfermare: true };
  const righe = tipo === "economia" ? documento.righe.map((r) => ({ ...r, gruppo: "Intervento del 06/11/2026" })) : documento.righe;
  return { ...documento, righe: esempio === "lungo" ? allunga(righe) : righe };
}
function documentoCorto(tipo: TipoDocumentoOperativo): DocumentoOperativo {
  return {
    tipo,
    numero: tipo === "richiesta" ? "RDO-ESEMPIO-001" : "DOC-ESEMPIO-001",
    data: "2026-11-06",
    destinatario: {
      nome:
        tipo === "trasporti" || tipo === "economia"
          ? "Cliente di esempio S.r.l."
          : "Fornitore di esempio S.r.l.",
      indirizzo: "Via dei Tigli 24, 20100 Milano MI",
      email: "acquisti@esempio.invalid",
      partitaIva: "00000000000",
    },
    commessa: "C-001 · Ristrutturazione appartamento",
    luogo: "Cantiere Via Roma 18, Milano",
    periodo: "Novembre 2026",
    pagamento: "Bonifico a 30 giorni",
    referente: "Responsabile di cantiere",
    consegna: "2026-11-20",
    note: "Documento di esempio per controllare l’impaginazione del modello.",
    noteConsegna: "Concordare la consegna con il referente di cantiere.",
    righe: [
      {
        descrizione: "Fornitura materiale per le lavorazioni",
        unita: "pz",
        quantita: 12,
        prezzo: 18.5,
        iva: 22,
        data: "2026-11-06",
        carico: "Magazzino principale",
        scarico: "Cantiere Via Roma",
        mezzo: "Autocarro",
        oreUomo: 4,
        oreMezzo: 2,
        ddt: "DDT-001",
      },
      {
        descrizione: "Lavorazione e assistenza in cantiere",
        unita: "ore",
        quantita: 8,
        prezzo: 32,
        iva: 22,
        gruppo: "Manodopera",
        data: "2026-11-07",
        carico: "Fornitore",
        scarico: "Cantiere Via Roma",
        mezzo: "Furgone",
        oreUomo: 8,
        oreMezzo: 1,
        ddt: "DDT-002",
      },
      {
        descrizione: "Nolo di attrezzatura per il sollevamento",
        unita: "giorno",
        quantita: 2,
        prezzo: 65,
        iva: 22,
        gruppo: "Mezzi e noli",
        data: "2026-11-09",
        carico: "Magazzino principale",
        scarico: "Cantiere Via Roma",
        mezzo: "Autogrù",
        oreUomo: 2,
        oreMezzo: 2,
        ddt: "DDT-003",
      },
    ],
  };
}
/** I tre tipi di rendiconto nati col lotto 2 (08/12/2026). */
const RENDICONTI = ["rendiconto_giorno", "rendiconto_periodo", "rendiconto_appalto"] as const;
export const eModelloRendiconto = (tipo: TipoModelloPdf): tipo is (typeof RENDICONTI)[number] =>
  (RENDICONTI as readonly string[]).includes(tipo);

/**
 * Il rendiconto di esempio: un documento di tipo `economia` — titolo, tabella e totali sono quelli —
 * che punta al modello del rendiconto. Il periodo mostra due giornate, così il raggruppamento
 * scelto si vede nell'anteprima mentre si sceglie.
 */
export function rendicontoEsempio(
  tipo: "rendiconto_giorno" | "rendiconto_periodo",
  raggruppamento: RaggruppamentoPeriodo = "giorno",
  esempio: EsempioAnteprima = "prezzi",
): DocumentoOperativo {
  const base = [
    { giorno: "2026-11-06", numero: 12, persona: "Mario Rossi", descrizione: "Mario Rossi", unita: "ora", quantita: 8, prezzo: 34 },
    { giorno: "2026-11-06", numero: 12, persona: "Luca Bianchi", descrizione: "Luca Bianchi", unita: "ora", quantita: 6, prezzo: 31 },
    { giorno: "2026-11-06", numero: 12, persona: null, descrizione: "Miniescavatore", unita: "ora", quantita: 4, prezzo: 45 },
    { giorno: "2026-11-07", numero: 13, persona: "Mario Rossi", descrizione: "Mario Rossi", unita: "ora", quantita: 8, prezzo: 34 },
    { giorno: "2026-11-07", numero: 13, persona: null, descrizione: "Miniescavatore", unita: "ora", quantita: 2, prezzo: 45 },
  ];
  const voci = esempio === "lungo" ? allunga(base) : base;
  const giorni = tipo === "rendiconto_giorno" ? voci.filter((v) => v.giorno === "2026-11-06") : voci;
  const perGiorno = tipo === "rendiconto_giorno" || raggruppamento === "giorno";
  const giornoIt = (d: string) => d.split("-").reverse().join("/");
  const righe = giorni.map((v) => ({
    descrizione: v.descrizione,
    unita: v.unita,
    quantita: v.quantita,
    prezzo: v.prezzo,
    gruppo: perGiorno
      ? `${giornoIt(v.giorno)} · n. ${v.numero}`
      : raggruppamento === "voce" || v.persona
        ? v.descrizione
        : "Mezzi",
    data: v.giorno,
    nota: perGiorno ? null : giornoIt(v.giorno),
  }));
  if (!perGiorno) righe.sort((a, b) => (a.gruppo ?? "").localeCompare(b.gruppo ?? "", "it") || (a.data ?? "").localeCompare(b.data ?? ""));
  return {
    tipo: "economia",
    modelloPdf: tipo,
    rendicontoGiornaliero: true,
    numero: tipo === "rendiconto_giorno" ? "12" : "12-13",
    data: giorni[giorni.length - 1].giorno,
    destinatario: {
      nome: "Committente di esempio S.r.l.",
      indirizzo: "Via dei Tigli 24, 20100 Milano MI",
      partitaIva: "00000000000",
    },
    commessa: "C-001 · Ristrutturazione appartamento",
    periodo: tipo === "rendiconto_giorno" ? "06/11/2026" : "dal 06/11/2026 al 07/11/2026",
    note: "Rendiconto di esempio per controllare l’impaginazione del modello.",
    righe,
  };
}

/** Il rendiconto d'appalto di esempio: due cantieri, ritenuta del 4%, come lo riceve il committente. */
async function anteprimaRendicontoAppalto(config: ModelloPdf, company: AziendaDocumento, esempio: EsempioAnteprima): Promise<Blob> {
  const [{ pdf }, { RendicontoAppaltoPDF }, { raggruppaPerCantiere }, { supabase }, societari] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/components/orders/RendicontoAppaltoPDF"),
    import("@/lib/appalto/fattura"),
    import("@/integrations/supabase/client"),
    import("../../../supabase/functions/_shared/datiSocietari"),
  ]);
  // Il piè di pagina vero dell'azienda, come nel rendiconto reale.
  const righePiede = await societari
    .caricaDatiSocietari(supabase, company.id)
    .then((d) => societari.righeSocietarie(d))
    .catch((): string[] => []);
  const riga = (order_id: string, data: string, descrizione: string, unita_misura: string, prezzo_unitario: number, quantita: number): import("@/lib/appalto/fattura").RigaDaStampare => ({
    id: `${order_id}-${data}-${descrizione}`,
    order_id, data, descrizione, unita_misura, prezzo_unitario, quantita,
    maggiorazione_pct: 0, importo: prezzo_unitario * quantita, extra_contratto: false, note: null,
  });
  const corte = [
    riga("o1", "2026-11-03", "Operaio specializzato", "uomo_giorno", 290, 3),
    riga("o1", "2026-11-10", "Posa cappotto a parete", "mq", 24.5, 120),
    riga("o1", "2026-11-11", "Nolo piattaforma", "giorno", 140, 2),
    riga("o2", "2026-11-12", "Operaio comune", "uomo_giorno", 230, 4),
  ];
  const righe = esempio === "lungo" ? allunga(corte).map((r, i) => ({ ...r, id: `${r.id}-${i}` })) : corte;
  const totale = righe.reduce((s, r) => s + r.importo, 0);
  const ritenuta = Math.round(totale * 4) / 100;
  const blob = await pdf(
    RendicontoAppaltoPDF({
      numero: 1,
      periodoDal: "2026-11-01",
      periodoAl: "2026-11-30",
      statoEtichetta: "Bozza",
      azienda: {
        name: company.business_name || company.name,
        logo_url: company.logo_url ?? null,
        colore: company.brand_primary_color ?? null,
        coloreSecondario: company.brand_secondary_color ?? null,
      },
      committente: {
        ragione_sociale: "Committente di esempio S.r.l.",
        vat_number: "00000000000",
        address: "Via Manzoni 45",
        city: "Milano",
        postal_code: "20121",
        province: "MI",
      },
      contrattoNome: "Appalto lavori edili 2026",
      riferimentoCommittente: "ODA-2026-118",
      cantieri: raggruppaPerCantiere(righe, [
        { id: "o1", order_code: "AP-2026-001", description: "Cappotto palazzina Via Tiraboschi 9" },
        { id: "o2", order_code: "AP-2026-002", description: "Ristrutturazione uffici Via Padova 12" },
      ]),
      totale,
      ritenutaPct: 4,
      ritenuta,
      netto: totale - ritenuta,
      note: "Rendiconto di esempio per controllare l’impaginazione del modello.",
      societarie: righePiede.length ? righePiede : [company.business_name || company.name],
      companyId: company.id,
      modello: config,
    }),
  ).toBlob();
  return blob;
}

const reportEsempio = (tipo: "rapportino" | "fine_lavori", esempio: EsempioAnteprima) => ({
  id: "00000000-0000-4000-8000-000000000001",
  data_lavoro: "2026-11-06",
  ore_lavorate: 8,
  lavoro_completato: tipo === "fine_lavori",
  descrizione_lavori:
    "Posa e controllo dei materiali. Preparazione delle superfici e verifica delle lavorazioni eseguite.",
  autore: { first_name: "Mario", last_name: "Rossi" },
  ordine: {
    order_code: "C-001",
    description: "Ristrutturazione appartamento",
    client_name: "Cliente di esempio",
    work_address: "Via Roma 18, Milano",
  },
  stato: "bozza",
  role_type: "employee",
  presenze: Array.from({ length: esempio === "lungo" ? 12 : 1 }, (_, i) => [
    { nome: `Mario Rossi${i ? ` ${i + 1}` : ""}`, ore: 8 },
    { nome: `Luca Bianchi${i ? ` ${i + 1}` : ""}`, ore: 8 },
    { nome: `Omar Haddad${i ? ` ${i + 1}` : ""}`, ore: 6 },
  ]).flat(),
});

export async function anteprimaModello(
  tipo: TipoModelloPdf,
  config: ModelloPdf,
  company: AziendaDocumento,
  esempio: EsempioAnteprima = "prezzi",
  /** Un documento vero dell'azienda (`documentiVeri.ts`) al posto dei dati di esempio. */
  vero?: ContenutoVero,
): Promise<Blob> {
  if (vero?.genere === "operativo") {
    const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
    return generaPdfOperativo(vero.documento, company, config);
  }
  if (vero?.genere === "appalto") {
    const [{ pdf }, { RendicontoAppaltoPDF }] = await Promise.all([
      import("@react-pdf/renderer"), import("@/components/orders/RendicontoAppaltoPDF"),
    ]);
    return pdf(RendicontoAppaltoPDF({ ...vero.dati, modello: config })).toBlob();
  }
  if (tipo === "rendiconto_appalto") return anteprimaRendicontoAppalto(config, company, esempio);
  if (tipo === "rendiconto_giorno" || tipo === "rendiconto_periodo") {
    const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
    return generaPdfOperativo(rendicontoEsempio(tipo, config.raggruppamentoPeriodo, esempio), company, config);
  }
  if (tipo !== "rapportino" && tipo !== "fine_lavori") {
    const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
    return generaPdfOperativo(documentoEsempio(tipo, esempio), company, config);
  }
  const { renderRapportino } =
    await import("../../../supabase/functions/genera-pdf-rapportino/render");
  const { getBrandingForCompany } =
    await import("../../../supabase/functions/_shared/getBranding");
  const { supabase } = await import("@/integrations/supabase/client");
  const branding = await getBrandingForCompany(supabase, company.id);
  const { bytes } = await renderRapportino(
    {
      modelloPdf: config,
      report: vero?.report ?? reportEsempio(tipo, esempio),
      company: { ...company, name: company.business_name || company.name },
      branding: {
        logoUrl: company.logo_url ?? undefined,
        primaryColor: company.brand_primary_color || branding.primaryColor,
        secondaryColor: company.brand_secondary_color ?? null,
        hidePoweredBy: branding.hidePoweredBy,
        platformName: branding.platformName,
      },
      phases: [],
      punches: [],
      warnings: [],
      ...vero?.attorno,
      revision: "ANTEPRIMA",
      generatedAt: vero ? new Date().toISOString() : "2026-11-06T12:00:00Z",
    },
    async (ref, kind) => {
      if (kind !== "logo") {
        // Foto e firme del rapportino vero: solo file di questa azienda, come nella funzione che lo stampa.
        const { reportAsset } = await import("../../../supabase/functions/genera-pdf-rapportino/model");
        const file = vero && reportAsset(ref, company.id, import.meta.env.VITE_SUPABASE_URL);
        if (!file) return null;
        const { data } = await supabase.storage.from(file.bucket).download(file.path);
        return data ? new Uint8Array(await data.arrayBuffer()) : null;
      }
      const response = await fetch(ref, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) return null;
      return new Uint8Array(await response.arrayBuffer());
    },
  );
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
