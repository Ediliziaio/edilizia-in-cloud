import { describe, expect, it } from "vitest";
import { schedeMestiere } from "@/lib/planimetrie/schedeMestiere";
import { prospettiDelLocale } from "@/lib/planimetrie/prospettoInterno";
import { bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import type { Elemento } from "../../../shared/planimetrie/modello";

describe("schede per mestiere: un ingombro ad angolo si monta una volta", () => {
  it("la vasca contro due pareti compare nel disegno di entrambe, ma una sola volta fra i montatori", () => {
    const { locale, stato } = bagnoRettangolare();
    const xs = locale.contorno.map(p => p.x), ys = locale.contorno.map(p => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    // Vasca 170 × 70 nell'angolo in basso a sinistra, lunga sul lato verticale.
    const vasca: Elemento = { id: "vasca-prova", tipo: "vasca", posizione: { x: x0 + 35, y: y0 + 85 }, rotazione: 90, larghezza: 170, profondita: 70, localeId: locale.id, stato: "esistente" } as Elemento;
    const s = { ...stato, elementi: [...stato.elementi.filter(e => e.tipo !== "vasca" && e.tipo !== "doccia"), vasca] };
    const pareti = prospettiDelLocale(locale, s);
    const conVasca = pareti.filter(p => p.elementi.some(e => e.id === "vasca-prova"));
    expect(conVasca.length).toBe(2);
    expect(conVasca.filter(p => p.elementi.find(e => e.id === "vasca-prova")!.appoggiato).length).toBe(1);
    const lista = schedeMestiere(locale, s).voci;
    expect(lista.filter(v => v.mestiere === "montatori" && v.rif?.id === "vasca-prova").length).toBe(1);
  });
});
