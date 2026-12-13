// @vitest-environment node
// Ponte WhatsApp Locale ↔ bot operativo (07/12/2026).
import { describe, expect, it, vi } from "vitest";
import {
  idMessaggioLocale,
  opzioniValide,
  rispostaAOpzioni,
  testoDaInterattivo,
  tipoMessaggioLocale,
  tipoMimeBase,
} from "../../../supabase/functions/_shared/botLocaleTesto";
import {
  inoltraAlBotOperativo,
  inviaDalNumeroLocale,
} from "../../../supabase/functions/_shared/botOperativoLocale";

const AZIENDA = "d2000000-0000-4000-a000-000000000002";
const SESSIONE = "11111111-1111-4111-8111-111111111111";
const GEMELLO = "22222222-2222-4222-8222-222222222222";

// ── database finto: tabelle in memoria e i pochi filtri usati dal ponte ──
type Riga = Record<string, any>;
function fintoDb(tabelle: Record<string, Riga[]>, opzioni: { soppresso?: boolean } = {}) {
  const caricati: Record<string, Uint8Array> = {};
  const rpc = vi.fn(async (nome: string): Promise<{ data: unknown; error: unknown }> =>
    nome === "company_openwa_is_suppressed" ? { data: !!opzioni.soppresso, error: null } : { data: null, error: null }
  );
  function query(nome: string) {
    const filtri: Array<(r: Riga) => boolean> = [];
    let ordine: { col: string; asc: boolean } | null = null;
    let azione: { tipo: "select" } | { tipo: "insert"; righe: Riga[] } | { tipo: "update"; valori: Riga } = { tipo: "select" };
    const righe = () => (tabelle[nome] ??= []);
    const scelte = () => {
      let r = righe().filter((x) => filtri.every((f) => f(x)));
      if (ordine) {
        const { col, asc } = ordine;
        r = [...r].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
      }
      return r;
    };
    const esegui = (): { data: unknown; error: { code?: string; message: string } | null } => {
      if (azione.tipo === "insert") {
        for (const r of azione.righe) {
          if (nome === "whatsapp_messages" && righe().some((x) => x.wa_message_id === r.wa_message_id)) {
            return { data: null, error: { code: "23505", message: "duplicate" } };
          }
          righe().push({ id: r.id ?? crypto.randomUUID(), created_at: new Date().toISOString(), ...r });
        }
        return { data: righe().slice(-azione.righe.length), error: null };
      }
      if (azione.tipo === "update") {
        const toccate = scelte();
        for (const r of toccate) Object.assign(r, azione.valori);
        return { data: toccate, error: null };
      }
      return { data: scelte(), error: null };
    };
    const q: any = {
      select: () => q,
      insert: (v: Riga | Riga[]) => ((azione = { tipo: "insert", righe: Array.isArray(v) ? v : [v] }), q),
      update: (v: Riga) => ((azione = { tipo: "update", valori: v }), q),
      eq: (c: string, v: unknown) => (filtri.push((r) => r[c] === v), q),
      is: (c: string, v: unknown) => (filtri.push((r) => (r[c] ?? null) === v), q),
      order: (col: string, o?: { ascending?: boolean }) => ((ordine = { col, asc: o?.ascending !== false }), q),
      limit: () => q,
      maybeSingle: async () => {
        const r = esegui();
        return r.error ? r : { data: (r.data as Riga[])[0] ?? null, error: null };
      },
      single: async () => {
        const r = esegui();
        return r.error ? r : { data: (r.data as Riga[])[0], error: null };
      },
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(esegui()).then(ok, ko),
    };
    return q;
  }
  const admin = {
    from: query,
    rpc,
    storage: {
      from: (bucket: string) => ({
        download: async (p: string): Promise<{ data: Blob | null; error: unknown }> =>
          bucket === "company-openwa-media" && (p === "foto.jpg" || p === "vocale.bin")
            ? { data: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), error: null }
            : { data: null, error: { message: "manca" } },
        upload: async (p: string, b: Uint8Array): Promise<{ error: unknown }> => ((caricati[`${bucket}/${p}`] = b), { error: null }),
        createSignedUrl: async (p: string): Promise<{ data: { signedUrl: string }; error: unknown }> => ({ data: { signedUrl: `https://firmato/${p}` }, error: null }),
      }),
    },
  };
  return { admin, tabelle, caricati, rpc };
}

