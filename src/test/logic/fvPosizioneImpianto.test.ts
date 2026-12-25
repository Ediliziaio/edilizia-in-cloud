import { describe, expect, it } from "vitest";
import { posizioneImpianto } from "../../../supabase/functions/_shared/fvPosizioneImpianto";

describe("posizione dell'impianto alla creazione del preventivo", () => {
  it("è facoltativa: senza niente nasce con l'indirizzo vuoto", () => {
    const vuota = { indirizzo: "", latitudine: null as number | null, longitudine: null as number | null };
    expect(posizioneImpianto({})).toEqual(vuota);
    expect(posizioneImpianto({ indirizzo: null, latitudine: null, longitudine: null })).toEqual(vuota);
    expect(posizioneImpianto({ indirizzo: " Via Roma 1 " })).toEqual({ ...vuota, indirizzo: "Via Roma 1" });
  });
  it("se le coordinate ci sono, tutte e due e in Italia", () => {
    expect(posizioneImpianto({ indirizzo: "Via Roma 1", latitudine: 45.4, longitudine: 9.2 })).toEqual({ indirizzo: "Via Roma 1", latitudine: 45.4, longitudine: 9.2 });
    for (const p of [{ latitudine: 45.4 }, { longitudine: 9.2 }, { latitudine: 51.5, longitudine: 9 }, { latitudine: 45, longitudine: 0 }, { latitudine: NaN, longitudine: 9 }])
      expect(posizioneImpianto(p)).toHaveProperty("errore");
  });
});
