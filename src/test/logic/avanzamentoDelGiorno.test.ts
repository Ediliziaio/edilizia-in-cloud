/**
 * L'avanzamento del giorno: il conto che la griglia mostra prima di salvare, e quali righe partono.
 *
 * Le stesse regole del registro (migrazione 20290630220000): a quantità si somma col tetto alla
 * quantità di contratto, a percentuale vince la più alta, e un giorno che torna a zero toglie
 * soltanto il proprio movimento.
 */
import { describe, expect, it } from "vitest";
import {
  anteprimaAOggi, chiaveLavorazione, dichiaratoAltrove, eseguitoAllaPercentuale, residuoAOggi, righeDaSalvare,
  valoreDelGiorno,
  type LavorazioneDelGiorno,
} from "@/lib/rendiconti/avanzamentoDelGiorno";

const aQuantita = (p: Partial<LavorazioneDelGiorno> = {}): LavorazioneDelGiorno => ({
  fase_id: "f1", fase: "Ponteggi", sottofase_id: "s1", lavorazione: "Montaggio",
  livello: "sottofase", modo: "quantita", unita: "m²", quantita_contratto: 780, quantita_fatta: 180, percentuale: 23,
  a_movimenti: true, quantita_del_giorno: null, percentuale_del_giorno: null, voce_computo_id: "v1",
  voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null, ...p,
});
const aPercentuale = (p: Partial<LavorazioneDelGiorno> = {}): LavorazioneDelGiorno => ({
  fase_id: "f1", fase: "Opere", sottofase_id: "s2", lavorazione: "Finiture a corpo",
  livello: "sottofase", modo: "percentuale", unita: null, quantita_contratto: null, quantita_fatta: null, percentuale: 40,
  a_movimenti: true, quantita_del_giorno: null, percentuale_del_giorno: null, voce_computo_id: null,
  voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null, ...p,
});

describe("quanto dice il giorno", () => {
  it("legge il numero nel modo in cui la lavorazione si misura", () => {
    expect(valoreDelGiorno(aQuantita({ quantita_del_giorno: 12 }))).toBe(12);
    expect(valoreDelGiorno(aPercentuale({ percentuale_del_giorno: 30 }))).toBe(30);
    expect(valoreDelGiorno(aQuantita({ percentuale_del_giorno: 99 }))).toBeNull();
  });
});

describe("il conto «diventa», a quantità", () => {
  it("si somma a quello che hanno dichiarato gli altri giorni", () => {
    expect(anteprimaAOggi(aQuantita(), 100)).toEqual({ quantita: 280, percentuale: 36 });
  });
  it("il giorno che si sta correggendo non si conta due volte", () => {
    // 180 fatti, di cui 60 dichiarati da questo giorno: portandolo a 100 si arriva a 220, non a 280.
    expect(anteprimaAOggi(aQuantita({ quantita_del_giorno: 60 }), 100)).toEqual({ quantita: 220, percentuale: 28 });
  });
  it("non si passa la quantità di contratto", () => {
    expect(anteprimaAOggi(aQuantita(), 9999)).toEqual({ quantita: 780, percentuale: 100 });
  });
  it("niente dichiarato oggi: resta quello degli altri giorni", () => {
    expect(anteprimaAOggi(aQuantita({ quantita_del_giorno: 60 }), null)).toEqual({ quantita: 120, percentuale: 15 });
  });
  it("un soffio di lavoro non è zero per cento", () => {
    expect(anteprimaAOggi(aQuantita({ quantita_fatta: 0 }), 0.5).percentuale).toBe(1);
  });
  it("tutto fatto meno un soffio non è cento per cento", () => {
    expect(anteprimaAOggi(aQuantita({ quantita_fatta: 0 }), 779.9).percentuale).toBe(99);
  });
});

