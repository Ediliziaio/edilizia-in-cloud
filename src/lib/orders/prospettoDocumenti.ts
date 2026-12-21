import type { RigaCosto } from "./righeCostoVoce";
import type { DocumentoCosto } from "@/hooks/useDocumentiCostoCommessa";
export type Ripartizione = "Documento" | "Fase" | "Fornitore" | "Mese" | "Conto";
type Riga = {
  id: string;
  gruppo: string;
  fonti: RigaCosto[];
  docs: DocumentoCosto[];
  cent: number | null;
  data?: string | null;
  fornitore: string;
};
export function prospettoDocumenti(righe: RigaCosto[], modo: Ripartizione, fasi: Map<string, string>) {
  const indice = new Map<string, Riga>();
  const frequenza = new Map<string, number>();
  const unici = righe.map((r) => [...new Map(r.fatture?.map((f) => [f.id, f])).values()]);
  for (const docs of unici) for (const f of docs) frequenza.set(f.id, (frequenza.get(f.id) ?? 0) + 1);
  righe.forEach((r, i) => {
    const docs = unici[i];
    // Dividere una registrazione solo se le quote sono esclusive e quadrano al centesimo.
    const separa =
      docs.length > 1 &&
      docs.every((f) => frequenza.get(f.id) === 1 && f.quota != null && Number.isFinite(Number(f.quota))) &&
      docs.reduce((s, f) => s + Math.round(Number(f.quota) * 100), 0) === r.cent;
    for (const pezzo of separa ? docs.map((f) => [f]) : [docs]) {
      const data =
        pezzo.length === 1
          ? pezzo[0].data
          : pezzo.length
            ? null
            : r.voce.startsWith("Reso ·")
              ? null
              : r.dataOrigine;
      const gruppo =
        modo === "Fase"
          ? fasi.get(r.fase ?? "") || "Fase da verificare"
          : modo === "Mese"
            ? data?.slice(0, 7) || "Data da verificare"
            : modo === "Fornitore"
              ? r.soggetto
              : modo === "Conto"
                ? r.conto || "Conto da verificare"
                : "";
      const id = JSON.stringify([
        gruppo,
        pezzo.length
          ? pezzo.map((f) => f.id).sort()
          : [r.ordine || i, r.voce.startsWith("Reso ·") ? "reso" : "costo"],
        modo === "Fornitore" ? r.soggettoId : null,
      ]);
      const cent = separa ? Math.round(Number(pezzo[0].quota) * 100) : r.cent;
      const voce: Riga = indice.get(id) ?? {
        id,
        gruppo,
        docs: pezzo,
        fonti: [],
        cent: null,
        data,
        fornitore: pezzo[0]?.fornitore || r.soggetto,
      };
      if (cent != null) voce.cent = (voce.cent ?? 0) + cent;
      voce.fonti.push(separa ? { ...r, cent, quantita: null, prezzo: null, registrazioni: undefined } : r);
      indice.set(id, voce);
    }
  });
  return [...indice.values()].sort(
    (a, b) =>
      a.gruppo.localeCompare(b.gruppo, "it") ||
      (b.data ?? "").localeCompare(a.data ?? "") ||
      a.fornitore.localeCompare(b.fornitore, "it"),
  );
}