const sessione = { id: SESSIONE, company_id: AZIENDA, phone: "393510000001", purpose: "operativo" };
const gemello = (): Riga => ({
  id: GEMELLO, company_id: AZIENDA, openwa_session_id: SESSIONE, provider: "openwa",
  purpose: "bot_operativo", deleted_at: null, operational_settings: { bot_enabled: true },
});

describe("pulsanti del bot sul canale senza pulsanti", () => {
  const siNo = {
    type: "button",
    body: { text: "Carico la bolla in magazzino?" },
    action: { buttons: [
      { type: "reply", reply: { id: "approve:abc", title: "Conferma" } },
      { type: "reply", reply: { id: "reject:abc", title: "Annulla" } },
    ] },
  };
  it("Sì/No diventa una riga da rispondere a parole", () => {
    const { testo, opzioni } = testoDaInterattivo(siNo);
    expect(testo).toContain("Carico la bolla in magazzino?");
    expect(testo).toContain("Rispondi *SÌ* per conferma oppure *NO* per annulla.");
    expect(opzioni.map((o) => o.id)).toEqual(["approve:abc", "reject:abc"]);
  });
  it("una lista diventa un elenco numerato", () => {
    const { testo, opzioni } = testoDaInterattivo({
      type: "list",
      body: { text: "Per chi è il rapportino?" },
      action: { button: "Scegli", sections: [{ rows: [
        { id: "person:1", title: "Marco Operaio" },
        { id: "person:2", title: "Luca Bianchi", description: "Squadra 2" },
      ] }] },
    });
    expect(testo).toContain("*1.* Marco Operaio");
    expect(testo).toContain("*2.* Luca Bianchi — Squadra 2");
    expect(testo).toContain("Rispondi con il numero.");
    expect(opzioni).toHaveLength(2);
  });
  it("la risposta scritta torna come tocco del pulsante giusto", () => {
    const { opzioni } = testoDaInterattivo(siNo);
    expect(rispostaAOpzioni("Sì", opzioni)?.id).toBe("approve:abc");
    expect(rispostaAOpzioni("si", opzioni)?.id).toBe("approve:abc");
    expect(rispostaAOpzioni("ok", opzioni)?.id).toBe("approve:abc");
    expect(rispostaAOpzioni("NO", opzioni)?.id).toBe("reject:abc");
    expect(rispostaAOpzioni("2", opzioni)?.id).toBe("reject:abc");
    expect(rispostaAOpzioni("conferma", opzioni)?.id).toBe("approve:abc");
    // Frasi vere restano testo: le legge il bot.
    expect(rispostaAOpzioni("sì ma metti 3 sacchi invece di 2", opzioni)).toBeNull();
    expect(rispostaAOpzioni("9", opzioni)).toBeNull();
  });
  it("STOP non è un «no»: resta l'opposizione ai messaggi", () => {
    expect(rispostaAOpzioni("stop", testoDaInterattivo(siNo).opzioni)).toBeNull();
  });
  it("le scelte scadono dopo mezz'ora", () => {
    const opzioni = [{ n: 1, id: "approve:x", title: "Conferma" }];
    const adesso = Date.parse("2026-12-07T10:00:00Z");
    expect(opzioniValide({ opzioni_locale: opzioni }, "2026-12-07T09:45:00Z", adesso)).toHaveLength(1);
    expect(opzioniValide({ opzioni_locale: opzioni }, "2026-12-07T09:00:00Z", adesso)).toHaveLength(0);
  });
  it("tipo del messaggio dal file", () => {
    expect(tipoMessaggioLocale(null)).toBe("text");
    expect(tipoMessaggioLocale("image/jpeg")).toBe("image");
    expect(tipoMessaggioLocale("application/pdf")).toBe("document");
    expect(tipoMessaggioLocale("audio/ogg")).toBe("audio");
  });
});

