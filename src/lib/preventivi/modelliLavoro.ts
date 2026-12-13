import { interventiStandard } from "./interventiStandard";
import { PACCHETTI_BAGNO } from "@/lib/bagni/pacchetti";
import { SEED_LISTINO as bgn } from "@/lib/bagni/seedListino";
import { SEED_LISTINO as rst } from "@/lib/ristrutturazione/seedListino";
import { SEED_LISTINO as clm } from "@/lib/climatizzazione/seedListino";
import { SEED_LISTINO as tet } from "@/lib/tetti/seedListino";
import { SEED_LISTINO as ele } from "@/lib/elettrico/seedListino";
import { SEED_LISTINO as idr } from "@/lib/termoidraulico/seedListino";
import { SEED_LISTINO as pav } from "@/lib/pavimenti/seedListino";
import { SEED_LISTINO as pis } from "@/lib/piscine/seedListino";
import { quantitaDaMisure, type MisurePreventivo } from "./misurePreventivo";
import type { QuoteItemPro } from "@/types/quoteItem";
import { centesimiCosto, soldi } from "./analisiCosti";
const euro = (n: number) => soldi(centesimiCosto(n));

export const settori = {
  bgn: "Bagno",
  rst: "Ristrutturazione",
  clm: "Climatizzazione",
  tet: "Tetto",
  ele: "Elettrico",
  idr: "Termoidraulica",
  pav: "Pavimenti",
  pis: "Piscina",
};
export type Settore = keyof typeof settori;
export const regole = {
  manuale: "Quantità libera",
  piano: "Superficie (lunghezza × larghezza)",
  pareti: "Pareti nette",
  rivestimento: "Pareti rivestite",
  superfici: "Pareti e soffitto",
  perimetro: "Perimetro",
  volume: "Volume",
};
type Regola = keyof typeof regole;
export const modi = {
  interna: "Squadra interna",
  subappalto: "Subappalto completo",
  fornitura: "Solo fornitura",
  posa: "Solo posa",
  cliente: "Materiale del cliente",
};
export type Riga = {
  nome: string;
  um: string;
  settore: Settore;
  regola: Regola;
  q: number;
  materiali: number;
  lavoro: number;
  extra: number;
  modo: keyof typeof modi;
  inclusa: boolean;
  sfrido: boolean;
  costo?: number;
  vendita?: number;
  venditaAziendale?: number;
  risorse?: import("./analisiCosti").RisorsaCosto[];
  fonte?: string;
  origine?: string;
  riferimento?: NonNullable<
    import("./provenienzaPrezzo").ProvenienzaPrezzo["reference"]
  >;
};
export const base = {
  lunghezza: 3,
  larghezza: 2,
  altezza: 2.7,
  rivestimento: 2.1,
  aperture: 0,
  vaniRivestiti: 0,
  sfrido: 10,
};
export type Misure = typeof base;
export type Modello = { nome: string; righe: Riga[]; misure?: Misure };
const nuova = (
  settore: Settore,
  nome: string,
  um: string,
  materiali: number,
  lavoro: number,
  regola: Regola = "manuale",
  q = 1,
): Riga => ({
  settore,
  nome,
  um,
  materiali,
  lavoro,
  regola,
  q,
  extra: 0,
  inclusa: true,
  modo: "interna",
  sfrido: false,
});
const capitoli = { bgn, rst, clm, tet, ele, idr, pav, pis };
export const raccolte: Modello[] = (Object.keys(capitoli) as Settore[]).flatMap(
  (s) =>
    capitoli[s].map((c) => ({
      nome: settori[s] + " · " + c.nome,
      righe: c.voci.map((v) => ({
        ...nuova(
          s,
          v.descrizione,
          v.unita_misura,
          v.costo_materiali,
          v.costo_manodopera,
        ),
        inclusa: false,
      })),
    })),
);
const bagni = PACCHETTI_BAGNO.map((p) => ({
  nome: "Bagno " + p.label,
  misure: { ...base, rivestimento: p.voci.find((v) => v.q > 10)!.q / 10 },
  righe: p.voci.map((v) => ({
    ...nuova(
      "bgn",
      v.descrizione.replace(/ fino a h .*$/, ""),
      v.um,
      v.cm,
      v.cl,
      v.um !== "mq" ? "manuale" : v.q > 10 ? "rivestimento" : "piano",
      v.q,
    ),
    sfrido: v.capitolo === "Rivestimenti",
    inclusa: !v.descrizione.includes("opzionale"),
  })),
}));
function opera(prefisso: string, regola: Regola = "manuale", q = 1) {
  const v = rst
    .flatMap((c) => c.voci)
    .find((r) => r.descrizione.startsWith(prefisso));
  if (!v) throw new Error("Voce standard assente " + prefisso);
  return nuova(
    "rst",
    v.descrizione,
    v.unita_misura,
    v.costo_materiali,
    v.costo_manodopera,
    regola,
    q,
  );
}
const interni = [
  opera("Massetto autolivellante", "piano"),
  { ...opera("Fornitura e posa gres", "piano"), sfrido: true },
  opera("Posa di battiscopa", "perimetro"),
  opera("Punto luce"),
  opera("Punto presa", "manuale", 3),
  opera("Fornitura e posa porta interna"),
  opera("Rasatura a gesso", "superfici"),
  opera("Applicazione di fondo", "superfici"),
  opera("Tinteggiatura di pareti", "superfici"),
];
export const modelli: Modello[] = [
  ...bagni,
  {
    nome: "Ristrutturazione · ambiente completo",
    righe: [
      opera("Rimozione di pavimento", "piano"),
      opera("Trasporto e smaltimento", "piano"),
      ...interni,
    ],
  },
  { nome: "Nuova costruzione · interni al grezzo", righe: interni },
  {
    nome: "Nuova costruzione · opere strutturali da computo",
    righe: [
      "Scavo di sbancamento",
      "Magrone di fondazione",
      "Calcestruzzo per fondazioni",
      "Acciaio di armatura",
      "Casseforme per getti",
      "Calcestruzzo in elevazione",
      "Solaio strutturale",
      "Tamponamento esterno",
    ].map((n, i) =>
      nuova(
        "rst",
        n,
        ["mc", "mc", "mc", "kg", "mq", "mc", "mq", "mq"][i],
        0,
        0,
        "manuale",
        0,
      ),
    ),
  },
  ...interventiStandard(raccolte),
  {
    nome: "Cappotto termico · singola facciata da quotare",
    righe: [
      "Preparazione del supporto esterno",
      "Fornitura e posa isolante da capitolato con fissaggi",
      "Rasatura armata con rete",
      "Fondo e finitura esterna",
    ]
      .map((n) => nuova("rst", n, "mq", 0, 0, "piano"))
      .concat([nuova("rst", "Ponteggio e allestimento", "corpo", 0, 0)]),
  },
  {
    nome: "Subappalto · posa a misura da quotare",
    righe: [
      {
        ...nuova("pav", "Posa pavimentazione", "mq", 0, 0, "piano"),
        modo: "subappalto",
      },
    ],
  },
  ...raccolte,
];
export function daPreventivo(righe: QuoteItemPro[]): Modello {
  const primo = righe.find((r) => r.misureComputo?.modello)?.misureComputo
    ?.modello?.misure;
  function compatibile(r: QuoteItemPro) {
    const m = r.misureComputo?.modello;
    if (
      !primo ||
      !m ||
      !r.misureComputo?.attive ||
      Object.keys(primo).some(
        (k) => primo[k as keyof Misure] !== m.misure[k as keyof Misure],
      )
    )
      return;
    const riletta = misura(
      primo,
      nuova(m.settore, r.name, r.unit_of_measure, 0, 0, m.regola),
    );
    if (riletta === r.quantity) return m;
  }
  return {
    misure: primo,
    nome: "Copia delle lavorazioni del preventivo aperto",
    righe: righe
      .filter(
        (r) =>
          !["nota", "sconto", "subtotale"].includes(r.item_category) &&
          r.name.trim(),
      )
      .map((r) => ({
        ...nuova(
          compatibile(r)?.settore ?? "rst",
          r.name,
          r.unit_of_measure,
          0,
          0,
          compatibile(r)?.regola ?? "manuale",
          r.quantity ?? 0,
        ),
        inclusa: false,
        costo: r.prezzo_acquisto ?? undefined,
        vendita: r.unit_price ?? undefined,
        fonte: "Copia da preventivo",
        origine: r.analisi_riga_id ?? r.id,
      })),
  };
}
function dettaglio(m: Misure, r: Riga): MisurePreventivo | undefined {
  if (r.regola === "manuale") return;
  const p = "2*(" + m.lunghezza + "+" + m.larghezza + ")";
  const area = m.lunghezza + "*" + m.larghezza;
  const muri = p + "*" + m.altezza + "-" + m.aperture;
  const formula = {
    piano: area,
    pareti: muri,
    rivestimento: p + "*" + m.rivestimento + "-" + m.vaniRivestiti,
    superfici: muri + "+" + area,
    volume: area + "*" + m.altezza,
    perimetro: p,
  }[r.regola];
  return {
    attive: true,
    manuale: r.q,
    modello: { settore: r.settore, regola: r.regola, misure: { ...m } },
    righe: [
      {
        id: "misura-modello",
        descrizione: regole[r.regola],
        parti: "",
        lunghezza: "",
        larghezza: "",
        altezza: "",
        formula,
      },
    ],
  };
}
export function misura(m: Misure, r: Riga) {
  const p = 2 * (m.lunghezza + m.larghezza),
    pareti = p * m.altezza - m.aperture;
  if (
    r.regola !== "manuale" &&
    (!Object.values(m).every((n) => Number.isFinite(n) && n >= 0 && n <= 1e6) ||
      !(m.larghezza > 0 && m.lunghezza > 0) ||
      m.aperture < 0 ||
      m.vaniRivestiti < 0 ||
      m.altezza <= 0 ||
      pareti < 0)
  )
    return NaN;
  if (
    r.regola === "rivestimento" &&
    (m.rivestimento > m.altezza ||
      m.vaniRivestiti > m.aperture ||
      m.aperture - m.vaniRivestiti > p * (m.altezza - m.rivestimento) + 1e-8)
  )
    return NaN;
  const d = dettaglio(m, r);
  return d ? (quantitaDaMisure(d) ?? NaN) : euro(r.q);
}
export type Politica = {
  struttura: number;
  riserva: number;
  minimo: number;
  obiettivo: number;
  sconto: number;
};
const sopra = (n: number) => Math.ceil(n * 100 - 1e-8) / 100;
export function simula(costo: number, p: Politica, prezzo?: number) {
  const pieno = euro(costo * (1 + (p.struttura + p.riserva) / 100));
  const minimo = sopra(pieno / (1 - p.minimo / 100)),
    target = sopra(pieno / (1 - p.obiettivo / 100));
  const listino = euro(prezzo ?? target),
    netto = euro(listino * (1 - p.sconto / 100));
  const valido =
    [...Object.values(p), costo, listino, netto, pieno, minimo, target].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e9,
    ) &&
    p.minimo <= p.obiettivo &&
    p.obiettivo < 100 &&
    p.sconto < 100 &&
    p.sconto === euro(p.sconto) &&
    netto > 0 &&
    costo > 0;
  return {
    valido,
    pieno,
    minimo,
    target,
    listino,
    netto,
    scontoMassimo:
      listino > 0
        ? Math.max(0, Math.floor(10000 * (1 - minimo / listino) + 1e-8) / 100)
        : 0,
  };
}
export function calcola(r: Riga, m: Misure, p: Politica) {
  const q = misura(m, r);
  const coeff =
    r.sfrido &&
    ["interna", "fornitura"].includes(r.modo) &&
    r.costo === undefined
      ? 1 + m.sfrido / 100
      : 1;
  const materiali = ["posa", "cliente"].includes(r.modo)
    ? 0
    : r.materiali * coeff;
  const lavoro = r.modo === "fornitura" ? 0 : r.lavoro;
  const costo = euro(
    (r.costo ?? (r.modo === "subappalto" ? 0 : materiali + lavoro)) + r.extra,
  );
  const prezzi = simula(costo, p, r.vendita);
  const valido =
    prezzi.valido &&
    [q, r.materiali, r.lavoro, r.extra, m.sfrido].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e6,
    ) &&
    q > 0 &&
    !!r.nome.trim() &&
    !!r.um.trim() &&
    q * prezzi.listino <= 1e9 &&
    (r.costo !== undefined
      ? r.costo > 0
      : r.modo !== "subappalto" && materiali + lavoro > 0);
  return {
    ...prezzi,
    importo: euro(q * prezzi.listino * (1 - p.sconto / 100)),
    q,
    costo,
    consumo: Number((q * coeff).toFixed(3)),
    valido,
  };
}
export function prepara(
  modello: Modello,
  m: Misure,
  p: Politica,
  iva: number,
): QuoteItemPro[] {
  return modello.righe
    .filter((r) => r.inclusa)
    .map((r, i): QuoteItemPro => {
      const a = calcola(r, m, p);
      if (!a.valido || a.netto < a.minimo)
        throw new Error("Rivedi costi e margine minimo.");
      const modo = r.modo === "interna" ? "" : " · " + modi[r.modo];
      return {
        name: r.nome + modo,
        ...(r.fonte === "Regione Toscana · Firenze 2026" && r.origine?.startsWith("TOS26_")
          ? { codice_analisi_regionale: r.origine } : {}),
        misureComputo: dettaglio(m, r),
        description:
          r.regola === "rivestimento"
            ? "Altezza rivestimento " + m.rivestimento + " m"
            : "",
        unit_price: a.listino,
        unit_of_measure: r.um,
        quantity: a.q,
        prezzo_acquisto: a.costo,
        discount_percent: p.sconto,
        vat_rate: iva,
        sort_order: i,
        item_type: r.modo === "fornitura" ? "product" : "service",
        item_category: r.modo === "fornitura" ? "prodotto" : "posa",
        is_optional: false,
        mostra_nel_pdf: true,
        analisi_riga_id: crypto.randomUUID(),
        provenienza_prezzo: {
          version: 1,
          origin:
            r.riferimento && r.vendita === r.riferimento.price
              ? "catalogue"
              : r.vendita !== undefined &&
                  r.vendita === r.venditaAziendale &&
                  r.fonte === "Listino aziendale"
                ? "company"
                : r.vendita !== undefined
                  ? "manual"
                  : "estimate",
          manualOverride: r.riferimento
            ? r.vendita !== r.riferimento.price
            : r.vendita !== undefined &&
              (r.vendita !== r.venditaAziendale ||
                r.fonte !== "Listino aziendale"),
          reference: r.riferimento ?? null,
          acquiredAt: new Date().toISOString(),
          basis: [
            modello.nome,
            r.fonte ?? "Stima indicativa",
            r.origine,
            regole[r.regola],
          ]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 1000),
        },
      };
    });
}
