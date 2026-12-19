// Percorso previsto nel repository: src/test/logic/slaChatAssistenzaPiattaforma.test.ts
//
// Tiene fermi i punti che contano della migrazione
// 20290901720000_sla_chat_assistenza_piattaforma.sql: legge il corpo della
// funzione dalle migrazioni applicate (l'ULTIMA definizione, non un file
// scelto a mano: una CREATE OR REPLACE successiva che riporta il corpo
// vecchio deve far scattare questo test).
//
// Non sostituisce la prova in transazione annullata fatta in fase di
// revisione (INSERT veri con RETURNING impliciti dai trigger, before/after):
// qui si controlla solo che il testo della funzione, una volta applicata,
// contenga ancora i pezzi che il comportamento dipende da essi.

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function ultimaDefinizione(nomeFunzione: string): string {
  const dir = path.resolve(__dirname, "../../../supabase/migrations");
  const file = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort() // i nomi iniziano con la versione (timestamp): l'ordine alfabetico è l'ordine di applicazione
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .filter((sql) => new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${nomeFunzione}\\s*\\(`, "i").test(sql));

  if (file.length === 0) {
    throw new Error(
      `Nessuna migrazione applicata definisce public.${nomeFunzione}(): la migrazione 20290901720000 non è stata ancora applicata/riallineata?`,
    );
  }
  return file[file.length - 1];
}

describe("SLA della chat assistenza piattaforma↔azienda (support_conversations)", () => {
  const corpo = ultimaDefinizione("handle_support_message_conversation");

  it("alla prima apertura imposta le due scadenze SLA", () => {
    expect(corpo).toMatch(/sla_response_due_at/);
    expect(corpo).toMatch(/sla_resolution_due_at/);
    // l'INSERT iniziale le imposta a now() + intervallo, non le lascia NULL
    expect(corpo).toMatch(/values\s*\(\s*NEW\.company_id[\s\S]*?now\(\)\s*\+[\s\S]*?now\(\)\s*\+/i);
  });

  it("imposta first_response_at alla prima risposta super_admin e non lo sovrascrive dopo", () => {
    // il ramo UPDATE deve condizionare la scrittura su first_response_at IS NULL
    expect(corpo).toMatch(/first_response_at\s+is\s+null/i);
    expect(corpo).toMatch(/sender_role\s*=\s*'super_admin'/);
  });

  it("alla riapertura (sender non super_admin, stato resolved/closed) azzera e riparte", () => {
    // stesso ramo che già riapriva lo stato deve ora toccare anche le tre colonne SLA
    const condizioneRiapertura = /NEW\.sender_role\s*!=\s*'super_admin'[\s\S]{0,80}status\s+in\s*\(\s*'resolved'\s*,\s*'closed'\s*\)/i;
    expect(corpo).toMatch(condizioneRiapertura);
    // e il blocco di UPDATE deve contenere tutte queste colonne, non solo "status"
    const updateBlock = corpo.slice(corpo.search(/on conflict/i));
    expect(updateBlock).toMatch(/status\s*=/i);
    expect(updateBlock).toMatch(/sla_response_due_at\s*=/i);
    expect(updateBlock).toMatch(/sla_resolution_due_at\s*=/i);
    expect(updateBlock).toMatch(/first_response_at\s*=/i);
  });

  it("NON scrive più le colonne booleane sla_*_breached (calcolo al volo lato client)", () => {
    expect(corpo).not.toMatch(/sla_response_breached\s*=/i);
    expect(corpo).not.toMatch(/sla_resolution_breached\s*=/i);
  });

  it("resta SECURITY DEFINER con search_path fissato (niente ricerca di schema ambigua)", () => {
    expect(corpo).toMatch(/security definer/i);
    expect(corpo).toMatch(/set search_path to 'public'/i);
  });
});

// Controprova (manuale, non eseguita da vitest): togliere la condizione
// `first_response_at is null` dal ramo UPDATE e verificare che il secondo
// test sopra diventi rosso; rimetterla e verificare che torni verde.