describe("il conto «diventa», a percentuale", () => {
  it("vince la più alta fra quella di adesso e quella dichiarata", () => {
    expect(anteprimaAOggi(aPercentuale(), 20)).toEqual({ quantita: null, percentuale: 40 });
    expect(anteprimaAOggi(aPercentuale(), 70)).toEqual({ quantita: null, percentuale: 70 });
  });
  it("correggendo il proprio giorno si può scendere", () => {
    // La percentuale di adesso è quella che questo giorno ha dichiarato: correggerla la fa scendere.
    expect(anteprimaAOggi(aPercentuale({ percentuale: 40, percentuale_del_giorno: 40 }), 20))
      .toEqual({ quantita: null, percentuale: 20 });
  });
  it("resta fra 0 e 100", () => {
    expect(anteprimaAOggi(aPercentuale({ percentuale: 0 }), 150).percentuale).toBe(100);
    expect(anteprimaAOggi(aPercentuale({ percentuale: 0 }), null).percentuale).toBe(0);
  });
});

describe("quali righe partono", () => {
  it("solo quelle toccate, e solo se il numero cambia", () => {
    const righe = [aQuantita({ quantita_del_giorno: 10 }), aPercentuale({ percentuale_del_giorno: 30 })];
    expect(righeDaSalvare(righe, {})).toEqual([]);
    expect(righeDaSalvare(righe, { "sottofase:s1": 10 })).toEqual([]);
    expect(righeDaSalvare(righe, { "sottofase:s1": 25 })).toEqual([{ sottofase_id: "s1", quantita: 25 }]);
    expect(righeDaSalvare(righe, { "sottofase:s2": 55 })).toEqual([{ sottofase_id: "s2", percentuale: 55 }]);
  });
  it("il campo svuotato manda zero, che al database vuol dire «togli il mio movimento»", () => {
    expect(righeDaSalvare([aQuantita({ quantita_del_giorno: 10 })], { "sottofase:s1": null }))
      .toEqual([{ sottofase_id: "s1", quantita: 0 }]);
  });
  it("svuotare un campo che era già vuoto non manda niente", () => {
    expect(righeDaSalvare([aQuantita()], { "sottofase:s1": null })).toEqual([]);
  });
  it("manda il numero nel modo giusto, non quello sbagliato", () => {
    expect(righeDaSalvare([aPercentuale()], { "sottofase:s2": 15 })).toEqual([{ sottofase_id: "s2", percentuale: 15 }]);
  });
});

/**
 * La fase senza sottofasi è lei stessa la lavorazione da misurare (29/11/2026): la griglia non la
 * perdeva per un difetto di facciata ma perché la query del database la saltava, e la riga arriva
 * qui con `livello: "fase"` e nessuna sottofase. Da lì in avanti tutto il resto deve reggere.
 */
const laFase = (p: Partial<LavorazioneDelGiorno> = {}): LavorazioneDelGiorno => ({
  fase_id: "f9", fase: "03 - Opere murarie interne", sottofase_id: null, lavorazione: "03 - Opere murarie interne",
  livello: "fase", modo: "percentuale", unita: null, quantita_contratto: null, quantita_fatta: null,
  percentuale: 85, a_movimenti: true, quantita_del_giorno: null, percentuale_del_giorno: null,
  voce_computo_id: null, voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null, ...p,
});

describe("la chiave della riga", () => {
  it("è la sottofase quando la misura è della sottofase, la fase quando è della fase", () => {
    expect(chiaveLavorazione(aQuantita())).toBe("sottofase:s1");
    expect(chiaveLavorazione(laFase())).toBe("fase:f9");
  });
  it("una fase e una sottofase con lo stesso id non si confondono", () => {
    expect(chiaveLavorazione(laFase({ fase_id: "x" }))).not.toBe(chiaveLavorazione(aQuantita({ sottofase_id: "x" })));
  });
});

