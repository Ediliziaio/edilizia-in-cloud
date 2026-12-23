export type MessaggioContestoComputo = { sender_id: string; content: string; company_id?: string; attachment_name?: string | null };
const MAX_CONTESTO = 12000;
const chiaveSessione = (companyId: string, userId: string, chatId: string | null) => JSON.stringify(["silvio-computo-pendente-v1", companyId, userId, chatId]);
const chiaveRegistro = (companyId: string, userId: string) => JSON.stringify(["silvio-preventivi-chat-v1", companyId, userId]);
export type PreventivoChatLocale = { id: string; sourceId: string; titolo: string; aggiornato: string };
export function leggiPreventiviChatLocali(companyId: string, userId: string): PreventivoChatLocale[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(chiaveRegistro(companyId, userId)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is PreventivoChatLocale => !!v && typeof v === "object" && typeof v.id === "string" && typeof v.sourceId === "string"
      && typeof v.titolo === "string" && typeof v.aggiornato === "string").slice(0, 10) : [];
  } catch { return []; }
}
const titoloGenerico = (value: string) => /^(?:nuovo (?:computo da silvio|preventivo|computo)|preventivo(?: con computo| in composizione)?|computo metrico)$/i.test(value.trim());
export function nomePreventivoDaRichiesta(input: string): string {
  const titoloDichiarato = input.match(/\b(?:intitolato|dal titolo|con il titolo)\s*[:—-]?\s*(?:["“«]([^"”»\n]{1,160})["”»]|([^.!?;\n]{1,160}))/iu);
  const testo = (titoloDichiarato?.[1] ?? titoloDichiarato?.[2] ?? input).trim().split(/\r?\n/)[0].replace(/\s+/g, ' ')
    .replace(/^(?:silvio[,!]?\s+)?(?:(?:mi\s+)?(?:puoi|potresti)\s+)?(?:crea(?:mi|re)?|genera(?:mi|re)?|prepara(?:mi|re)?|prepari|realizza(?:mi|re)?|fammi|fai|vorrei|voglio)\s+(?:(?:un|il)\s+)?(?:nuovo\s+)?(?:preventivo|computo(?: metrico)?)(?:\s+(?:per|di|su))?\s*[:—-]?\s*/i, '');
  if (!/[\p{L}\p{N}]/u.test(testo) || titoloGenerico(testo)) return 'Nuovo preventivo';
  const breve = testo.length <= 80 ? testo : testo.slice(0, 77).replace(/\s+\S*$/, '') + '…';
  return breve.charAt(0).toUpperCase() + breve.slice(1);
}
export function registraPreventivoChatLocale(companyId: string, userId: string, sourceId: string, id: string, titolo: string): PreventivoChatLocale[] {
  const attuali = leggiPreventiviChatLocali(companyId, userId);
  if (!attuali.some(r => r.id === id) && attuali.length >= 10) throw new Error("Hai già 10 preventivi in chat. Rimuovine uno dall’elenco locale prima di avviare una nuova chat.");
  const next = [{ id, sourceId, titolo: (titoloGenerico(titolo) ? attuali.find(r => r.id === id)?.titolo || titolo : titolo).trim().replace(/\s+/g, " ").slice(0, 90) || "Nuovo preventivo", aggiornato: new Date().toISOString() }, ...attuali.filter(r => r.id !== id)];
  localStorage.setItem(chiaveRegistro(companyId, userId), JSON.stringify(next));
  return next;
}
export function rimuoviPreventivoChatLocale(companyId: string, userId: string, id: string): PreventivoChatLocale[] {
  const next = leggiPreventiviChatLocali(companyId, userId).filter(r => r.id !== id);
  localStorage.setItem(chiaveRegistro(companyId, userId), JSON.stringify(next)); return next;
}
export type SessioneComputoChat = { id: string; revision: number; hash: string | null; pending?: boolean };
export function leggiSessioneComputo(companyId: string, userId: string, chatId: string | null): SessioneComputoChat | null {
  try {
    const raw = sessionStorage.getItem(chiaveSessione(companyId, userId, chatId)) ?? localStorage.getItem(chiaveSessione(companyId, userId, chatId));
    if (!raw) return null;
    const value = raw.startsWith("{") ? JSON.parse(raw) as SessioneComputoChat : { id: raw, revision: 0, hash: null };
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id)
      && Number.isSafeInteger(value.revision) && value.revision >= 0 && (value.hash === null || typeof value.hash === "string") ? value : null;
  } catch { return null; }
}
export function leggiComputoPendente(companyId: string, userId: string, chatId: string | null): string | null {
  return leggiSessioneComputo(companyId, userId, chatId)?.id ?? null;
}
export function memorizzaComputoPendente(companyId: string, userId: string, chatId: string | null, id: string | SessioneComputoChat | null) {
  try { const key = chiaveSessione(companyId, userId, chatId); if (id) { const raw = typeof id === "string" ? id : JSON.stringify(id); sessionStorage.setItem(key, raw); localStorage.setItem(key, raw); } else { sessionStorage.removeItem(key); localStorage.removeItem(key); } }
  catch { /* Senza sessionStorage resta disponibile la ripresa nella pagina aperta. */ }
}

/** Bolle visibili della conversazione, delimitate e senza mescolare utenti o aziende. */
export function messaggiComputoDaChat(messaggi: readonly MessaggioContestoComputo[], userId: string, companyId: string, silvioId: string): Array<{ role: "user" | "assistant"; text: string }> {
  let caratteri = 0;
  return messaggi.filter(m => m.company_id === companyId && (m.sender_id === userId || m.sender_id === silvioId)).slice(-12).reverse().flatMap(m => {
    const text = m.content.trim();
    if (!text || caratteri + text.length > 12000) return [];
    caratteri += text.length;
    return [{ role: m.sender_id === userId ? "user" as const : "assistant" as const, text }];
  }).reverse();
}

/** Solo una richiesta esplicita di creazione apre il percorso computo. */
export function chiedeNuovoComputo(testo: string): boolean {
  const t = testo.trim().toLowerCase();
  if (/^(?:come|perché|perche|cos[’']?è|cosa|spiega|spiegami|quanto|dove)\b/u.test(t)) return false;
  const esplicita = (frase: string) => /^(?:vorrei|voglio)\s+(?:un|il)\s+(?:nuovo\s+)?(?:computo|preventivo)\b/u.test(frase)
    || /^(?:(?:silvio[,!]?\s+)?(?:per favore\s+)?(?:mi\s+)?(?:puoi|potresti|vorrei|voglio|aiutami a)?\s*)(?:crea(?:re|mi)?|genera(?:re|mi)?|prepar(?:a(?:re|mi)?|i)|realizza(?:re|mi)?|fare|fai|fammi)\b[\s\S]{0,100}\b(?:computo|preventivo)\b/u.test(frase);
  // Context before an explicit request must not turn creation into a general
  // chat message. Quoted examples are data, and questions at the start stay above.
  const senzaCitazioni = t.replace(/["“«][^"”»]*["”»]/gu, "");
  return senzaCitazioni.split(/(?:[.!?;:]\s+|\n+)/u).some(frase => esplicita(frase.trim()));
}

/** Il contesto porta soltanto parole dell'utente, mai prezzi o misure suggeriti dall'AI. */
export function contestoComputoDaChat(testo: string, messaggi: readonly MessaggioContestoComputo[], userId: string, companyId: string): string {
  if (testo.length > 3000) throw new Error("La richiesta supera 3.000 caratteri. Dividila in più messaggi nello spazio di lavoro del computo.");
  const propri = messaggi.filter(m => m.sender_id === userId && m.company_id === companyId);
  const precedenti = propri.filter(m => m.content.trim() && m.content.trim() !== testo.trim()).slice(-4);
  const pulisci = (s: string) => s.replace(/https?:\/\/\S+/giu, "[collegamento non allegato]");
  const storia = precedenti.map(m => pulisci(m.content).slice(0, 700)).join("\n\n");
  return [
    "Prepara un computo metrico con capitoli e lavorazioni. Usa soltanto i dati dichiarati; lascia quantità o prezzi mancanti da completare e non inventare conferme.",
    storia && `Descrizioni precedenti dell’utente (estratti di contesto da verificare):\n${storia}`,
    propri.some(m => m.attachment_name) && "Gli allegati citati nei messaggi precedenti non sono inclusi: chiedi di allegarli di nuovo se servono.",
    `Richiesta attuale dell’utente:\n${pulisci(testo) || "Aiutami a definire i lavori del nuovo computo, chiedendomi i dati necessari."}`,
  ].filter(Boolean).join("\n\n").slice(0, MAX_CONTESTO);
}

/** Validazione prima di creare una sessione: nessun allegato viene scartato in silenzio. */
export function erroreAllegatiComputo(files: readonly Pick<File, "type" | "name" | "size">[]): string | null {
  if (files.length > 5) return "Usa al massimo cinque file: i PDF del progetto e fino a quattro foto.";
  if (files.some(f => !f.size || f.size > 10 * 1024 * 1024)) return "Ogni allegato deve essere non vuoto e non superare 10 MB.";
  const foto = files.filter(f => ["image/png", "image/jpeg"].includes(f.type));
  const disegni = files.filter(f => f.type === "application/pdf" || /\.dwg$/i.test(f.name));
  if (foto.length + disegni.length !== files.length) return "Per il preventivo usa foto PNG/JPEG, un PDF o un disegno DWG. Gli altri documenti restano nella chat generale.";
  if (foto.length > 4) return "Puoi avviare il preventivo con fino a quattro foto e un disegno PDF o DWG.";
  // Più PDF insieme sì (le tavole di un progetto); un DWG invece resta da solo, per non confondere le misure.
  if (disegni.length > 1 && disegni.some(f => /\.dwg$/i.test(f.name))) return "Scegli un solo DWG, senza altri disegni, per non confondere le misure.";
  return null;
}
