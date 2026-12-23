import type { FamilyWithAxes } from "@/types/articleFamily";
import type { Bundle } from "@/hooks/useBundles";
import type { ListinoMacrocategoria } from "@/hooks/useListinoMacrocategorie";
import type { ListinoCategoria } from "@/hooks/useListinoCategorie";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { areaDiVerticale, nomeArea } from "./areeStandard";

export type TariffaListino = {
  id: string;
  nome: string;
  unita: string | null;
  unita_fatturazione: string | null;
  prezzo_vendita: number | null;
};
export type DatiLegami = {
  prodotti: FamilyWithAxes[];
  tipi: ListinoMacrocategoria[];
  linee: ListinoCategoria[];
  kit?: Bundle[];
  tariffe?: TariffaListino[];
};
export function legamiListino({
  prodotti,
  tipi,
  linee,
  kit,
  tariffe,
}: DatiLegami) {
  const macro = new Map(tipi.map((m) => [m.id, m]));
  const categorie = new Map(linee.map((c) => [c.id, c]));
  const prezzi = new Map(tariffe?.map((t) => [t.id, t]));
  const indice = new Map<string, Bundle[]>();
  for (const b of kit ?? []) {
    for (const id of new Set(b.voci?.map((v) => v.family_id))) {
      if (id) indice.set(id, [...(indice.get(id) ?? []), b]);
    }
  }
  return prodotti.map((f) => {
    const linea = categorie.get(f.categoria_id ?? "");
    const tipo = macro.get(
      f.macrocategoria_id ?? linea?.macrocategoria_id ?? "",
    );
    const aree = [
      ...new Set(
        (tipo?.verticali_abilitati ?? []).map((v) =>
          nomeArea(areaDiVerticale(v) ?? v),
        ),
      ),
    ];
    const collegati = indice.get(f.id) ?? [];
    const problemi: string[] = [];
    if (!tipo) problemi.push("Tipologia mancante");
    else if (!tipo.attivo) problemi.push("Tipologia inattiva");
    if (
      f.categoria_id &&
      (!linea ||
        (linea.macrocategoria_id && linea.macrocategoria_id !== tipo?.id))
    )
      problemi.push("Linea da verificare");
    if (!f.attivo && collegati.some((b) => b.attivo))
      problemi.push("In un kit attivo");
    const id = f.posa_tariffa_default_id;
    const tariffa = prezzi.get(id ?? "");
    const modo = f.manodopera_modalita ?? (id ? "tariffa" : "nessuna");
    const linked =
      (f as FamilyWithAxes & { posa_linked?: boolean | null }).posa_linked ??
      !!id;
    let posa = modo === "manuale" ? "Manuale" : "Nessuna";
    if (modo === "tariffa" && (linked || id)) {
      posa = tariffa
        ? (f.posa_quantita_default ?? 1) + " × " + tariffa.nome + (linked ? "" : " · indipendente")
        : tariffe
          ? "Non disponibile"
          : "Da verificare";
      if (
        !id ||
        (tariffe && !tariffa) ||
        !(Number(f.posa_quantita_default ?? 1) > 0)
      )
        problemi.push("Verifica tariffa");
      if (id && collegati.some((b) => b.voci?.some((v) => v.tariffa_id === id)))
        problemi.push("Verifica posa nel kit");
    }
    return { f, tipo, linea, aree, collegati, problemi, posa };
  });
}
export function modificaLegame(azione: string, valore: string, q: string) {
  if (azione === "posa") {
    const quantita = numeroScritto(q) ?? Number.NaN;
    if (!valore || !Number.isFinite(quantita) || quantita <= 0) return null;
    return {
      manodopera_modalita: "tariffa" as const,
      posa_linked: true,
      posa_tariffa_default_id: valore,
      posa_quantita_default: quantita,
    };
  }
  if (azione === "nessuna")
    return { manodopera_modalita: "nessuna" as const, posa_linked: false };
  if (azione === "mostra" || azione === "nascondi")
    return { mostra_preventivo: azione === "mostra" };
  return null;
}
