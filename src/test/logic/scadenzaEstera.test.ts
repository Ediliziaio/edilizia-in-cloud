import {it,expect} from "vitest";
import {scadenzaEstera} from "@/lib/fatturazione/scadenzaEstera";
it.each([
 ["Scadenza pagamento 03/02/2025","2025-02-03"],
 ["Due date: 2025-03-01","2025-03-01"],
 ["Due date: 01/03/2025",""],
 ["Scadenza: 31/02/2025",""],
 ["Scadenza 10/03/2025 scadenza 10/04/2025",""],
 ["Data fattura 12/04/2025",""]
])("scadenza %s",(testo,attesa)=>expect(scadenzaEstera(testo)).toBe(attesa));