describe("entrata: dal numero Locale al bot", () => {
  it("una foto arriva al bot nel suo archivio, e il bot si sveglia", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [gemello()], whatsapp_messages: [] });
    const avvia = vi.fn();
    const esito = await inoltraAlBotOperativo(db.admin, {
      session: sessione, phone: "393483467567", providerId: "true_abc", text: "bolla di oggi",
      mediaPath: "foto.jpg", mediaType: "image/jpeg",
    }, avvia);
    expect(esito).toBe("inoltrato");
    const [riga] = db.tabelle.whatsapp_messages;
    expect(riga).toMatchObject({
      company_id: AZIENDA, wa_number_id: GEMELLO, direction: "inbound", from_phone: "393483467567",
      message_type: "image", content_text: "bolla di oggi", processing_status: "received",
      wa_message_id: idMessaggioLocale(SESSIONE, "true_abc"),
    });
    expect(riga.media_storage_path).toMatch(new RegExp(`^${AZIENDA}/\\d{4}-\\d{2}/${riga.id}\\.jpg$`));
    expect(riga.media_url).toBe(`https://firmato/${riga.media_storage_path}`);
    expect(db.caricati[`whatsapp-media/${riga.media_storage_path}`]).toEqual(new Uint8Array([1, 2, 3]));
    expect(avvia).toHaveBeenCalledWith(riga.id);
  });
  it("un vocale «audio/ogg; codecs=opus» diventa un .ogg che la trascrizione riconosce", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [gemello()], whatsapp_messages: [] });
    await inoltraAlBotOperativo(db.admin, {
      session: sessione, phone: "393483467567", providerId: "true_vocale", text: "",
      mediaPath: "vocale.bin", mediaType: "audio/ogg; codecs=opus",
    }, vi.fn());
    const [riga] = db.tabelle.whatsapp_messages;
    expect(riga.message_type).toBe("audio");
    expect(riga.media_storage_path).toMatch(/\.ogg$/);
    expect(riga.metadata.mime_type).toBe("audio/ogg");
  });
  it("tipo del file senza parametri", () => {
    expect(tipoMimeBase("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(tipoMimeBase("IMAGE/JPEG")).toBe("image/jpeg");
    expect(tipoMimeBase(null)).toBe("application/octet-stream");
    expect(tipoMimeBase("niente")).toBe("application/octet-stream");
  });
  it("lo stesso messaggio due volte entra una volta sola", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [gemello()], whatsapp_messages: [] });
    const avvia = vi.fn();
    const input = { session: sessione, phone: "393483467567", providerId: "true_x", text: "ciao", mediaPath: null as string | null, mediaType: null as string | null };
    await inoltraAlBotOperativo(db.admin, input, avvia);
    expect(await inoltraAlBotOperativo(db.admin, input, avvia)).toBe("duplicato");
    expect(db.tabelle.whatsapp_messages).toHaveLength(1);
    expect(avvia).toHaveBeenCalledTimes(1);
  });
  it("un numero marketing non passa dal bot", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [gemello()], whatsapp_messages: [] });
    expect(await inoltraAlBotOperativo(db.admin, {
      session: { ...sessione, purpose: "marketing" }, phone: "393483467567", providerId: "p", text: "ciao", mediaPath: null, mediaType: null,
    }, vi.fn())).toBe("non_operativo");
    expect(db.tabelle.whatsapp_messages).toHaveLength(0);
  });
  it("senza telefono (solo LID) il bot non indovina chi scrive", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [gemello()], whatsapp_messages: [] });
    expect(await inoltraAlBotOperativo(db.admin, {
      session: sessione, phone: null, providerId: "p", text: "ciao", mediaPath: null, mediaType: null,
    }, vi.fn())).toBe("senza_telefono");
  });
  it("bot spento sul numero: si registra e si chiude, nessuna risposta", async () => {
    const db = fintoDb({ ai_whatsapp_numbers: [{ ...gemello(), operational_settings: { bot_enabled: false } }], whatsapp_messages: [] });
    const avvia = vi.fn();
    expect(await inoltraAlBotOperativo(db.admin, {
      session: sessione, phone: "393483467567", providerId: "p", text: "ciao", mediaPath: null, mediaType: null,
    }, avvia)).toBe("bot_spento");
    expect(db.tabelle.whatsapp_messages[0]).toMatchObject({ processing_status: "processed", processing_error: "bot_spento" });
    expect(avvia).not.toHaveBeenCalled();
  });
  it("«sì» scritto dopo una richiesta di conferma diventa il pulsante Conferma", async () => {
    const db = fintoDb({
      ai_whatsapp_numbers: [gemello()],
      whatsapp_messages: [{
        id: "out", company_id: AZIENDA, wa_number_id: GEMELLO, to_phone: "393483467567", direction: "outbound",
        wa_message_id: "openwa:out", created_at: new Date().toISOString(),
        metadata: { opzioni_locale: [{ n: 1, id: "approve:42", title: "Conferma" }, { n: 2, id: "reject:42", title: "Annulla" }] },
      }],
    });
    await inoltraAlBotOperativo(db.admin, {
      session: sessione, phone: "393483467567", providerId: "p2", text: "Sì", mediaPath: null, mediaType: null,
    }, vi.fn());
    const entrato = db.tabelle.whatsapp_messages.find((r) => r.direction === "inbound")!;
    expect(entrato.message_type).toBe("interactive");
    expect(entrato.content_text).toBe("Conferma");
    expect(entrato.metadata.interactive.button_reply.id).toBe("approve:42");
    expect(entrato.metadata.testo_scritto).toBe("Sì");
  });
});

