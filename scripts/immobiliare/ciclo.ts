import {
  calcolaPianoEconomico,
  numeriPerInvestitori,
  type VocePiano,
  type RigaReale,
} from "@/lib/orders/generali/pianoConti";
import {
  calcolaInvestitori,
  numeriDalPiano,
  type Fonte,
  type Movimento,
} from "@/lib/orders/generali/investitoriConti";
import {
  cassaOperazione,
  type PagamentoEffettivo,
} from "@/lib/orders/generali/cassaOperazione";
import {
  riconciliaRiga,
  type FatturaFornitura,
} from "@/lib/orders/generali/controlloForniture";
import { leggiElencoUnita } from "@/lib/orders/generali/unita";
import {
  pagamentiUnita,
  riepilogoVendite,
} from "@/lib/orders/generali/unitaConti";

// Base demo anonimizzata. Sequenza temporale, costi, fonti e nuove vendite sono ipotesi locali.
const immobili = [
  { sigla: "A1", mq: 85, prezzo: 185000, stato: "prenotata", versato: 0 },
  {
    sigla: "A2",
    mq: 105,
    prezzo: 192000,
    stato: "compromesso",
    versato: 19200,
  },
  { sigla: "A3", mq: 120, prezzo: 225000, stato: "libera", versato: 0 },
  { sigla: "B1", mq: 62, prezzo: 210000, stato: "rogitata", versato: 189000 },
];
export const scenari = [
  "Base",
  "Lavori +10%",
  "Saldo A3 in ritardo",
  "Vendita A3 rinviata",
] as const;
export type Scenario = (typeof scenari)[number];
export function ciclo(scenario: Scenario) {
  const oggi = "2026-01-31";
  const ordine = {
    id: "r",
    purchase_order_id: "ordine",
    description: "Lavori a corpo",
    quantity: 10,
    quantity_received: 10,
    unit_price: scenario === "Lavori +10%" ? 28600 : 26000,
    discount_percent: 0,
    line_total: null as number | null,
  };
  const consegne = ["strutture", "finiture"].map((id) => ({
    id,
    ddt_ricezione_id: id,
    purchase_order_item_id: "r",
    quantita: 5,
    prezzo_unitario: ordine.unit_price,
    importo: 5 * ordine.unit_price,
  }));
  const fatture: FatturaFornitura[] = consegne.map((d) => ({
    id: d.id,
    numero_fattura: d.id,
    company_cost_id: d.id,
    purchase_order_id: "ordine",
    tipo_documento: "TD01",
    imponibile_totale: d.importo,
    stato: "contabilizzata",
    updated_at: oggi,
    righe: [
      {
        purchase_order_item_id: "r",
        quantita: 5,
        prezzo_unitario: ordine.unit_price,
        prezzo_totale: d.importo,
      },
    ],
  }));
  const parziale = riconciliaRiga(ordine, consegne, fatture.slice(0, 1));
  const completo = riconciliaRiga(ordine, consegne, fatture);
  const anagrafica = (fine: boolean) =>
    leggiElencoUnita({
      permessi: { importi: true, costi: true, margini: true },
      modello: "sviluppo",
      figlie: immobili.map((u) => {
        const venduta =
          fine && !(u.sigla === "A3" && scenario === "Vendita A3 rinviata");
        const movimenti = u.versato
          ? [
              {
                id: u.sigla + "-anticipo",
                tipo: "acconto",
                importo: u.versato,
                data: "2025-08-01",
              },
            ]
          : [];
        if (
          venduta &&
          !(scenario === "Saldo A3 in ritardo" && u.sigla === "A3")
        )
          movimenti.push({
            id: u.sigla + "-saldo",
            tipo: "saldo",
            importo: u.prezzo - u.versato,
            data: "2025-12-15",
          });
        return {
          order_id: u.sigla,
          unita: {
            sigla: u.sigla,
            mq_commerciali: u.mq,
            prezzo_listino: u.prezzo,
            prezzo_trattato: u.stato === "compromesso" ? u.prezzo : null,
            stato: venduta ? "rogitata" : u.stato,
            prezzo_rogito: venduta || u.stato === "rogitata" ? u.prezzo : null,
            movimenti,
          },
        };
      }),
    })!;
  const iniziale = anagrafica(false),
    finale = anagrafica(true);
  const vendite = riepilogoVendite(finale);
  const costi = [
    {
      id: "terreno",
      nome: "Acquisto area",
      previsto: 200000,
      importo: 200000,
      data: "2025-01-10",
    },
    {
      id: "progettazione",
      nome: "Tecnici e progettazione",
      previsto: 40000,
      importo: 40000,
      data: "2025-03-10",
    },
    {
      id: "costruzione",
      nome: "Lavori",
      previsto: 260000,
      importo: completo.fatturato!,
      data: "2025-07-10",
    },
    {
      id: "finanziari",
      nome: "Interessi mutuo",
      previsto: 12000,
      importo: 12000,
      data: "2026-01-01",
    },
  ] as const;
  const voci: VocePiano[] = [
    ...costi.map((c) => ({
      id: c.id,
      tipo: "costo" as const,
      categoria: c.id,
      descrizione: c.nome,
      importo: c.previsto,
      mese: c.data.slice(0, 7),
    })),
    {
      id: "vendite",
      tipo: "ricavo" as const,
      categoria: "vendite" as const,
      descrizione: "Vendite a listino",
      importo: immobili.reduce((n, u) => n + u.prezzo, 0),
      mese: "2025-12",
    },
  ].map((v, ordine): VocePiano => ({
    ...v,
    durataMesi: 1,
    figliaId: null,
    categorieCosto: [],
    aFinire: null,
    nota: null,
    ordine,
    origineId: null,
  }));
  const righe: RigaReale[] = costi.map((c) => ({
    id: c.id,
    fonte: c.id === "finanziari" ? "debito" : "spesa",
    rifId: c.id,
    orderId: "g",
    data: c.data,
    tipo: "costo",
    chiave: c.id,
    categoria: c.id,
    descrizione: c.nome,
    importo: c.importo,
    voceId: c.id,
  }));
  for (const u of finale.unita.filter((u) => u.stato === "rogitata"))
    righe.push({
      id: u.sigla,
      fonte: "fattura",
      rifId: u.sigla,
      orderId: u.sigla,
      data: "2025-12-15",
      tipo: "ricavo",
      chiave: "vendite",
      categoria: "vendite",
      descrizione: u.sigla,
      importo: u.rogito!,
      voceId: "vendite",
    });
  const incassi = finale.unita.flatMap((u) =>
    u.movimenti.map((m) => ({
      fatturaId: u.sigla,
      data: m.data,
      importo: m.importo!,
    })),
  );
  const chiusa =
    finale.unita.every(
      (u) => u.stato === "rogitata" && pagamentiUnita(u).residuo === 0,
    ) && completo.residuoOrdine === 0;
  const piano = calcolaPianoEconomico({
    oggi,
    generaleId: "g",
    immobiliare: true,
    chiusa,
    voci,
    righe,
    incassi,
    figlie: immobili.map((u) => ({
      id: u.sigla,
      nome: u.sigla,
      importo: u.prezzo,
    })),
    unita: new Map(
      immobili.map((u) => [
        u.sigla,
        { mq: u.mq, millesimi: null as number | null },
      ]),
    ),
  });
  const fonti: Fonte[] = (["propri", "capitale", "banca"] as const).map(
    (tipo, ordine): Fonte => ({
      id: tipo,
      tipo,
      nome: ["Impresa", "Socio", "Mutuo"][ordine],
      soggetto: "societa",
      clienteId: null,
      email: null,
      impegno: tipo === "banca" ? 300000 : 100000,
      quotaUtilePct: tipo === "capitale" ? 25 : tipo === "propri" ? 75 : null,
      tassoPct: tipo === "banca" ? 4 : null,
      dataInizio: "2025-01-01",
      scadenza: "2026-01-01",
      nota: null,
      ordine,
    }),
  );
  const movimenti: Movimento[] = [];
  function movimento(
    fonteId: string,
    tipo: Movimento["tipo"],
    importo: number,
    data: string,
  ) {
    movimenti.push({
      id: fonteId + tipo,
      fonteId,
      tipo,
      importo,
      data,
      nota: null,
    });
  }
  for (const f of fonti) movimento(f.id, "versamento", f.impegno, "2025-01-01");
  movimento("banca", "interessi", 12000, "2026-01-01");
  movimento("banca", "rimborso", 300000, "2026-01-01");
  const numeri = numeriDalPiano(
    numeriPerInvestitori(piano),
    piano.confronto.costi,
  );
  const prima = calcolaInvestitori({ fonti, movimenti, numeri, oggi });
  if (chiusa)
    for (const f of prima.fonti.filter((x) => x.fonte.tipo !== "banca")) {
      movimento(f.fonte.id, "rimborso", f.versato, "2026-01-15");
      movimento(f.fonte.id, "distribuzione", f.rendimento.stima, "2026-01-31");
    }
  const investitori = calcolaInvestitori({ fonti, movimenti, numeri, oggi });
  const registrati: PagamentoEffettivo[] = [];
  function pagamento(
    id: string,
    entry_date: string,
    amount: number,
    direction: string,
  ) {
    registrati.push({
      id,
      entry_date,
      amount,
      direction,
      category: "operazione",
      reversal_of: null,
      notes: null,
    });
  }
  for (const c of costi.slice(0, 2))
    pagamento(c.id, c.data, c.importo, "uscita");
  fatture.forEach((f, i) =>
    pagamento(
      f.id,
      i ? "2025-07-10" : "2025-05-10",
      f.imponibile_totale!,
      "uscita",
    ),
  );
  incassi.forEach((m, k) => pagamento("i" + k, m.data, m.importo, "entrata"));
  const cassa = cassaOperazione({ oggi, registrati, previsti: [], movimenti });
  let saldo = 0;
  const mesi = cassa.righe.map((m) => {
    const netto =
      m.incassato - m.pagato + m.versato - m.rimborsato - m.oneriFinanziari;
    saldo += netto;
    return {
      mese: m.mese,
      entrate: (m.incassato + m.versato) / 100,
      uscite: (m.pagato + m.rimborsato + m.oneriFinanziari) / 100,
      saldo: saldo / 100,
    };
  });
  return {
    iniziale,
    finale,
    vendite,
    chiusa,
    costi,
    parziale,
    completo,
    piano,
    investitori,
    movimenti,
    mesi,
    picco: Math.max(0, ...mesi.map((m) => -m.saldo)),
    saldo: saldo / 100,
  };
}
