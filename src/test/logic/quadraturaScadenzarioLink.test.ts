/**
 * I link del riquadro «Lo scadenzario non è completo» verso le Fatture ricevute
 * (18/01/2027).
 *
 * `FattureRicevutePage` non segnala un valore di filtro che non riconosce: lo ignora e
 * mostra l'elenco intero, come se il link funzionasse. `?contab=non` e `?tipo=TD04`
 * facevano esattamente questo — i contatori dicevano «71 fatture da registrare» e il
 * link apriva tutte le fatture ricevute, non solo quelle. Qui si tengono i valori
 * sincronizzati con quello che la pagina sa leggere.
 */
import { describe, expect, it } from "vitest";
import { DOVE_QUADRATURA } from "@/lib/finance/quadraturaScadenzario";
import { etichettaTipoRicevuta } from "@/components/fatturazione/PagamentoRicevuta";

function parametro(url: string | null, chiave: string): string | null {
  if (!url) return null;
  const query = url.split("?")[1] ?? "";
  return new URLSearchParams(query).get(chiave);
}

describe("link della quadratura scadenzario verso le fatture ricevute", () => {
  it("«fatture da registrare» usa un valore che il filtro «contab» riconosce", () => {
    const valore = parametro(DOVE_QUADRATURA.fatture_non_registrate, "contab");
    expect(["all", "da_contabilizzare"]).toContain(valore);
  });

  it("«note di credito da collegare» usa l'etichetta del tipo, non il codice SDI", () => {
    const valore = parametro(DOVE_QUADRATURA.note_credito_scollegate, "tipo");
    // La pagina confronta col risultato di etichettaTipoRicevuta: un codice grezzo
    // come «TD04» non corrisponde a nessuna etichetta e non filtra niente.
    expect(valore).toBe(etichettaTipoRicevuta("TD04"));
    expect(valore).not.toBe("TD04");
  });
});
