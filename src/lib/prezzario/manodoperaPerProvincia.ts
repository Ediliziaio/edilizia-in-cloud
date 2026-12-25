/** Dalle tariffe (una riga per qualifica) a una riga per provincia con i quattro costi accanto. */
import Papa from "papaparse";
import { escapeCsvCell } from "@/lib/csvExport";
import { PROVINCE } from "@/lib/crm/provinceItalia";
import { parseItalianNumber } from "@/lib/tariffe/prezziarioImport";
import type { ManodoperaTariffaInput } from "./manodopera";
import type { ManodoperaTariffa, QualificaManodopera } from "./tipi";

export const QUALIFICHE: { id: QualificaManodopera; nome: string; breve: string }[] = [
  { id: "comune", nome: "Operaio comune", breve: "Comune" },
  { id: "qualificato", nome: "Operaio qualificato", breve: "Qualificato" },
  { id: "specializzato", nome: "Operaio specializzato", breve: "Specializzato" },
  { id: "quarto_livello", nome: "Quarto livello", breve: "4° livello" },
];
export const ANNO_MIN = 2000;
export const COSTO_MAX = 500;
export const annoMassimo = () => new Date().getFullYear() + 1;

export interface RigaProvincia {
  chiave: string;
  regione: string;
  /** null = tariffa valida per tutta la regione. */
  sigla: string | null;
  nome: string;
  costi: Partial<Record<QualificaManodopera, number>>;
  fonte: string | null;
  tariffe: ManodoperaTariffa[];
}

type Zona = { regione: string | null; provincia: string | null };

/** La sigla dice già la regione: conta solo quella, così due nomi della stessa regione non fanno doppioni. */
const chiaveZona = ({ regione, provincia }: Zona) => {
  const sigla = (provincia ?? "").trim().toUpperCase();
  return PROVINCE[sigla] ? sigla : `${regione ?? ""}/${sigla}`;
};
export const chiaveTariffa = (r: Zona & { anno: number | null; qualifica: string | null }) =>
  `${chiaveZona(r)}|${r.anno ?? ""}|${r.qualifica ?? ""}`;

export const anniDisponibili = (tariffe: ManodoperaTariffa[]) =>
  [...new Set(tariffe.map((t) => t.anno).filter((a): a is number => a != null))].sort((a, b) => b - a);

/** Tutte le province d'Italia (anche senza costi) più le tariffe regionali o fuori elenco. */
export function manodoperaPerProvincia(tariffe: ManodoperaTariffa[], anno: number): RigaProvincia[] {
  const righe = new Map<string, RigaProvincia>(Object.values(PROVINCE).map((p): [string, RigaProvincia] => [p.sigla, {
    chiave: p.sigla, regione: p.regione, sigla: p.sigla, nome: p.nome, costi: {}, fonte: null, tariffe: [],
  }]));
  for (const t of tariffe) {
    if (t.anno !== anno) continue;
    const chiave = chiaveZona(t);
    const riga: RigaProvincia = righe.get(chiave) ?? {
      chiave, regione: t.regione ?? "Senza regione", sigla: t.provincia, nome: t.provincia || "Tutta la regione", costi: {}, fonte: null, tariffe: [],
    };
    riga.tariffe.push(t);
    riga.fonte ??= t.fonte;
    if (t.qualifica && t.costo_orario != null) riga.costi[t.qualifica] = Number(t.costo_orario);
    righe.set(chiave, riga);
  }
  return [...righe.values()].sort((a, b) =>
    a.regione.localeCompare(b.regione, "it") || Number(a.sigla !== null) - Number(b.sigla !== null) || a.nome.localeCompare(b.nome, "it"));
}

export function mediaCosto(righe: RigaProvincia[], qualifica: QualificaManodopera): number | null {
  const valori = righe.map((r) => r.costi[qualifica]).filter((c): c is number => c !== undefined);
  return valori.length ? valori.reduce((a, b) => a + b, 0) / valori.length : null;
}

/** Riusa l'id delle tariffe già presenti: reimportare o risalvare aggiorna, non fa doppioni. */
export function conId(nuove: ManodoperaTariffaInput[], esistenti: ManodoperaTariffa[]): (ManodoperaTariffaInput & { id: string })[] {
  const ids = new Map(esistenti.map((t) => [chiaveTariffa(t), t.id]));
  const uniche = new Map(nuove.map((r) => [chiaveTariffa(r), r])); // nel file vince l'ultima
  return [...uniche].map(([chiave, r]) => ({ ...r, id: r.id ?? ids.get(chiave) ?? crypto.randomUUID() }));
}

