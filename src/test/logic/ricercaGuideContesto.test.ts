import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { creaRicerca, incerta, proposte, type GuidaIndicizzata } from "@/lib/guide/ricerca";
import { contestoOperativo } from "@/lib/guide/contestoOperativo";

const { guide }: { guide: GuidaIndicizzata[] } = JSON.parse(readFileSync("public/guide/indice.json", "utf8"));
const { cerca } = creaRicerca(guide);
const limitato = creaRicerca(guide.filter(g => !["guida-571", "guida-175", "guida-169", "guida-226", "guida-557"].includes(g.id)));

it.each([
  ["Due anagrafiche dello stesso clietne hanno già fatture diverse, butto via quella vecchia?", "cli-doppio-con-fatture"],
  ["Ho due schede per lo stesso cliente con fatture emesse, le unisco?", "cli-doppio-con-fatture"],
  ["Prima del rincaro quanto avevo messo a budegt e quanto spenderò a fine commessa?", "guida-137"],
  ["Sono senza campo, se cambio smarphone come recupero il rapportnio che non ho inviato?", "cant-telefono-bozze-invii"],
  ["Ho scritto il rapprotino senza rete, lo ritrovo nelle bozze del vecchio telefono?", "cant-telefono-bozze-invii"],
  ["Avevo messo una guida nei preferitti e ora non la trovo, dove guardo?", "guida-533"],
])("protegge il risultato dal riordino per «%s»", (domanda, id) => {
  const esito = cerca(domanda);
  expect(proposte(esito)[0]?.id).toBe(id);
  expect(incerta(esito, domanda)).toBe(false);
});

it.each([
  ["Come importare il computo di gara e verificare le voci?", "bando"],
  ["Dove carico il comupto del bando per verificare quantità e totale prima di fare offerta?", "bando"],
  ["Il tecnico ha detto sì ai materiali. Chi mi autorizza la spsea per ordinarli?", "delega"],
  ["Mi è arrivata metà fornitura, il grossista cambia codcie articolo per i pezzi rimasti. Come aggiorno ordine e distinta?", "residuo"],
  ["In garanzia mi ridanno un apparecchio con altra matircola, dove registro il vecchio e il nuovo?", "ricambio"],
  ["Come faccio a smettere di condivdiere lo schermo col tecnico di assistenza?", "condivisione"],
])("evita suggerimenti fuori contesto senza la guida dedicata per «%s»", (domanda, parola) => {
  const esito = limitato.cerca(domanda);
  expect(esito).toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringContaining(parola) });
  expect(incerta(esito, domanda)).toBe(false);
});

it("non mostra la procedura di eliminazione se la guida sui duplicati è esclusa", () => {
  const motore = creaRicerca(guide.filter(g => g.id !== "cli-doppio-con-fatture"));
  expect(motore.cerca("Due anagrafiche dello stesso cliente con fatture, posso cancellarne una?"))
    .toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringContaining("Conserva") });
});

it.each([
  "come trasformare una richiesta approvata in ordine al fornitore",
  "chi approva le ferie del tecnico degli acquisti",
  "sul rapportino vocale ho detto male le ore e non l ho inviato",
  "come correggo un rapportino gia inviato",
  "come cancello una scheda cliente vuota",
  "come carico il computo del tecnico nel preventivo",
])("lascia la normale ricerca per «%s»", q => expect(contestoOperativo(q)).toBeUndefined());

it.each([
  ["Vorrei suddividere il cantiere in fasi distinte", "comm-fasi"],
  ["Come faccio a ricavare un preventivo dal comupto metrico?", "VEN-1843"],
  ["Come organizzo insieme i documenti per la gara?", "115"],
  ["Il furgone è in officina, posso bloccare le prenotazioni?", "mezzi-guasto-riparazione"],
  ["Se pago uno scontrino in contanti dove lo annoto?", "cassa-contanti"],
  ["Come confronto gli appuntamenti con il planning?", "1327"],
  ["Il muratore non trova la mail di invito per il primo accesso", "1321"],
  ["Come scelgo tra SAL a percentuale e quantità?", "comm-sal"],
  ["Chi ha il permesso di vedere i margini?", "acc-decidere-permessi"],
  ["Ho cambiato il turno della squadra, parte un avviso?", "comm-squadra-pubblica"],
  ["Vorrei ordinare i cantieri in perdita", "1769"],
  ["Dove si è fermato il flusso automatico?", "1403"],
])("prima proposta per «%s»", (domanda, id) => {
  expect(proposte(cerca(domanda))[0]?.id).toBe(id);
});

it.each([
  "due clienti diversi chiedono la fattura",
  "devo disattivare il portale personale del dipendente",
  "posso eliminare un cliente senza fatture",
  "quanto devo aumentare il budget iniziale di commessa",
])("evita di forzare un risultato per «%s»", q => expect(contestoOperativo(q)).toBeUndefined());

it.each([
  ["Il fornitore cambia articolo dopo un DDT parziale, devo rifare la distinta?", "guida-169"],
  ["Ho un cliente doppio con fatture e uno senza fatture, come li sistemo?", "cli-doppio-con-fatture"],
  ["Ho finito con il tecnico come tolgo la condivisione dello schermo?", "guida-557"],
  ["Silvio capisce su quale pagina sono?", "guida-548"],
  ["Il fornitore propone un prodotto diverso per i pezzi rimasti", "guida-169"],
  ["Chi può approvare la spesa dei materiali?", "guida-175"],
  ["Il tecnico vede ancora il desktop, come lo blocco?", "guida-557"],
  ["Come simulo il ribasso di gara senza perdere margine?", "guida-572"],
  ["Come confronto il totale del comupto con quello del bando?", "guida-571"],
  ["Dopo aver vinto il bando come recupero in cantiere le voci del computo?", "guida-568"],
  ["La pompa in garanzia ha un numero di serie diverso", "guida-226"],
  ["Come abilito il dipendente al portale personale?", "guida-539"],
  ["L’assistente non vede la schermata che ho aperto", "guida-548"],
  ["Dove leggo il costo previsto, impegnato e residuo?", "costi-commessa-leggere-previsione"],
])("trova la nuova guida per «%s»", (domanda, id) => {
  expect(cerca(domanda)).toMatchObject({ tipo: "trovata", guida: { id } });
});
