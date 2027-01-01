import { describe, expect, it } from "vitest";
import { creaDisegnoTetto, disponiModuliOttimizzati, pannelliDaRivedere, posizioneModuloValida } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { angoloChiusuraFv } from "@/components/fotovoltaico/tetto/aggancioMappa";

describe("Disegno e posa rapida", () => {
  it("riconosce il quarto angolo ruotato senza forzare una falda irregolare", () => {
    const punti = [{x:0,y:0},{x:4,y:3},{x:1,y:7}];
    expect(angoloChiusuraFv({x:-2.95,y:4.04}, punti, .15)).toEqual({x:-3,y:4});
    expect(angoloChiusuraFv({x:-2,y:4}, punti, .15)).toBeNull();
    expect(angoloChiusuraFv({x:-2.95,y:4}, [...punti.slice(0,2),{x:1.05,y:7}], .15)).toBeNull();
  });
  it("su 4,2 × 3,6 metri recupera la fascia libera e rispetta l’orientamento esplicito", () => {
    const p = creaDisegnoTetto("singola",4.2,3.6);
    expect(disponiModuliOttimizzati(p,20,false).pannelli).toHaveLength(3);
    expect(disponiModuliOttimizzati(p,20,true).pannelli).toHaveLength(4);
    const auto = disponiModuliOttimizzati(p,20);
    expect(auto.pannelli).toHaveLength(5);
    expect(pannelliDaRivedere(auto)).toEqual([]);
    expect(p.pannelli).toHaveLength(0);
  });
  it("il controllo per vicinanza coincide con quello completo anche con elementi ruotati e sovrapposti", () => {
    const p = disponiModuliOttimizzati(creaDisegnoTetto("singola",25,18),160);
    p.pannelli[0].rotazione = 44;
    p.pannelli[25] = {...p.pannelli[67],id:"doppio"};
    p.pannelli[83].x = -2;
    const esatti = p.pannelli.filter(m => !posizioneModuloValida(p,m)).map(m => m.id);
    expect(esatti).toContain("doppio");
    expect(pannelliDaRivedere(p)).toEqual(esatti);
  });
});
