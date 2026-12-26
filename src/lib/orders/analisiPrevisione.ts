import { baseTrattenuta, margineDopoTrattenuta, notaTrattenuta, type TrattenutaConto } from "./ritenutaCommessa";
import type { CostoDellaVoce } from "./filtroDettaglioConto";
import type { PrevisioneAFinire } from "./previsioneAFinire";

export type VistaCosti = "documenti" | "fornitore" | "mese" | "fase";
export function raggruppaCosti(
  righe: { costo: CostoDellaVoce; quota: number }[],
  vista: Exclude<VistaCosti, "documenti">,
  fasi: Map<string, string>,
  date: Map<string, { data: string | null }>,
) {
  const gruppi = new Map<string, { nome: string; cent: number; n: number }>();
  for (const { costo: c, quota } of righe) {
    const mese = (date.get(c.id)?.data ?? c.documento_data)?.slice(0, 7);
    const fase = c.order_work_phase_id;
    const nome =
      vista === "mese"
        ? mese || "Senza data documento"
        : vista === "fase"
          ? fase
            ? fasi.get(fase) || "Fase non disponibile"
            : "Senza fase"
          : c.suppliers?.name || "Senza fornitore";
    const id = vista === "fase" ? fase : vista === "fornitore" ? c.supplier_id : mese;
    const key = id || nome;
    const g = gruppi.get(key) ?? { nome, cent: 0, n: 0 };
    g.n++;
    g.cent += Math.round(quota * 100);
    gruppi.set(key, g);
  }
  return Array.from(gruppi, ([id, g]) => ({ id, ...g })).sort((a, b) =>
    vista === "mese" ? a.nome.localeCompare(b.nome) : b.cent - a.cent,
  );
}

export type Ipotesi = { variazione: number; ore: number; mesi: number; mensile: number | null };
export function scenarioFinale(
  p: PrevisioneAFinire,
  ip: Ipotesi,
  sostituzione?: { key: string; importo: number },
) {
  // La simulazione sostituisce una stima libera. Mai rivalutare un contratto o un costo maturato.
  const cent = (x: number) => Math.round(x * 100);
  if (
    ![ip.variazione, ip.ore, ip.mesi, ip.mensile ?? 0, sostituzione?.importo ?? 0].every(Number.isFinite) ||
    Math.min(ip.variazione, ip.ore) < -100 ||
    ip.mesi < 0 ||
    (ip.mensile ?? 0) < 0 ||
    (sostituzione && (sostituzione.importo < 0 || !p.voci.some((v) => v.key === sostituzione.key))) ||
    p.ricavi.finale == null
  )
    return null;
  let costi = 0;
  for (const v of p.voci) {
    const base = sostituzione?.key === v.key ? sostituzione.importo : v.libero;
    if (base == null || v.consuntivo == null) return null;
    const variazione = v.key === "manodopera" ? ip.ore : ip.variazione;
    costi += cent(v.consuntivo) + cent(v.coperto) + Math.round((cent(base) * (100 + variazione)) / 100);
  }
  const margine = cent(p.ricavi.finale) - costi;
  const struttura =
    p.struttura.finale == null || (ip.mesi && ip.mensile == null)
      ? null
      : cent(p.struttura.finale) + cent(ip.mesi * (ip.mensile ?? 0));
  if (![costi, margine, struttura ?? 0].every(Number.isSafeInteger)) return null;
  return {
    costi: costi / 100,
    margine: margine / 100,
    dopo: struttura == null ? null : (margine - struttura) / 100,
  };
}

export function righeExport(p: PrevisioneAFinire, mostraMargini: boolean, tr?: TrattenutaConto | null) {
  const riga = (label: string, c: typeof p.ricavi) => [
    label,
    c.budget,
    c.consuntivo,
    c.aFinire,
    c.finale,
    c.delta,
  ];
  // Con stime mancanti il finale resta vuoto: accanto va il limite già certo, o la perdita sparisce.
  const limite = (label: string, c: typeof p.ricavi, valore: number | null) =>
    c.finale == null && valore != null ? [[label, null, null, null, valore, null]] : [];
  return [
    ["Voce (€ senza IVA)", "Budget", "Ad oggi", "A finire", "Finale", "Δ finale / budget"],
    riga("Ricavi", p.ricavi),
    ...p.voci.map((v) => riga(v.label, v)),
    riga("Costi diretti", p.costiDiretti),
    ...limite("Costi diretti · minimo già certo", p.costiDiretti, p.costiFinaliNoti),
    ...(mostraMargini
      ? [
          riga("Margine diretto", p.margineDiretto),
          ...limite("Margine diretto · massimo possibile", p.margineDiretto, p.margineDirettoMassimo),
          riga("Quota struttura", p.struttura),
          riga("Margine dopo struttura", p.margineDopoStruttura),
          ...limite("Margine dopo struttura · massimo possibile", p.margineDopoStruttura, p.margineDopoStrutturaMassimo),
        ]
      : []),
    ...(tr ? [riga(`Trattenuta bancaria · ${notaTrattenuta(tr)}`, tr.colonne)] : []),
    ...(tr && mostraMargini ? [riga("Margine dopo trattenuta", margineDopoTrattenuta(baseTrattenuta(p), tr.colonne))] : []),
  ];
}