describe("dichiarare l'avanzamento di una fase senza lavorazioni", () => {
  it("parte come riga di fase, non di sottofase", () => {
    expect(righeDaSalvare([laFase()], { "fase:f9": 90 })).toEqual([{ fase_id: "f9", percentuale: 90 }]);
  });
  it("svuotare il campo manda zero, che al database vuol dire «togli il mio movimento»", () => {
    expect(righeDaSalvare([laFase({ percentuale_del_giorno: 90 })], { "fase:f9": null }))
      .toEqual([{ fase_id: "f9", percentuale: 0 }]);
  });
  it("non manda mai una quantità: una fase non ha una quantità di contratto", () => {
    const righe = righeDaSalvare([laFase()], { "fase:f9": 40 });
    expect(righe[0]).not.toHaveProperty("quantita");
  });
  it("il conto «diventa» è la più alta fra quella di adesso e quella dichiarata", () => {
    expect(anteprimaAOggi(laFase(), 90)).toEqual({ quantita: null, percentuale: 90 });
    expect(anteprimaAOggi(laFase(), 10)).toEqual({ quantita: null, percentuale: 85 });
  });
});

describe("il residuo", () => {
  it("dice quanto manca nell'unità del contratto, dopo quello che si dichiara oggi", () => {
    // 40 m² a contratto, niente fatto, 12 dichiarati oggi: ne restano 28.
    const posa = aQuantita({ quantita_contratto: 40, quantita_fatta: 0, percentuale: 0 });
    expect(residuoAOggi(posa, 12)).toBe(28);
    expect(anteprimaAOggi(posa, 12)).toEqual({ quantita: 12, percentuale: 30 });
  });
  it("non scende sotto zero nemmeno se si dichiara più del contratto", () => {
    expect(residuoAOggi(aQuantita({ quantita_contratto: 40, quantita_fatta: 0 }), 99)).toBe(0);
  });
  it("non c'è dove non c'è una quantità: meglio «—» di un numero inventato", () => {
    expect(residuoAOggi(aPercentuale(), 50)).toBeNull();
    expect(residuoAOggi(laFase(), 50)).toBeNull();
    expect(residuoAOggi(aQuantita({ quantita_contratto: null }), 50)).toBeNull();
  });
});

describe("l'eseguito in euro", () => {
  it("è la quota dell'importo contrattuale alla percentuale raggiunta", () => {
    expect(eseguitoAllaPercentuale(2480, 30)).toBe(744);
    expect(eseguitoAllaPercentuale(2480, 0)).toBe(0);
    expect(eseguitoAllaPercentuale(2480, 100)).toBe(2480);
  });
  it("resta fra zero e l'intero importo, qualunque percentuale arrivi", () => {
    expect(eseguitoAllaPercentuale(2480, 150)).toBe(2480);
    expect(eseguitoAllaPercentuale(2480, -10)).toBe(0);
  });
  it("senza il permesso sugli importi non c'è un importo, e non si finge uno zero", () => {
    expect(eseguitoAllaPercentuale(null, 30)).toBeNull();
    expect(eseguitoAllaPercentuale(undefined, 30)).toBeNull();
  });
});

/**
 * Il doppio conteggio fra documenti diversi dello stesso giorno (29/11/2026): il registro li somma
 * — due squadre possono davvero lavorare insieme — ma il rendiconto del giorno nasce di solito dai
 * rapportini di quel giorno. Non si blocca, si dice.
 */
describe("quello che un altro documento ha già dichiarato oggi", () => {
  it("dice quanto e da dove, nell'unità della lavorazione", () => {
    expect(dichiaratoAltrove(aQuantita({ altrove_quantita: 12, altrove_da: "rapportino" })))
      .toEqual({ quanto: 12, unita: "m²", da: "rapportino" });
    expect(dichiaratoAltrove(laFase({ altrove_percentuale: 40, altrove_da: "campo" })))
      .toEqual({ quanto: 40, unita: "%", da: "campo" });
  });
  it("tace quando nessun altro ha dichiarato niente", () => {
    expect(dichiaratoAltrove(aQuantita())).toBeNull();
    expect(dichiaratoAltrove(aQuantita({ altrove_da: "rapportino", altrove_quantita: 0 }))).toBeNull();
  });
  it("non confonde una percentuale con una quantità", () => {
    // Una lavorazione a quantità guarda la quantità, non la percentuale dell'altro documento.
    expect(dichiaratoAltrove(aQuantita({ altrove_percentuale: 80, altrove_da: "rapportino" }))).toBeNull();
  });
});
