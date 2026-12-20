import Papa from "papaparse";
import type { Movimento, Paga } from "./controlloStipendi";
export type RigaDistinta = { nome: string; cent: number };
const normal = (s: string) =>
  s.toLowerCase().trim().split(/\s+/).sort().join(" ");
export function leggiDistinta(csv: string, periodo: string): RigaDistinta[] {
  const r = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
    delimitersToGuess: [";", ",", "\t"],
  });
  const [header, ...rows] = r.data;
  if (
    r.errors.length ||
    header?.map((s) => s.trim().toLowerCase()).join("|") !==
      "beneficiario|importo|periodo" ||
    rows.length < 2 ||
    rows.length > 250
  )
    throw new Error("Usa il modello CSV con 2–250 beneficiari.");
  return rows.map(([nome, importo, mese, ...extra], i) => {
    const parts = /^(\d{1,9})(?:[,.](\d{1,2}))?$/.exec(importo?.trim() || "");
    if (!parts || extra.length || !nome.trim() || mese?.trim() !== periodo)
      throw new Error(
        "Controlla beneficiario, importo e periodo alla riga " + (i + 2),
      );
    const cent =
      Number(parts[1]) * 100 + Number((parts[2] || "").padEnd(2, "0"));
    if (!cent) throw new Error("Importo nullo alla riga " + (i + 2));
    return { nome: nome.trim(), cent };
  });
}
export type Candidato = { h: Paga; nome: string; disponibile: boolean };
export function verificaDistinta(
  rows: RigaDistinta[],
  paghe: Candidato[],
  mov: Movimento[],
) {
  const totale = rows.reduce((s, r) => s + r.cent, 0);
  const names = rows.map((r) => normal(r.nome));
  const righe = rows.map((r, i) => {
    const matches = paghe.filter((p) => normal(p.nome) === names[i]);
    const p = matches[0];
    const motivo =
      names.indexOf(names[i]) !== names.lastIndexOf(names[i])
        ? "Ripetuto nella distinta"
        : !p
          ? "Beneficiario assente"
          : matches.length !== 1
            ? "Omonimo o più cedolini"
            : !p.disponibile
              ? "Controlla scadenza o collegamenti"
              : Math.round((p.h.netto ?? 0) * 100) !== r.cent
                ? "Netto diverso"
                : "";
    return { ...r, motivo, id: p?.h.id, persona: p?.h.employee_id };
  });
  const movimenti = mov.filter((m) => Math.round(-m.amount * 100) === totale);
  return {
    totale,
    righe,
    movimenti,
    pronta:
      rows.length >= 2 &&
      rows.length <= 250 &&
      righe.every((r) => !r.motivo) &&
      movimenti.length > 0,
  };
}
