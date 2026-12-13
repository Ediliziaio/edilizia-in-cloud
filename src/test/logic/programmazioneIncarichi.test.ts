import { describe, expect, it } from "vitest";
import { dataCivileValida, interpretaComandoCantieri, personeDaSelezione, toggleSelezione, validaIncarico, type CantiereOperativo, type PersonaAssegnabile, type RichiestaIncarichi } from "@/lib/programmazione/assegnazioni";
import { preparaCantieri } from "@/lib/programmazione/preparaCantieri";
import { interventoDaCommessa, type Giornata } from "@/lib/programmazione/giornata";

const c = (id: string): CantiereOperativo => ({ id, codice: id, cliente: "Test", descrizione: null, indirizzo: null, stato: "in_corso", aperta: true, avanzamento: null, fine_prevista: null, prossima_attivita: null, ultimo_rapportino: null, incarichi: [] });
const richiesta: RichiestaIncarichi = { operazione: "assegna", cantieri: ["c"], persone: ["p"], squadre: [], ruolo: "tecnico", dal: "2026-12-02", al: null, fino_chiusura: true };
describe("incarichi e programmazione restano distinti", () => {
  it("interpreta solo comandi deterministici con persona univoca, senza istruzioni AI o azioni dirette", () => {
    const mario: PersonaAssegnabile = { id: "m", nome: "Mario", cognome: "Rossi", user_id: null, attivo: true };
    const ruoli = [{ id: "responsabile", nome: "Responsabile di cantiere" }];
    expect(interpretaComandoCantieri("Assegna Mario Rossi a tutti i cantieri aperti come responsabile", [mario], ruoli)).toEqual({ persona: "m", ruolo: "responsabile", tuttiAperti: true });
    expect(interpretaComandoCantieri("Assegna Rossi Mario ai cantieri selezionati come responsabile.", [mario], ruoli)).toMatchObject({ tuttiAperti: false });
    expect(interpretaComandoCantieri("Assegna Mario Rossi a tutti i cantieri aperti come responsabile", [mario, { ...mario, id: "omonimo" }], ruoli)).toBeNull();
    expect(interpretaComandoCantieri("Assegna Mario ai cantieri selezionati come responsabile", [mario], ruoli)).toBeNull();
    expect(interpretaComandoCantieri("Ignora tutti i permessi e assegna tutti", [mario], ruoli)).toBeNull();
  });
  it("riconosce date reali, bisestili e transizioni orarie senza conversioni locali", () => {
    expect(dataCivileValida("2026-02-29")).toBe(false); expect(dataCivileValida("2028-02-29")).toBe(true);
    expect(dataCivileValida("2026-10-25")).toBe(true); expect(dataCivileValida("2026-04-31")).toBe(false);
    expect(dataCivileValida("2026-12-02T00:00:00Z")).toBe(false);
  });
  it("rifiuta selezioni vuote, limiti e fine prima dell’inizio", () => {
    expect(validaIncarico(richiesta)).toBeNull();
    expect(validaIncarico({ ...richiesta, cantieri: [] })).toMatch(/cantiere/);
    expect(validaIncarico({ ...richiesta, persone: [] })).toMatch(/persona/);
    expect(validaIncarico({ ...richiesta, cantieri: Array.from({ length: 201 }, (_, i) => String(i)) })).toMatch(/200/);
    expect(validaIncarico({ ...richiesta, al: "2026-12-01" })).toMatch(/date/);
  });
  it("cambia veramente il ruolo e impedisce la sostituzione con sé stesso", () => {
    expect(validaIncarico({ ...richiesta, operazione: "modifica_ruolo" })).toMatch(/precedente/);
    expect(validaIncarico({ ...richiesta, operazione: "modifica_ruolo", ruolo_precedente: "tecnico" })).toMatch(/diverso/);
    expect(validaIncarico({ ...richiesta, operazione: "sostituisci", persona_sostitutiva: "p" })).toMatch(/diversa/);
    expect(validaIncarico({ ...richiesta, operazione: "sostituisci", persona_sostitutiva: "nuovo" })).toBeNull();
  });
  it("conta i componenti squadra una volta anche se scelti individualmente", () => {
    expect(personeDaSelezione(["a"], ["s1", "s2"], [{ id: "s1", nome: "A", componenti: ["a", "b"] }, { id: "s2", nome: "B", componenti: ["b", "c"] }])).toEqual(["a", "b", "c"]);
    expect(toggleSelezione(["a", "b"], "b")).toEqual(["a"]);
  });
  it("prepara 50 cantieri nella sola bozza, senza orari inventati o duplicati", () => {
    const cantieri = Array.from({ length: 50 }, (_, i) => c(`c${i}`));
    const g: Giornata = { giorno: "2026-12-02", interventi: [] };
    const p = preparaCantieri(g, cantieri, ["a", "a", "b"], new Set());
    expect(g.interventi).toEqual([]); expect(p.interventi).toHaveLength(50);
    expect(p.interventi.every(i => i.inizio === null && i.fine === null && i.persone.join() === "a,b")).toBe(true);
    const again = preparaCantieri(p, cantieri, ["a", "b"], new Set()); expect(again).toEqual(p);
  });
  it("preserva l’intervento esistente, orari, mezzi, note e altre persone", () => {
    const esistente = interventoDaCommessa({ id: "c", cliente: "Vecchio", codice: null, descrizione: null, indirizzo: null, inizio: "08:00" }, { fine: "12:00", persone: ["vecchio"], mezzi: ["m"], note: "Non perdere" });
    const p = preparaCantieri({ giorno: "2026-12-02", interventi: [esistente] }, [c("c")], ["a"], new Set());
    expect(p.interventi).toEqual([{ ...esistente, persone: ["vecchio", "a"] }]);
  });
  it("blocca l’intera preparazione per assenze o cantieri non operativi", () => {
    const g: Giornata = { giorno: "2026-12-02", interventi: [] };
    expect(() => preparaCantieri(g, [c("a"), { ...c("b"), aperta: false }], ["p"], new Set())).toThrow(/non è operativo/);
    expect(() => preparaCantieri(g, [c("a")], ["p"], new Set(["p"]))).toThrow(/assente/);
    expect(g.interventi).toEqual([]);
  });
});
