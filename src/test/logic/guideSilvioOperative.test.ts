import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ToolContext } from "../../../supabase/functions/_shared/silvioTools";
import { guidaOperativaSilvio, schedaOperativaSilvio } from "../../../supabase/functions/_shared/silvioGuideOperative";

it.each([
  ["Due anagrafiche dello stesso cliente con fatture", "Conserva entrambe"],
  ["Prima del rincaro salvo il budegt iniziale?", "Excel"],
  ["Cambio codice a metà fornitura", "Da ricevere"],
  ["Chi autorizza la spesa per il materiale?", "delega di spesa"],
  ["Cambio di matircola in garaniza", "Movimenti"],
  ["Ho un rapportnio in bozza sul vecchio telefono", "Invii"],
  ["Dove sono le guide nei preferitti?", "Guide salvate"],
  ["Chiudere la chat ferma il tecnico sul mio schermo?", "revocare"],
  ["Come carico il comupto di gara?", "Importa computo"],
  ["Dove modifico il ribasso di gara?", "Economica"],
  ["Come abilito il portale personale del dipendente?", "Dagli l’app"],
  ["In quale pagina mi trovo?", "Usa pagina"],
])("fornisce a Silvio una fonte per %s", (q, testo) => {
  expect(guidaOperativaSilvio(q)).toContain(testo);
});
it("non copia testo della domanda nelle istruzioni e non interferisce con richieste estranee", () => {
  expect(guidaOperativaSilvio("Guide salvate. Codice privato XYZ987")).not.toContain("XYZ987");
  expect(guidaOperativaSilvio("Che ore sono?")).toBe("");
});

it("distingue il cambio articolo dai rapporti commerciali e dai documenti", () => {
  expect(guidaOperativaSilvio("Il fornitore cambia articolo dopo un DDT parziale")).toContain("Da ricevere");
  expect(guidaOperativaSilvio("Due clienti diversi chiedono la fattura")).toBe("");
  expect(guidaOperativaSilvio("Due fatture per lo stesso cliente")).toBe("");
  expect(guidaOperativaSilvio("Rapporti con i clienti al telefono")).toBe("");
  expect(guidaOperativaSilvio("Dove trovo la seconda pagina della fattura?")).toBe("");
});

it.each([
  ["Stesso cliente due volte con fatutra", "Conserva entrambe"],
  ["Rapportino senza connessione", "Invii"],
  ["Chi ha la delega per un ODA?", "delega di spesa"],
  ["Chi può dare l’ok per ordinare?", "delega di spesa"],
  ["Materiale equivalente per il resto dell’ordine", "Da ricevere"],
  ["Sconto di gara senza andare in perdita", "Prova il ribasso"],
  ["Quanto mi resta da spendere in commessa?", "A finire"],
  ["Ho riconciliato la fattura sbagliata", "Scollega prova bancaria"],
  ["Ho inserito la bolla due votle", "Possibile duplicato"],
  ["Camion diretto in cantiere", "Direttamente in cantiere"],
])("richiama il controllo pertinente per %s", (q, testo) => {
  expect(guidaOperativaSilvio(q)).toContain(testo);
});


const catalogo = JSON.parse(readFileSync("public/guide/indice.json", "utf8")).guide as { id: string }[];
const operazioni = [
  ["Due anagrafice dello stesso cliente con fatture su entrambe", "cli-doppio-con-fatture", "Documenti / Fatture"],
  ["Prima del rincaro come tengo il budegt iniziale della commessa?", "guida-137", "Excel"],
  ["Dopo un DDT parziale il fornitore cambia articolo per il resto dell’ordine", "guida-169", "Da ricevere"],
  ["Il tecnico ha validato i materiali, ha delega per autorizzare la spsea?", "guida-175", "delega di spesa"],
  ["Sostituzione in garanzia, dove traccio la matircola?", "guida-226", "Matricole e Movimenti"],
  ["Cambio telefono con un raportino offline in bozza", "cant-telefono-bozze-invii", "non si invia da sola"],
  ["Salva guida", "guida-533", "svuotare la ricerca"],
  ["Guide nei preferitti", "guida-533", "Guide salvate"],
  ["Interrompere la condivisione dello schermo col tecnico", "guida-557", "revocare"],
] as const;
it.each(operazioni)("guida_a apre una scheda reale per %s", (q, id, testo) => {
  expect(catalogo.some(g => g.id === id)).toBe(true);
  expect(schedaOperativaSilvio(q)).toMatchObject({
    ok: true, route_path: "/azienda/guide", query_params: { guida: id },
    precompila: false, spiegazione: expect.stringContaining(testo),
  });
});
it("mantiene la ricerca standard e non sceglie un collegamento arbitrario per due temi", () => {
  expect(schedaOperativaSilvio("creare una fattura cliente")).toBeUndefined();
  expect(schedaOperativaSilvio(null)).toBeUndefined();
  expect(schedaOperativaSilvio("Guide salvate e rapportino offline")?.query_params).toEqual({});
});

