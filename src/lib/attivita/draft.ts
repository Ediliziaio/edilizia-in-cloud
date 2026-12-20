// Il testo resta nella singola scheda del browser. I destinatari vanno riconfermati.
export function readDraft(key: string) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return "";
    const draft = JSON.parse(raw);
    if (typeof draft.text === "string" && Date.now() - draft.at < 86400000)
      return draft.text.slice(0, 1000);
    sessionStorage.removeItem(key);
  } catch {
    /* Il browser può impedire il salvataggio locale. */
  }
  return "";
}
export function writeDraft(key: string, text: string) {
  try {
    if (text)
      sessionStorage.setItem(key, JSON.stringify({ text, at: Date.now() }));
    else sessionStorage.removeItem(key);
  } catch {
    /* Modalità privata */
  }
}
