/**
 * Chi legge un importo scritto a mano lo legge all'italiana (23/12/2026).
 *
 * Costi, collegamento delle fatture, listino, prezzo a mano, Scadenzario e Prima nota avevano ognuno il
 * suo lettore: per tutti «1.250» valeva 1,25, e per tre di loro «1.250,50» non valeva niente. Ora il
 * lettore è uno solo (`parseDecimalITStrict`); qui si prova che ciascuno lo usa davvero.
 */
import { describe, expect, it, vi } from "vitest";
import { IMPORTI_BATTUTI } from "../helpers/battiTasti";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { importoDaTesto } from "@/components/scadenzario/FiltriScadenzario";
import { parseCostDecimal } from "@/hooks/useCompanyCostsMutations";
import { leggiImporto as leggiCosto } from "@/lib/costi/costoCommessa";
import { leggiImporto as leggiQuota } from "@/lib/fatturazione/quoteOrdini";
import { modificaLegame } from "@/lib/listino/associazioni";
import { parseImporto } from "@/lib/listino/listinoFornitore";
import { parseDecimalField } from "@/lib/listino/numeriEditor";
import { leggiPercentuale } from "@/lib/listino/organizzaListino";
import { prezzoDaTesto } from "@/lib/preventivi/prezzoAMano";
import { centesimi } from "@/lib/primaNota/quoteMovimento";
import { numeroCosto } from "@/lib/tariffe/costoLavorazione";

const LETTORI: Array<[nome: string, leggi: (testo: string) => number | null, illeggibile: number | null]> = [
  ["quota di una fattura", leggiQuota, NaN],
  ["costo della commessa", leggiCosto, NaN],
  ["costo aziendale", parseCostDecimal, NaN],
  ["campo del listino", (t) => parseDecimalField(t), NaN],
  ["listino del fornitore incollato", parseImporto, NaN],
  // In euro se il colore o la variante costa una cifra fissa: «1.250» non è uno scostamento dell'1,25%.
  ["maggiorazione di una variante", leggiPercentuale, null],
  ["quantità della posa associata", (t) => modificaLegame("posa", "tariffa", t)?.posa_quantita_default ?? null, null],
  ["costo della lavorazione", numeroCosto, null],
  ["prezzo del preventivo a mano", prezzoDaTesto, null],
  ["importo della Prima nota", (t) => centesimi(t) / 100, 0],
  ["filtro dello Scadenzario", importoDaTesto, null],
];

describe.each(LETTORI)("%s", (_nome, leggi, illeggibile) => {
  it.each(IMPORTI_BATTUTI)("«%s» vale %s", (scritto, letto) => expect(leggi(scritto)).toBe(letto));
  it.each(["12o", "12,5,0", "1.25.0"])("«%s» non è un numero", (scritto) => expect(leggi(scritto)).toEqual(illeggibile));
});