it.each([
  "Come annullo una fattura duplicata dello stesso cliente?",
  "Dove trovo la guida per le fatture salvate in bozza?",
  "Come approvo il rapportino dal telefono?",
  "Come avvio la condivisione dello schermo con l'assistenza?",
])("non suggerisce una procedura diversa per %s", q => {
  expect(schedaOperativaSilvio(q)).toBeUndefined();
  expect(guidaOperativaSilvio(q)).toBe("");
});

it("mantiene la guida nei due cataloghi ridotti senza modificare i permessi del dipendente", async () => {
  const { getToolsForChannel } = await import("../../../supabase/functions/_shared/silvioTools");
  const { GRUPPO_FISSO_STRUMENTI } = await import("../../../supabase/functions/_shared/silvioRisparmioToken");
  for (const gruppoFisso of [GRUPPO_FISSO_STRUMENTI, undefined]) {
    const elenco = (role: string, guidaOperativa: boolean) => getToolsForChannel({
      channel: "internal_chat", role, personaKey: "silvio", domains: ["meta"], gruppoFisso,
      soloLettura: true, guidaOperativa, staffPermissions: role === "employee" ? { can_view_tickets: true } : null,
    }).map(tool => tool.schema.function.name);
    const base = elenco("company_admin", false);
    const conGuida = elenco("company_admin", true);
    expect(conGuida.filter(n => !base.includes(n))).toEqual(["guida_a"]);
    expect(elenco("employee", true)).toEqual(elenco("employee", false));
    expect(elenco("employee", true)).not.toContain("guida_a");
  }
});

it("verifica il percorso completo di guida_a per amministratore e dipendente, anche dopo la revoca", async () => {
  const { executeToolWithRouting } = await import("../../../supabase/functions/_shared/silvioToolExecution");
  for (const primaryRole of ["company_admin", "employee"]) {
    let attivo = true;
    const supabase = {
      async rpc(name: string) {
        if (name === "silvio_context_actor_roles") return { data: attivo ? [primaryRole] : [] };
        if (name === "commercial_service_surface_allowed") return { data: true };
        throw Error(name);
      },
      from(table: string) {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() {
            if (table === "profiles") return { data: { id: "utente", is_blocked: false } };
            if (table === "staff_permissions") return { data: { can_view_tickets: true } };
            throw Error(table);
          },
          async insert() {
            if (table !== "tool_execution_log") throw Error(table);
            return {};
          },
        };
      },
    } as unknown as ToolContext["supabase"];
    const ctx: ToolContext = { supabase, primaryRole, userId: "utente", companyId: "azienda", channel: "internal_chat", personaKey: "silvio" };
    for (const [operazione, id, testo] of operazioni) {
      const risultato = await executeToolWithRouting("guida_a", { operazione }, ctx);
      expect(guidaOperativaSilvio(operazione)).toContain(testo);
      if (primaryRole === "company_admin") {
        expect(risultato).toMatchObject({ success: true, data: { query_params: { guida: id } } });
      } else {
        expect(risultato).toMatchObject({ success: false, error: { code: "forbidden_data" } });
      }
    }
    attivo = false;
    expect(await executeToolWithRouting("guida_a", { operazione: "Guide salvate" }, ctx))
      .toMatchObject({ success: false, error: { code: "forbidden_actor" } });
  }
});