/** Applica una percentuale e lo scrive nella fonte: il costo non è più quello ufficiale. */
export function adegua(tariffe: ManodoperaTariffa[], percento: number): (ManodoperaTariffaInput & { id: string })[] {
  const nota = `adeguata ${percento > 0 ? "+" : ""}${String(percento).replace(".", ",")}%`;
  return tariffe.filter((t) => t.costo_orario != null).map((t) => ({
    id: t.id, regione: t.regione, provincia: t.provincia, anno: t.anno, qualifica: t.qualifica,
    costo_orario: Math.round(Number(t.costo_orario) * (100 + percento)) / 100,
    fonte: t.fonte ? `${t.fonte} · ${nota}` : nota,
  }));
}

const ALIAS: Record<string, QualificaManodopera> = {
  manovale: "comune", "4_livello": "quarto_livello", quarto: "quarto_livello", iv_livello: "quarto_livello",
};

/** CSV con intestazione regione;provincia;anno;qualifica;costo;fonte (separatore ; o ,). */
export function leggiCsv(testo: string): { righe: ManodoperaTariffaInput[]; errori: string[] } {
  const { data } = Papa.parse<Record<string, string>>(testo, {
    header: true, skipEmptyLines: true, transformHeader: (h) => h.trim().toLowerCase(),
  });
  const errori: string[] = [];
  const righe: ManodoperaTariffaInput[] = [];
  data.forEach((rec, i) => {
    const v = (k: string) => (rec[k] ?? "").trim();
    const costoTesto = v("costo") || v("costo_orario");
    if (![v("regione"), v("provincia"), v("anno"), v("qualifica"), costoTesto].some(Boolean)) return;
    const scarta = (motivo: string) => { errori.push(`Riga ${i + 2}: ${motivo}.`); };
    const provincia = v("provincia").toUpperCase() || null;
    const regione = (provincia && PROVINCE[provincia]?.regione) || v("regione");
    const anno = Number(v("anno"));
    const q = v("qualifica").toLowerCase().replace(/\s+/g, "_");
    const qualifica = QUALIFICHE.find((x) => x.id === q)?.id ?? ALIAS[q];
    const costo = parseItalianNumber(costoTesto);
    if (!regione) return scarta("manca la regione");
    if (!Number.isInteger(anno) || anno < ANNO_MIN || anno > annoMassimo()) return scarta(`anno non valido («${v("anno")}»)`);
    if (!qualifica) return scarta(`qualifica non riconosciuta («${v("qualifica")}»)`);
    if (costo === null || costo <= 0 || costo > COSTO_MAX) return scarta(`costo non valido («${costoTesto}»)`);
    righe.push({ regione, provincia, anno, qualifica, costo_orario: costo, fonte: v("fonte") || null });
  });
  return { righe, errori };
}

export function scriviCsv(tariffe: ManodoperaTariffa[]): string {
  const righe = tariffe.map((t) => [
    t.regione, t.provincia, t.anno, t.qualifica, t.costo_orario == null ? "" : String(t.costo_orario).replace(".", ","), t.fonte,
  ].map((c) => escapeCsvCell(c)).join(";"));
  return `\uFEFF${["regione;provincia;anno;qualifica;costo;fonte", ...righe].join("\r\n")}`;
}

export interface CostoUfficiale { provincia: string; anno: number; costi: Partial<Record<QualificaManodopera, number>> }

/** I costi più recenti (non futuri) della provincia; se mancano, quelli validi per tutta la sua regione. */
export function costoUfficialeDi(tariffe: ManodoperaTariffa[], sigla: string, annoCorrente: number): CostoUfficiale | null {
  const provincia = PROVINCE[sigla];
  if (!provincia) return null;
  for (const anno of anniDisponibili(tariffe).filter((a) => a <= annoCorrente)) {
    const righe = manodoperaPerProvincia(tariffe, anno);
    const costi = righe.find((r) => r.chiave === sigla && Object.keys(r.costi).length > 0)?.costi
      ?? righe.find((r) => r.sigla === null && r.regione === provincia.regione)?.costi;
    if (costi && Object.keys(costi).length > 0) return { provincia: provincia.nome, anno, costi };
  }
  return null;
}

/** Con quale qualifica confrontare un operatore: quella scritta nel nome, altrimenti la più bassa. */
export function qualificaDalNome(nome: string): QualificaManodopera {
  const n = nome.toLocaleLowerCase("it");
  if (/quarto livello|4\s*°|iv livello|capo\s?squadra/.test(n)) return "quarto_livello";
  if (/speciali[zs]zat/.test(n)) return "specializzato";
  return /qualificat/.test(n) ? "qualificato" : "comune";
}
