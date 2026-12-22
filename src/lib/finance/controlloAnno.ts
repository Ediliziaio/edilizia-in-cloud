import { calcolaTotaliCE, SCHEMA_CE } from "@/lib/controlloGestione/budgetCE";
import type { CEriclassificato } from "@/hooks/controlloGestione/useCEriclassificato";

export type CedolinoVerifica = {
  employee_id: string | null;
  mese: number | null;
  stato: string | null;
  lordo: number | null;
  contributi_datore: number | null;
  mensilita?: string | null;
};
function cent(v: unknown) {
  if (v == null || v === "" || !Number.isFinite(Number(v)))
    throw Error("Importo mancante");
  return Math.round(Number(v) * 100);
}
export function verificaConsuntivo(
  d: CEriclassificato,
  company: string,
  anno: number,
  mese: number,
) {
  if (
    d.meta?.company_id !== company ||
    Number(d.meta.anno) !== anno ||
    Number(d.meta.mese_da) !== mese ||
    Number(d.meta.mese_a) !== mese ||
    d.meta.modalita !== "consuntivo"
  )
    throw Error("Periodo o azienda errati");
  const v: Record<string, number> = {};
  for (const r of d.voci) {
    if (Object.hasOwn(v, r.codice)) throw Error("Voce ripetuta");
    v[r.codice] = cent(r.valore);
  }
  if (SCHEMA_CE.some((r) => !Object.hasOwn(v, r.codice)))
    throw Error("Conto economico incompleto");
  const calcolo = calcolaTotaliCE(v);
  const scarti = SCHEMA_CE.filter(
    (r) => r.tipo !== "voce" && calcolo[r.codice] !== v[r.codice],
  ).map((r) => r.codice);
  return {
    mese,
    ricavi: v["01"],
    venduto: v.C,
    primoMargine: v.D,
    personale: v["06"],
    sospesi: v["08b"],
    mol: v.E,
    netto: v.L,
    scarti,
  };
}

export function controlloBozze(righe: CedolinoVerifica[], mese: number) {
  const delMese = righe.filter((r) => r.mese === mese);
  const definitivi = delMese.filter(
    (r) => r.stato === "emesso" || r.stato === "pagato",
  );
  const bozze = delMese.filter((r) => r.stato === "bozza");
  // La tredicesima è un'altra busta: si confronta con la sua, non con lo stipendio dello stesso mese.
  const busta = (r: CedolinoVerifica) => `${r.employee_id}|${r.mensilita ?? "ordinaria"}`;
  const persone = new Set(definitivi.map(busta));
  let incompleto = false,
    lordo = 0,
    oneri = 0,
    tfr = 0;
  for (const r of bozze) {
    if (
      !r.employee_id ||
      persone.has(busta(r)) ||
      r.lordo == null ||
      r.contributi_datore == null ||
      !Number.isFinite(r.lordo) ||
      !Number.isFinite(r.contributi_datore) ||
      r.lordo <= 0 ||
      r.contributi_datore < 0
    ) {
      incompleto = true;
      continue;
    }
    persone.add(busta(r));
    lordo += cent(r.lordo);
    oneri += cent(r.contributi_datore);
    tfr += Math.round((cent(r.lordo) * 2) / 27);
  }
  return {
    bozze: bozze.length,
    definitivi: definitivi.length,
    stima: incompleto ? null : lordo + oneri + tfr,
    lordo,
    oneri,
    tfr,
  };
}
export function coperturaCedolini(
  dipendenti: { employeeId: string; lordoMensile: number }[],
  righe: CedolinoVerifica[],
  mese: number,
) {
  const conCedolino = new Set<string>();
  const doppi = new Set<string>();
  const lordi = new Map(dipendenti.map((d) => [d.employeeId, d.lordoMensile]));
  for (const r of righe) {
    if (
      r.mese !== mese ||
      !r.employee_id ||
      !["bozza", "emesso", "pagato"].includes(r.stato ?? "")
    )
      continue;
    conCedolino.add(r.employee_id);
    const riferimento = lordi.get(r.employee_id);
    if (
      r.stato === "bozza" &&
      r.lordo != null &&
      riferimento &&
      riferimento > 0 &&
      cent(r.lordo) === 2 * cent(riferimento)
    )
      doppi.add(r.employee_id);
  }
  const mancanti = dipendenti.filter((d) => !conCedolino.has(d.employeeId));
  return {
    senza: mancanti.length,
    senzaImporto: mancanti.filter((d) => !(d.lordoMensile > 0)).length,
    doppi: doppi.size,
  };
}
export function molConBozze(
  mol: number,
  personale: number,
  p: ReturnType<typeof controlloBozze>,
) {
  return personale === 0 && p.definitivi === 0 && p.bozze > 0 && p.stima != null
    ? mol - p.stima
    : null;
}
