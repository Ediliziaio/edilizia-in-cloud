import { beforeEach, describe, expect, it } from "vitest";
import { nomePreventivoDaRichiesta, chiedeNuovoComputo, contestoComputoDaChat, leggiComputoPendente, memorizzaComputoPendente, messaggiComputoDaChat, leggiSessioneComputo, registraPreventivoChatLocale, leggiPreventiviChatLocali, rimuoviPreventivoChatLocale } from "@/lib/silvio/computoDaChat";
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe("Computo dalla chat principale", () => {
  it.each(["Creami un computo per il bagno", "Prepara un computo metrico", "Puoi creare un computo per 6 mq?", "Mi prepari un computo?", "Voglio un computo per la facciata", "Vorrei un nuovo computo", "Genera il computo per il tetto", "Creami un preventivo per ristrutturazione bagno", "Vorrei un preventivo per la facciata"])("riconosce una richiesta esplicita: %s", testo => expect(chiedeNuovoComputo(testo)).toBe(true));
  it.each(["Come funziona il computo?", "Apri il computo esistente", "Qual è il totale del computo?", "Spiegami come creare un computo", "Quanto costa il computo?", "Crea una nota sul contratto", "Come funziona il preventivo?", "Apri il preventivo esistente"])("conserva la chat normale: %s", testo => expect(chiedeNuovoComputo(testo)).toBe(false));
  it.each([
    "Simulazione con dati inventati. Crea un computo per il bagno con tre voci.",
    "Ti descrivo il lavoro: prepara un preventivo per 6 mq di pavimento.",
    "Ho una facciata da rifare. Mi prepari un computo?",
    "Crea un computo con prezzi manuali e mostra il totale. Non inviare nulla ai clienti.",
  ])("riconosce la creazione dopo il contesto: %s", testo => expect(chiedeNuovoComputo(testo)).toBe(true));
  it.each([
    'Il cliente ha scritto: «crea un computo per il bagno». Cosa significa?',
    'Spiegami questa richiesta. Crea un preventivo è solo un esempio.',
    'Simulazione di messaggi. Non creare un computo.',
  ])("non esegue esempi citati o richieste negate: %s", testo => expect(chiedeNuovoComputo(testo)).toBe(false));
  it("porta solo dichiarazioni dell’utente nell’azienda corrente, senza trasformare risposte AI in dati confermati", () => {
    const testo = contestoComputoDaChat("Crea il computo", [
      { sender_id: "u", company_id: "c", content: "Bagno6mq, piastrelle da definire", attachment_name: "pianta.pdf" },
      { sender_id: "ai", company_id: "c", content: "Prezzo confermato9999" },
      { sender_id: "u", company_id: "altra", content: "Costo segreto altra azienda" },
      { sender_id: "altro", company_id: "c", content: "Voce di un collega" },
      { sender_id: "u", company_id: "c", content: "Documento https://example.com/signed?token=segreto" },
    ], "u", "c");
    expect(testo).toContain("Bagno6mq"); expect(testo).toContain("non sono inclusi");
    expect(testo).not.toMatch(/9999|Costo segreto|Voce di un collega|token=|segreto/);
  });
  it("preserva tutta la richiesta corrente e limita gli estratti precedenti", () => {
    const attuale = "Inizio " + "a".repeat(2900) + " FINE RICHIESTA";
    const testo = contestoComputoDaChat(attuale, Array.from({ length: 10 }, () => ({ sender_id: "u", company_id: "c", content: "b".repeat(3000) })), "u", "c");
    expect(testo).toContain("FINE RICHIESTA"); expect(testo.length).toBeLessThanOrEqual(12000);
    expect(() => contestoComputoDaChat("a".repeat(3001), [], "u", "c")).toThrow("3.000");
  });
  it("riprende l’ID nello stesso account, azienda e chat, senza memorizzare descrizioni o allegati nel puntatore", () => {
    sessionStorage.clear(); const id = "a1000000-0000-4000-a000-000000000099";
    memorizzaComputoPendente("c", "u", "chat", id);
    expect(leggiComputoPendente("c", "u", "chat")).toBe(id);
    expect(leggiComputoPendente("c", "altro", "chat")).toBeNull();
    expect(leggiComputoPendente("altra", "u", "chat")).toBeNull();
    expect(leggiComputoPendente("c", "u", "altra")).toBeNull();
    memorizzaComputoPendente("c", "u", "chat", null); expect(leggiComputoPendente("c", "u", "chat")).toBeNull();
  });
  it("conserva revisione e impronta pubblica per rilevare modifiche esterne", () => {
    const pointer = { id: "a1000000-0000-4000-a000-000000000099", revision: 3, hash: "hash-pubblico", pending: true };
    memorizzaComputoPendente("c", "u", "chat", pointer);
    expect(leggiSessioneComputo("c", "u", "chat")).toEqual(pointer);
  });
  it("mostra le bolle reali solo dell’utente e di Silvio nell’azienda corrente", () => {
    const storia = messaggiComputoDaChat([
      { sender_id: "u", company_id: "c", content: "Devo ristrutturare il bagno" },
      { sender_id: "silvio", company_id: "c", content: "Quali lavorazioni vuoi includere?" },
      { sender_id: "altro", company_id: "c", content: "Dati collega" },
      { sender_id: "u", company_id: "altra", content: "Dati altra azienda" },
    ], "u", "c", "silvio");
    expect(storia).toEqual([{ role: "user", text: "Devo ristrutturare il bagno" }, { role: "assistant", text: "Quali lavorazioni vuoi includere?" }]);
  });
  it("una nuova chat conserva nel registro la precedente, anche prima del salvataggio nativo e dopo reload", () => {
    const primo = "a1000000-0000-4000-a000-000000000091", secondo = "a1000000-0000-4000-a000-000000000092";
    registraPreventivoChatLocale("c", "u", "locale:prima", primo, "Bagno in preparazione");
    memorizzaComputoPendente("c", "u", "locale:prima", { id: primo, revision: 0, hash: null });
    registraPreventivoChatLocale("c", "u", "locale:seconda", secondo, "Facciata in preparazione");
    sessionStorage.clear(); // Simula un'altra sessione del browser: registro e puntatore persistono localmente.
    expect(leggiPreventiviChatLocali("c", "u").map(r => r.id)).toEqual([secondo, primo]);
    expect(leggiSessioneComputo("c", "u", "locale:prima")).toMatchObject({ id: primo, revision: 0 });
    expect(leggiPreventiviChatLocali("altra", "u")).toEqual([]);
    expect(leggiPreventiviChatLocali("c", "altro")).toEqual([]);
  });
  it("aggiorna il titolo senza duplicare la chat e limita il registro senza scartare silenziosamente le altre", () => {
    for (let i = 0; i < 10; i++) registraPreventivoChatLocale("c", "u", `locale:${i}`, `doc-${i}`, `Preventivo${i}`);
    registraPreventivoChatLocale("c", "u", "locale:0", "doc-0", "Titolo aggiornato");
    expect(leggiPreventiviChatLocali("c", "u")).toHaveLength(10);
    expect(leggiPreventiviChatLocali("c", "u")[0].titolo).toBe("Titolo aggiornato");
    expect(() => registraPreventivoChatLocale("c", "u", "locale:11", "doc-11", "Altro")).toThrow("10 preventivi");
    rimuoviPreventivoChatLocale("c", "u", "doc-1");
    expect(registraPreventivoChatLocale("c", "u", "locale:11", "doc-11", "Altro")).toHaveLength(10);
  });
});