describe("uscita: la risposta del bot parte dal numero Locale", () => {
  const tabelleBase = (): Record<string, Riga[]> => ({
    company_openwa_sessions: [{ id: SESSIONE, company_id: AZIENDA, provider_session_id: "prov-1", state: "connected", phone: "393510000001", revoked_at: null }],
    company_openwa_access: [{ company_id: AZIENDA, enabled: true, suspended: false }],
    companies: [{ id: AZIENDA, status: "active" }],
    company_openwa_messages: [],
    whatsapp_messages: [],
  });
  it("testo con scelte: parte dal gateway e il bot ricorda le scelte", async () => {
    const db = fintoDb(tabelleBase());
    const gateway = vi.fn(async () => ({ ok: true, status: 200, json: { id: "true_393483467567@c.us_M1" }, text: "" }));
    const esito = await inviaDalNumeroLocale(db.admin, {
      companyId: AZIENDA, waNumberId: GEMELLO, openwaSessionId: SESSIONE, to: "+39 348 346 7567",
      testo: "Confermi?\n\nRispondi *SÌ*…", opzioni: [{ n: 1, id: "approve:1", title: "Conferma" }], tipoRegistro: "interactive",
    }, gateway);
    expect(esito).toEqual({ ok: true, messageId: "true_393483467567@c.us_M1" });
    expect(gateway).toHaveBeenCalledWith("/api/sessions/prov-1/messages/send-text", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse((gateway.mock.calls[0] as any)[1].body)).toEqual({ chatId: "393483467567@c.us", text: "Confermi?\n\nRispondi *SÌ*…" });
    expect(db.tabelle.company_openwa_messages[0]).toMatchObject({ direction: "outbound", status: "sent" });
    expect(db.tabelle.whatsapp_messages[0]).toMatchObject({
      direction: "outbound", wa_number_id: GEMELLO, to_phone: "393483467567", message_type: "interactive",
      metadata: { canale: "openwa", opzioni_locale: [{ n: 1, id: "approve:1", title: "Conferma" }] },
    });
  });
  it("PDF del preventivo come documento", async () => {
    const db = fintoDb(tabelleBase());
    const gateway = vi.fn(async () => ({ ok: true, status: 200, json: { messageId: "M2" }, text: "" }));
    await inviaDalNumeroLocale(db.admin, {
      companyId: AZIENDA, waNumberId: GEMELLO, openwaSessionId: SESSIONE, to: "393483467567",
      documento: { link: "https://x/p.pdf", filename: "Preventivo.pdf", caption: "Ecco il preventivo" }, tipoRegistro: "document",
    }, gateway);
    expect((gateway.mock.calls[0] as any)[0]).toBe("/api/sessions/prov-1/messages/send-document");
    expect(JSON.parse((gateway.mock.calls[0] as any)[1].body)).toEqual({
      chatId: "393483467567@c.us", url: "https://x/p.pdf", filename: "Preventivo.pdf", caption: "Ecco il preventivo",
    });
  });
  it("numero caduto: nessun invio, errore chiaro", async () => {
    const t = tabelleBase();
    t.company_openwa_sessions[0].state = "disconnected";
    const db = fintoDb(t);
    const gateway = vi.fn();
    const esito = await inviaDalNumeroLocale(db.admin, {
      companyId: AZIENDA, waNumberId: GEMELLO, openwaSessionId: SESSIONE, to: "393483467567", testo: "ciao", tipoRegistro: "text",
    }, gateway as any);
    expect(esito).toMatchObject({ ok: false, codice: "numero_locale_non_collegato" });
    expect(gateway).not.toHaveBeenCalled();
  });
  it("chi ha scritto STOP non riceve", async () => {
    const db = fintoDb(tabelleBase(), { soppresso: true });
    const gateway = vi.fn();
    expect(await inviaDalNumeroLocale(db.admin, {
      companyId: AZIENDA, waNumberId: GEMELLO, openwaSessionId: SESSIONE, to: "393483467567", testo: "ciao", tipoRegistro: "text",
    }, gateway as any)).toMatchObject({ ok: false, codice: "destinatario_opposto" });
    expect(gateway).not.toHaveBeenCalled();
  });
  it("esito incerto del gateway: lo dice, non finge un invio", async () => {
    const db = fintoDb(tabelleBase());
    const esito = await inviaDalNumeroLocale(db.admin, {
      companyId: AZIENDA, waNumberId: GEMELLO, openwaSessionId: SESSIONE, to: "393483467567", testo: "ciao", tipoRegistro: "text",
    }, async () => ({ ok: false, status: 0, json: null, text: "timeout" }));
    expect(esito).toMatchObject({ ok: false, codice: "delivery_unknown" });
    expect(db.tabelle.company_openwa_messages[0].status).toBe("unknown");
    expect(db.tabelle.whatsapp_messages).toHaveLength(0);
  });
});

