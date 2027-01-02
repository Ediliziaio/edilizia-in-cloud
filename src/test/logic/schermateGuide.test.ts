import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { DettaglioGuida, VoceArchivio } from "@/lib/guide/archivio";

it("tutte le guide pubblicate hanno una schermata per ogni passo", () => {
  const leggi = (nome: string) => JSON.parse(readFileSync("public/guide/" + nome + ".json", "utf8"));
  const voci: VoceArchivio[] = leggi("indice").guide;
  const blocchi = new Map<number,Record<string,DettaglioGuida>>();
  for (const g of voci) if (!blocchi.has(g.blocco)) blocchi.set(g.blocco, leggi("blocco-"+g.blocco));
  const dati = (g: VoceArchivio) => blocchi.get(g.blocco)![g.id];
  for (const g of voci) {
    const d = dati(g);
    const immagini = Object.entries(d.immagini ?? {});
    expect(d.passi.length, g.id).toBeGreaterThan(0);
    expect(d.passi.every((_, i) => !!d.schermate?.[i] || !!d.immagini?.[i]), g.id).toBe(true);
    for (const i of Object.keys(d.noteSchermate ?? {})) expect(d.passi[Number(i)], g.id).toBeTruthy();
    if (d.schermate) {
      expect(d.video, g.id).toBeTruthy();
      expect(d.schermate, g.id).toHaveLength(d.passi.length);
      expect(d.schermate.every(m => !m || m.length === 1 ||
        (m.length === 3 && m.slice(1).every(n => Number.isFinite(n) && n >= 0 && n <= 1))), g.id).toBe(true);
      expect(d.schermate.every(m => !m || Number.isFinite(m[0]) && m[0] >= 0), g.id).toBe(true);
    }
    for (const [pos, fonte] of immagini) {
      expect(d.passi[Number(pos)], g.id).toBeTruthy();
      expect(d.schermate?.[Number(pos)]).toBeFalsy();
      if (typeof fonte === "string") {
        expect(existsSync("public/guide/schermate/" + fonte + ".jpg"), fonte).toBe(true);
      } else {
        const sorgente = voci.find(v => v.id === fonte[0] && v.verificata)!;
        expect(dati(sorgente).video).toBe(fonte[1]);
        expect(fonte[2]).toBeGreaterThan(0);
      }
    }
    if (g.id === "costi-commessa-preparare-budget") {
      expect(d.schermate!.filter(Boolean).length + immagini.length).toBe(d.passi.length);
    }
  }
});