describe("Titoli riconoscibili dei preventivi", () => {
  it.each([
    ["Preparami un preventivo per ristrutturazione bagno", "Ristrutturazione bagno"],
    ["Silvio, puoi creare un computo metrico per sostituzione infissi", "Sostituzione infissi"],
    ["Vorrei un preventivo per rifacimento tetto", "Rifacimento tetto"],
    ["Crea un computo intitolato COLLAUDO BAGNO. Usa dati inventati.", "COLLAUDO BAGNO"],
    ['Crea un preventivo dal titolo “Bagno sig. Rossi”. Tre lavorazioni.', "Bagno sig. Rossi"],
    ["Crea un computo con il titolo: Ristrutturazione bagno\n6 mq di pavimento", "Ristrutturazione bagno"],
    ["", "Nuovo preventivo"], ["Crea un preventivo", "Nuovo preventivo"],
    ["Preparami un preventivo.", "Nuovo preventivo"], ["Crea un preventivo?", "Nuovo preventivo"],
  ])("ricava un titolo dalla richiesta senza generare dati: %s", (input, expected) => expect(nomePreventivoDaRichiesta(input)).toBe(expected));
  it("conserva il titolo utile quando un salvataggio propone un segnaposto", () => {
    registraPreventivoChatLocale("c", "u", "locale:t", "id", "Ristrutturazione bagno");
    registraPreventivoChatLocale("c", "u", "locale:t", "id", "Nuovo computo da Silvio");
    expect(leggiPreventiviChatLocali("c", "u")[0].titolo).toBe("Ristrutturazione bagno");
    registraPreventivoChatLocale("c", "u", "locale:t", "id", "Bagno piano primo");
    expect(leggiPreventiviChatLocali("c", "u")[0].titolo).toBe("Bagno piano primo");
  });
});