describe("le scelte già elencate nel testo non si ripetono (07/12/2026)", () => {
  it("cantieri numerati nel testo: resta solo Annulla", () => {
    const { testo, opzioni } = testoDaInterattivo({
      type: "list",
      body: { text: "Scegli il cantiere.\n\n1. Costruzioni Rossi Srl · Via Manzoni 8, Roma · ORD-2026-001\n2. Nicola Marchetti · Viale Europa 22, Bergamo · ORD-2026-037" },
      action: { sections: [{ rows: [
        { id: "site:x:0", title: "Costruzioni Rossi Sr", description: "Via Manzoni 8" },
        { id: "site:x:1", title: "Nicola Marchetti", description: "Viale Europa 22" },
        { id: "reject:x", title: "Annulla" },
      ] }] },
    });
    expect(opzioni.map((o) => o.n)).toEqual([1, 2, 3]);
    expect(testo).not.toContain("*1.*");
    expect(testo).not.toContain("*2.*");
    expect(testo).toContain("*3.* Annulla");
    expect(testo.match(/Nicola Marchetti/g)).toHaveLength(1);
  });
  it("senza elenco nel testo le scelte si scrivono tutte", () => {
    const { testo } = testoDaInterattivo({ type: "list", body: { text: "Dove è arrivata la merce?" },
      action: { sections: [{ rows: [{ id: "a", title: "Magazzino centrale" }, { id: "b", title: "ORD-2026-001" }] }] } });
    expect(testo).toContain("*1.* Magazzino centrale");
    expect(testo).toContain("*2.* ORD-2026-001");
  });
});
