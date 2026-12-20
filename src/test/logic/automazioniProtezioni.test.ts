import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  accesaDal, allungaCatena, arretratoDaSaltare, canaleVersoPersona, catenaBloccata, CATENA_MASSIMA, consensoMancante,
  dimenticaPiani, eventoImportato, inviiAllaPersona, leggiPiano, moduloDellEvento, ORIGINE_IMPORTAZIONE, pianoConsente,
  ripetizioneEccessiva, saltaPerImportazione, TETTO_PERSONA_GIORNO, tettoPersona, valutaTetto, vieneDaImportazione,
} from "../../../supabase/functions/_shared/automationGuards";
import { giorniSituazione, inizioComeData, OPZIONI_SITUAZIONE, righeDellaSituazione, SITUAZIONI } from "../../../supabase/functions/_shared/automationSituazioni";
import { incassoDaFermare } from "../../../supabase/functions/_shared/automationGuards";
import { ECONOMIA_TRIGGER_EVENT_MAP, ECONOMIA_TRIGGER_EVENT_MAP_B } from "@/lib/automations/economiaCatalog";
import { CHIAVI_SENZA_ETICHETTA, SEGNALI_ECONOMIA_ACCESI, VOCI_ECONOMIA } from "@/lib/automations/economiaVociCatalogo";
import { TRIGGERS_BY_CATEGORY } from "@/lib/flow-node-catalog";
import { chiaviDebito, debitoGiaSegnalato, ERRORI_SENZA_CONTATTO, saltaSeSenzaContatto } from "../../../supabase/functions/_shared/automationGuards";
import { matchesAutomationTriggerConfig } from "../../../supabase/functions/_shared/automationFilters";
import { TRIGGER_MAP, ACTION_MAP, seedConfigDefaults } from "@/lib/flow-node-catalog";

/**
 * Le protezioni del motore (18/12/2026). Ogni blocco è una simulazione: si dà alla regola
 * la situazione che in produzione farebbe danno e si guarda cosa decide.
 * Il motore vero (process-automation) gira su Deno contro il database e qui non parte:
 * l'ultimo blocco controlla che le regole siano davvero agganciate nel suo codice.
 */

// Un database finto: risponde con le righe date, tabella per tabella, e ricorda i filtri.
function dbFinto(tabelle: Record<string, unknown[] | Error>) {
  const chiamate: Array<{ tabella: string; filtri: Record<string, unknown> }> = [];
  return {
    chiamate,
    from(tabella: string) {
      const filtri: Record<string, unknown> = {};
      const esito = () => {
        chiamate.push({ tabella, filtri });
        const r = tabelle[tabella];
        return r instanceof Error ? { data: null as unknown[] | null, error: r } : { data: r ?? [], error: null };
      };
      const q: Record<string, unknown> = {
        select: () => q, order: () => q, limit: () => q, gte: () => q,
        eq: (k: string, v: unknown) => { filtri[k] = v; return q; },
        in: (k: string, v: unknown) => { filtri[k] = v; return q; },
        maybeSingle: async () => { const e = esito(); return { data: Array.isArray(e.data) ? e.data[0] ?? null : null, error: e.error }; },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(esito()).then(ok),
      };
      return q;
    },
  };
}

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("1 · un'importazione non fa partire un'automazione per ogni riga", () => {
  it("simulazione: 500 contatti importati, trigger nuovo → nessuna partenza; inserito a mano → parte", async () => {
    const trigger = seedConfigDefaults("contatto_creato");
    expect(trigger.da_importazione).toBe("no");
    let partenze = 0;
    for (let i = 0; i < 500; i++) {
      // L'importazione scrive la fonte «importazione» sul contatto: il motore lo vede subito.
      const importato = await vieneDaImportazione(dbFinto({}), "contact_created", ID(i), { source: "importazione" });
      const payload = importato ? { _origine: ORIGINE_IMPORTAZIONE } : {};
      if (!saltaPerImportazione(trigger, payload)) partenze++;
    }
    expect(partenze).toBe(0);
    const aMano = await vieneDaImportazione(dbFinto({ importazioni_registro_creati: [] }), "contact_created", ID(999), { source: "manuale" });
    expect(aMano).toBe(false);
    expect(saltaPerImportazione(trigger, {})).toBe(false);
  });

  it("il file con una colonna «fonte» sua: decide il registro delle importazioni", async () => {
    const db = dbFinto({ importazioni_registro_creati: [{ registro_id: ID(1) }] });
    expect(await vieneDaImportazione(db, "contact_created", ID(7), { source: "fiera" })).toBe(true);
    expect(db.chiamate[0].filtri).toMatchObject({ tipo: "contatto", elemento_id: ID(7) });
  });

  it("l'opportunità importata si cerca con il SUO id, non con quello del contatto iscritto", async () => {
    const db = dbFinto({ importazioni_registro_creati: [{ registro_id: ID(1) }] });
    expect(await vieneDaImportazione(db, "opportunity_created", ID(7), { opportunity_id: ID(8) })).toBe(true);
    expect(db.chiamate[0].filtri).toMatchObject({ tipo: "opportunita", elemento_id: ID(8) });
  });

  it("un'automazione fatta prima della scelta non cambia: gli importati entrano come sempre", () => {
    expect(saltaPerImportazione({}, { _origine: ORIGINE_IMPORTAZIONE })).toBe(false);
    expect(saltaPerImportazione({ da_importazione: "si" }, { _origine: ORIGINE_IMPORTAZIONE })).toBe(false);
  });

  it("gli altri eventi non si guardano nemmeno, e un registro illeggibile non ferma niente", async () => {
    const db = dbFinto({});
    expect(await vieneDaImportazione(db, "order_created", ID(1), {})).toBe(false);
    expect(db.chiamate).toHaveLength(0);
    expect(await vieneDaImportazione(dbFinto({ importazioni_registro_creati: new Error("giù") }), "contact_created", ID(1), {})).toBe(false);
    expect(eventoImportato(null)).toBe(false);
  });

  it("la scelta c'è sui due trigger che un'importazione può far scattare in massa", () => {
    for (const id of ["contatto_creato", "opportunita_creata"]) {
      expect(TRIGGER_MAP[id].configSchema.find((f) => f.id === "da_importazione")?.defaultValue, id).toBe("no");
    }
  });
});

describe("2 · tetto di messaggi alla stessa persona", () => {
  const adesso = new Date("2026-12-18T12:00:00Z");
  const oreFa = (h: number) => new Date(adesso.getTime() - h * 3600_000).toISOString();

  it("simulazione: tre automazioni scrivono alla stessa persona; oltre il tetto il messaggio aspetta, non si perde", () => {
    const tetto = TETTO_PERSONA_GIORNO.whatsapp;
    const partiti: string[] = [];
    let rinviati = 0;
    for (let i = 0; i < tetto + 3; i++) {
      const esito = valutaTetto(partiti, tetto, adesso);
      if (esito.oltre) rinviati++; else partiti.push(oreFa(i * 0.1));
    }
    expect(partiti).toHaveLength(tetto);
    expect(rinviati).toBe(3);
  });

  it("dice fra quanto riprovare: quando il messaggio più vecchio esce dalle 24 ore", () => {
    const invii = [oreFa(23), oreFa(5), oreFa(4), oreFa(3), oreFa(2), oreFa(1)];
    const esito = valutaTetto(invii, 6, adesso);
    expect(esito).toMatchObject({ oltre: true, inviati: 6, tetto: 6 });
    expect(esito.riprovaTraMinuti).toBeGreaterThanOrEqual(60);
    expect(esito.riprovaTraMinuti).toBeLessThanOrEqual(62);
  });

  it("i messaggi di ieri l'altro non contano, e con tetto 0 non c'è tetto", () => {
    expect(valutaTetto([oreFa(30), oreFa(25), oreFa(1)], 2, adesso).oltre).toBe(false);
    expect(valutaTetto(Array.from({ length: 50 }, () => oreFa(1)), 0, adesso).oltre).toBe(false);
  });

  it("il tetto si può cambiare sulla singola automazione, per tutti i canali o per uno", () => {
    expect(tettoPersona({}, "email")).toBe(TETTO_PERSONA_GIORNO.email);
    expect(tettoPersona({ tetto_persona_giorno: 2 }, "email")).toBe(2);
    expect(tettoPersona({ tetto_persona_giorno: { whatsapp: 1 } }, "whatsapp")).toBe(1);
    expect(tettoPersona({ tetto_persona_giorno: { whatsapp: 1 } }, "sms")).toBe(TETTO_PERSONA_GIORNO.sms);
    expect(tettoPersona({ tetto_persona_giorno: "tanti" }, "sms")).toBe(TETTO_PERSONA_GIORNO.sms);
  });

  it("contano solo i messaggi alla persona, sul canale giusto; le notifiche al team no", async () => {
    expect(canaleVersoPersona({ item_id: "invia_notifica_inapp" })).toBeNull();
    expect(canaleVersoPersona({ item_id: "crea_task" })).toBeNull();
    expect(canaleVersoPersona({ item_id: "invia_whatsapp_locale_azienda" })).toBe("whatsapp");
    const db = dbFinto({
      automation_enrollments: [{ id: "e1" }, { id: "e2" }],
      automation_execution_log: [
        { created_at: oreFa(1), input_json: { config: { item_id: "invia_whatsapp" } } },
        { created_at: oreFa(2), input_json: { config: { item_id: "invia_email" } } },
        { created_at: oreFa(3), input_json: { config: { item_id: "crea_task" } } },
        { created_at: oreFa(4), input_json: { config: { action_type: "send_whatsapp" } } },
      ],
    });
    expect(await inviiAllaPersona(db, "az", ID(1), "whatsapp", adesso)).toHaveLength(2);
    expect(db.chiamate[1].filtri).toMatchObject({ company_id: "az", enrollment_id: ["e1", "e2"], status: "success", node_type: "action" });
  });

  it("se il registro non si legge il tetto non decide: il messaggio parte come prima", async () => {
    expect(await inviiAllaPersona(dbFinto({ automation_enrollments: new Error("giù") }), "az", ID(1), "email", adesso)).toBeNull();
    expect(await inviiAllaPersona(dbFinto({ automation_enrollments: [] }), "az", ID(1), "email", adesso)).toEqual([]);
  });
});

describe("3 · consenso marketing", () => {
  it("simulazione: invio «solo con consenso» a tre contatti → parte solo per chi l'ha dato", () => {
    const passo = { item_id: "invia_email", solo_con_consenso: true };
    const contatti = [{ marketing_consent: true }, { marketing_consent: false }, { marketing_consent: null }];
    expect(contatti.map((c) => !consensoMancante(passo, c))).toEqual([true, false, false]);
    expect(consensoMancante(passo, null)).toBe(true);
  });

  it("senza la scelta accesa il passo si comporta come sempre", () => {
    expect(consensoMancante({ item_id: "invia_email" }, { marketing_consent: false })).toBe(false);
  });

  it("la scelta c'è su tutti gli invii alla persona", () => {
    for (const id of ["invia_email", "invia_whatsapp", "invia_sms", "invia_whatsapp_locale_azienda"]) {
      expect(ACTION_MAP[id].configSchema.find((f) => f.id === "solo_con_consenso")?.type, id).toBe("boolean");
    }
  });
});

describe("4 · catene e ripetizioni", () => {
  it("simulazione: A iscrive in B, B iscrive in A → il giro si ferma al secondo passaggio da A", () => {
    let payload: Record<string, unknown> = {};
    const giro: string[] = [];
    for (const flusso of ["A", "B", "A", "B", "A"]) {
      if (catenaBloccata(payload, flusso)) break;
      giro.push(flusso);
      payload = { _catena: allungaCatena(payload, flusso) };
    }
    expect(giro).toEqual(["A", "B"]);
  });

  it("una catena di automazioni tutte diverse si ferma comunque alla lunghezza massima", () => {
    let payload: Record<string, unknown> = {};
    let passaggi = 0;
    for (let i = 0; i < 20; i++) {
      if (catenaBloccata(payload, `f${i}`)) break;
      passaggi++;
      payload = { _catena: allungaCatena(payload, `f${i}`) };
    }
    expect(passaggi).toBe(CATENA_MASSIMA);
  });

  it("simulazione: un'automazione che modifica ciò che la fa ripartire, una volta al minuto → fermata alla ventesima", () => {
    const adesso = new Date("2026-12-18T12:00:00Z");
    const partenze: string[] = [];
    let partite = 0;
    for (let minuto = 59; minuto >= 0; minuto--) {
      if (ripetizioneEccessiva("contact_updated", partenze, adesso)) continue;
      partenze.push(new Date(adesso.getTime() - minuto * 60_000).toISOString());
      partite++;
    }
    expect(partite).toBe(20);
  });

  it("una chat non è un giro a vuoto: i messaggi ricevuti non si contano", () => {
    const tante = Array.from({ length: 80 }, () => new Date().toISOString());
    expect(ripetizioneEccessiva("whatsapp_message_received", tante)).toBe(false);
    expect(ripetizioneEccessiva("contact_updated", tante)).toBe(true);
    // Le partenze di ieri non contano.
    expect(ripetizioneEccessiva("contact_updated", tante.map(() => "2020-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("5 · controlli a tempo senza arretrato", () => {
  const acceso = { attivo_dal: "2026-12-18T09:00:00Z" };

  it("simulazione: «fattura scaduta da 3 giorni» accesa oggi su 200 fatture vecchie e 2 nuove → partono le 2", () => {
    const vecchie = Array.from({ length: 200 }, (_, i) => `2026-0${1 + (i % 9)}-10`);
    const nuove = ["2026-12-15", "2026-12-17"]; // scadute da 3 giorni proprio oggi, o fra due giorni
    const partono = [...vecchie, ...nuove].filter((scadenza) => !arretratoDaSaltare({}, acceso, scadenza, 3));
    expect(partono).toEqual(nuove);
  });

  it("chi vuole recuperare l'arretrato lo dice sul trigger", () => {
    expect(arretratoDaSaltare({ includi_arretrato: true }, acceso, "2026-01-10", 3)).toBe(false);
  });

  it("un'automazione accesa prima di questa regola non ha la data: non cambia niente", () => {
    expect(accesaDal({})).toBeNull();
    expect(arretratoDaSaltare({}, {}, "2020-01-01", 0)).toBe(false);
    expect(arretratoDaSaltare({}, { operations_attivo_dal: "2026-12-18T09:00:00Z" }, "2026-01-10", 0)).toBe(true);
  });

  it("la scelta c'è sui sette controlli che guardano all'indietro", () => {
    for (const id of ["opportunita_stale", "ordine_in_ritardo", "fattura_scaduta", "preventivo_senza_risposta", "ticket_senza_risposta", "cantiere_in_ritardo", "task_scaduto"]) {
      expect(TRIGGER_MAP[id].configSchema.find((f) => f.id === "includi_arretrato")?.type, id).toBe("boolean");
    }
  });
});

describe("6 · piano e moduli", () => {
  beforeEach(() => dimenticaPiani());

  it("simulazione: piano senza Assistenza → gli eventi dei ticket non fanno partire niente, il resto sì", () => {
    const piano = { status: "active", is_full_plan: false, included_modules: ["orders", "customers"] };
    expect(pianoConsente(piano, "ticket_created").consentito).toBe(false);
    expect(pianoConsente(piano, "order_created").consentito).toBe(true);
    expect(pianoConsente(piano, "contact_created").consentito).toBe(true);
    expect(moduloDellEvento("stock_below_minimum")).toBe("warehouse");
    expect(moduloDellEvento("leave_requested")).toBe("employees");
  });

  it("azienda sospesa: niente automazioni; piano completo o non leggibile: tutto come prima", () => {
    expect(pianoConsente({ status: "suspended", is_full_plan: true }, "contact_created").consentito).toBe(false);
    expect(pianoConsente({ status: "active", is_full_plan: true, included_modules: [] }, "ticket_created").consentito).toBe(true);
    expect(pianoConsente({ status: "active", included_modules: null }, "ticket_created").consentito).toBe(true);
    expect(pianoConsente(null, "ticket_created").consentito).toBe(true);
  });

  it("il piano si legge una volta e si ricorda per cinque minuti; se non si legge non ferma niente", async () => {
    const db = dbFinto({ companies: [{ status: "active", trial_ends_at: null, subscription_plans: { is_full_plan: false, included_modules: ["orders"] } }] });
    const a = await leggiPiano(db, "az", 0);
    await leggiPiano(db, "az", 60_000);
    expect(a).toMatchObject({ status: "active", is_full_plan: false, included_modules: ["orders"] });
    expect(db.chiamate).toHaveLength(1);
    await leggiPiano(db, "az", 6 * 60_000);
    expect(db.chiamate).toHaveLength(2);
    expect(await leggiPiano(dbFinto({ companies: new Error("giù") }), "altra", 0)).toBeNull();
  });
});

describe("le protezioni sono agganciate nel motore", () => {
  const motore = readFileSync(resolve(__dirname, "../../../supabase/functions/process-automation/index.ts"), "utf8");
  const aTempo = readFileSync(resolve(__dirname, "../../../supabase/functions/check-scheduled-triggers/index.ts"), "utf8");
  const editor = readFileSync(resolve(__dirname, "../../hooks/useAutomationBuilder.ts"), "utf8");

  it("all'arrivo di un evento: piano, importazione, catena, ripetizioni", () => {
    for (const pezzo of ["pianoConsente(await leggiPiano(", "await vieneDaImportazione(", "catenaBloccata(enrichedPayload, flow.id)", "ripetizioneEccessiva(String(canonicalEvent)", "saltaPerImportazione(candidate.config_json"]) {
      expect(motore, pezzo).toContain(pezzo);
    }
  });

  it("la catena viaggia con l'iscrizione, anche quando un'automazione ne iscrive un'altra", () => {
    expect(motore).toContain("_catena: allungaCatena(enrichedPayload, flow.id)");
    expect(motore).toContain("catenaBloccata({ _catena: catenaFinQui }, targetFlowId)");
    expect(motore).toContain("_catena: allungaCatena(item.context_json.payload, item.flow_id)");
    expect(motore).toContain("...(ingresso ? { context_json: item.context_json } : {})");
  });

  it("prima di un invio: consenso e tetto per persona, PRIMA di prenotare il posto al minuto e la conferma", () => {
    const consenso = motore.indexOf("consensoMancante(node.config_json, chi)");
    const tetto = motore.indexOf("valutaTetto(invii, tetto)");
    const freno = motore.indexOf('supabase.rpc("freno_invii_prenota"');
    const conferma = motore.indexOf("claimOperationsApproval(supabase, item.company_id");
    const esecuzione = motore.indexOf("result = protezioneEsito ? protezioneEsito");
    expect(consenso).toBeGreaterThan(0);
    expect(tetto).toBeGreaterThan(consenso);
    expect(freno).toBeGreaterThan(tetto);
    expect(conferma).toBeGreaterThan(freno);
    expect(esecuzione).toBeGreaterThan(conferma);
    expect(motore).toContain("if (!protezioneEsito && policyDecision.allowed && policyDecision.requiresApproval)");
  });

  it("i sette controlli a tempo saltano l'arretrato, e la pubblicazione timbra la data di accensione", () => {
    expect(aTempo.match(/arretratoDaSaltare\(cfg, flow\.config_json/g)).toHaveLength(8);
    expect(editor).toContain("attivo_dal: new Date().toISOString()");
  });
});

// ── «Una situazione che dura da troppo»: trigger a tempo generico ──

describe("una situazione che dura da troppo", () => {
  const adesso = new Date("2026-12-18T10:00:00Z");
  // Database finto che applica davvero i due filtri che contano: la data limite e lo stato.
  function dbSituazioni(tabelle: Record<string, Array<Record<string, unknown>>>) {
    const letture: Array<{ tabella: string; filtri: Record<string, unknown> }> = [];
    return {
      letture,
      from(tabella: string) {
        let dati = [...(tabelle[tabella] ?? [])];
        const filtri: Record<string, unknown> = {};
        const q: Record<string, unknown> = {
          select: () => q, order: () => q, limit: () => q, is: () => q, not: () => q,
          eq: (k: string, v: unknown) => { filtri[k] = v; if (k === "status") dati = dati.filter((r) => r.status === v); return q; },
          lte: (k: string, v: string) => { filtri[k] = v; dati = dati.filter((r) => String(r[k]) <= v); return q; },
          then: (ok: (v: unknown) => unknown) => { letture.push({ tabella, filtri }); return Promise.resolve({ data: dati, error: null }).then(ok); },
        };
        return q;
      },
    };
  }
  const giorniFa = (g: number) => new Date(adesso.getTime() - g * 86_400_000).toISOString();

  it("simulazione: preventivi preparati e mai inviati → escono solo quelli fermi da almeno 3 giorni", async () => {
    const db = dbSituazioni({ quotes: [
      { id: "vecchio", quote_number: "PRV-1", total: 900, client_name: "Rossi", created_at: giorniFa(5) },
      { id: "fresco", quote_number: "PRV-2", total: 100, client_name: "Bianchi", created_at: giorniFa(1) },
    ] });
    const righe = await righeDellaSituazione(db, "az", { situazione: "preventivo_non_inviato", giorni: 3 }, adesso);
    expect(righe.map((r) => r.entityId)).toEqual(["vecchio"]);
    expect(righe[0]).toMatchObject({ entityType: "quote", payload: { quote_number: "PRV-1", giorni_fermo: 5 } });
    expect(db.letture[0].filtri.company_id).toBe("az");
  });

  it("simulazione: commessa ferma → le concluse non contano, e si può restringere a uno stato", async () => {
    const ordini = [
      { id: "ferma", status: "in_attesa_materiale", updated_at: giorniFa(12) },
      { id: "altra", status: "in_lavorazione", updated_at: giorniFa(12) },
      { id: "chiusa", status: "completato", updated_at: giorniFa(40) },
      { id: "mossa", status: "in_attesa_materiale", updated_at: giorniFa(2) },
    ];
    const tutte = await righeDellaSituazione(dbSituazioni({ orders: ordini }), "az", { situazione: "commessa_ferma", giorni: 10 }, adesso);
    expect(tutte.map((r) => r.entityId).sort()).toEqual(["altra", "ferma"]);
    const una = await righeDellaSituazione(dbSituazioni({ orders: ordini }), "az", { situazione: "commessa_ferma", giorni: 10, stato: "in_attesa_materiale" }, adesso);
    expect(una.map((r) => r.entityId)).toEqual(["ferma"]);
  });

  it("simulazione: appuntamento passato senza esito → iscrive il contatto, e chi non ha contatto resta fuori", async () => {
    const db = dbSituazioni({ appointments: [
      { id: "a1", title: "Sopralluogo", appointment_date: "2026-12-10", contact_id: "c1", status: "confermato" },
      { id: "a2", title: "Blocco", appointment_date: "2026-12-10", contact_id: null, status: "confermato" },
      { id: "a3", title: "Domani", appointment_date: "2026-12-19", contact_id: "c3", status: "confermato" },
    ] });
    const righe = await righeDellaSituazione(db, "az", { situazione: "appuntamento_senza_esito", giorni: 2 }, adesso);
    expect(righe.map((r) => [r.entityId, r.entityType])).toEqual([["c1", "contact"]]);
    expect(inizioComeData(righe[0].inizio)).toBe("2026-12-10T12:00:00Z");
  });

  it("riarmo: la stessa commessa che si sblocca e si riferma ha un altro «inizio», quindi un altro avviso", async () => {
    const prima = await righeDellaSituazione(dbSituazioni({ orders: [{ id: "o", status: "sospesa", updated_at: giorniFa(30) }] }), "az", { situazione: "commessa_ferma", giorni: 10 }, adesso);
    const dopo = await righeDellaSituazione(dbSituazioni({ orders: [{ id: "o", status: "sospesa", updated_at: giorniFa(11) }] }), "az", { situazione: "commessa_ferma", giorni: 10 }, adesso);
    expect(prima[0].inizio).not.toBe(dopo[0].inizio);
  });

  it("configurazione sbagliata: errore chiaro, nessuna lettura", async () => {
    await expect(righeDellaSituazione(dbSituazioni({}), "az", { giorni: 3 }, adesso)).rejects.toThrow("Scegli quale situazione");
    await expect(righeDellaSituazione(dbSituazioni({}), "az", { situazione: "tutto", giorni: 3 }, adesso)).rejects.toThrow("Scegli quale situazione");
    expect(() => giorniSituazione({ giorni: 0 })).toThrow();
    expect(giorniSituazione({})).toBe(3);
  });

  it("l'editor offre le stesse situazioni che il controllo sa cercare, e il controllo è agganciato", () => {
    const campo = TRIGGER_MAP.situazione_che_dura.configSchema.find((f) => f.id === "situazione");
    expect(campo?.options).toEqual(OPZIONI_SITUAZIONE);
    expect(SITUAZIONI.map((s) => s.id)).toEqual(["preventivo_non_inviato", "appuntamento_senza_esito", "commessa_ferma"]);
    const aTempo = readFileSync(resolve(__dirname, "../../../supabase/functions/check-scheduled-triggers/index.ts"), "utf8");
    const motore = readFileSync(resolve(__dirname, "../../../supabase/functions/process-automation/index.ts"), "utf8");
    expect(aTempo).toContain('situazione_che_dura: "situation_lasting"');
    expect(aTempo).toContain('case "situation_lasting": {');
    expect(aTempo).toContain("_automation_occurrence: `${cfg.situazione}:${riga.entityId}:${riga.inizio}`");
    expect(motore).toContain('situazione_che_dura: "situation_lasting"');
  });
});

// ── Moduli economici: nove segnali agganciati, numeri nelle condizioni, ricontrollo dell'incasso ──

describe("segnali dei moduli economici", () => {
  const SEGNALI: Record<string, string> = {
    commessa_margine_sotto_soglia: "order_margin_alert", commessa_margine_in_calo: "order_margin_drop",
    commessa_budget_soglia: "order_budget_threshold", commessa_costi_avanti_ai_lavori: "order_cost_ahead_of_progress",
    sal_non_fatturato: "sal_not_invoiced", costi_non_attribuiti: "unassigned_costs_digest", incasso_scaduto: "receivable_overdue",
    controllo_acquisti_eccezione: "operations_exception_opened", controllo_acquisti_risolto: "operations_exception_closed",
  };
  const motore = readFileSync(resolve(__dirname, "../../../supabase/functions/process-automation/index.ts"), "utf8");

  it("i nove punti di partenza sono nel catalogo e nella mappa del motore", () => {
    for (const [id, evento] of Object.entries(SEGNALI)) {
      expect(TRIGGER_MAP[id], id).toBeTruthy();
      expect(motore, id).toContain(`    ${id}: "${evento}",`);
      expect(TRIGGER_MAP[id].label).not.toMatch(/trigger|flow|deal|ID\b/i);
    }
  });

  it("i numeri del segnale sono dichiarati come numeri, così l'editor li offre nelle condizioni", () => {
    const numeri = (id: string) => TRIGGER_MAP[id].outputVariables.filter((v) => v.type === "number").map((v) => v.id);
    expect(numeri("incasso_scaduto")).toEqual(expect.arrayContaining(["residuo", "giorni_scaduta", "gradino", "importo"]));
    expect(numeri("commessa_budget_soglia")).toEqual(expect.arrayContaining(["soglia", "consumo_perc"]));
    expect(numeri("commessa_margine_sotto_soglia")).toEqual(expect.arrayContaining(["margine_perc", "soglia_perc"]));
  });

  it("simulazione: incasso ancora aperto → si prosegue; saldato, annullato o sparito → ci si ferma; illeggibile → si riprova", () => {
    expect(incassoDaFermare({ amount: 1000, paid_amount: 400, status: "aperta" })).toBe("aperto");
    expect(incassoDaFermare({ amount: 1000, paid_amount: 1000, status: "aperta" })).toBe("saldato");
    expect(incassoDaFermare({ amount: 1000, paid_amount: 1000.004, status: "aperta" })).toBe("saldato");
    expect(incassoDaFermare({ amount: 1000, paid_amount: 0, status: "Pagata" })).toBe("saldato");
    expect(incassoDaFermare({ amount: 1000, paid_amount: 0, status: "annullata" })).toBe("saldato");
    expect(incassoDaFermare(null)).toBe("saldato");
    expect(incassoDaFermare(null, { message: "giù" })).toBe("illeggibile");
    expect(incassoDaFermare({ amount: null, paid_amount: 0, status: "aperta" })).toBe("illeggibile");
  });

  it("il motore ricontrolla la scadenza prima delle protezioni sui messaggi, e legge le scadenze dalla tabella giusta", () => {
    expect(motore.indexOf('item.entity_type === "scadenza"')).toBeGreaterThan(0);
    expect(motore.indexOf('item.entity_type === "scadenza"')).toBeLessThan(motore.indexOf("canaleVersoPersona(node.config_json)"));
    expect(readFileSync(resolve(__dirname, "../../../supabase/functions/_shared/automationContext.ts"), "utf8")).toContain('scadenza: "scadenze"');
  });
});

// ── Unione dei tre rami (18/12/2026): agganci dei moduli economici e operativi ──

describe("agganci dei moduli economici e operativi", () => {
  const motore = readFileSync(resolve(__dirname, "../../../supabase/functions/process-automation/index.ts"), "utf8");
  const contesto = readFileSync(resolve(__dirname, "../../../supabase/functions/_shared/automationContext.ts"), "utf8");
  const tutti = { ...ECONOMIA_TRIGGER_EVENT_MAP, ...ECONOMIA_TRIGGER_EVENT_MAP_B };

  it("i 27 segnali economici: stessa mappa nell'elenco vero e nel motore, ogni dato con un nome in italiano", () => {
    expect(Object.keys(tutti)).toHaveLength(27);
    for (const [id, evento] of Object.entries(tutti)) expect(motore, id).toContain(`    ${id}: "${evento}",`);
    expect(VOCI_ECONOMIA.map((v) => v.id).sort()).toEqual(Object.keys(tutti).sort());
    expect(CHIAVI_SENZA_ETICHETTA).toEqual([]);
  });

  it("finché le bozze del database non sono applicate, i segnali economici non si offrono nell'editor", () => {
    expect(SEGNALI_ECONOMIA_ACCESI).toBe(false);
    const offerti = Object.values(TRIGGERS_BY_CATEGORY).flat().map((t) => t.id);
    for (const id of Object.keys(tutti)) expect(offerti, id).not.toContain(id);
    expect(offerti).toContain("fattura_scaduta");
  });

  it("rientro per evento: il punto di partenza nasce con «riparte a ogni evento», quelli di sempre no", () => {
    expect(seedConfigDefaults("sal_non_fatturato").allow_re_enrollment).toBe(true);
    expect(seedConfigDefaults("incasso_scaduto").allow_re_enrollment).toBe(true);
    expect(seedConfigDefaults("contatto_creato").allow_re_enrollment).toBeUndefined();
    expect(seedConfigDefaults("fattura_scaduta").allow_re_enrollment).toBeUndefined();
  });

  it("il motore sa caricare scadenza, fattura nativa, ordine al fornitore, mezzo, rapportino, richiesta di ferie, verbale di collaudo", () => {
    for (const riga of ['scadenza: "scadenze"', 'documento_fiscale: "documenti_fiscali"', 'ordine_acquisto: "purchase_orders"', 'mezzo: "mezzi"',
      'rapportino_campo: "campo_rapportini"', 'richiesta_ferie: "hr_richieste"', 'verbale_collaudo: "order_acceptance_reports"']) expect(contesto).toContain(riga);
    expect(contesto).toContain('rapportino_campo: "rapportino_id", richiesta_ferie: "richiesta_id", verbale_collaudo: "verbale_id"');
  });

  it("simulazione: stesso debito, due segnali → nella stessa automazione passa solo il primo", () => {
    const fattura = "f1", cliente = "c1";
    const daFattura = chiaviDebito("invoice_overdue", fattura, { client_id: cliente });
    const daIncasso = chiaviDebito("receivable_overdue", "scad-9", { invoice_id: fattura, contact_id: cliente });
    expect(daFattura).toEqual(["fattura:f1", "cliente:c1"]);
    const registro = [{ input_json: { trigger_event: "invoice_overdue", payload: { _debito: daFattura } } }];
    expect(debitoGiaSegnalato("receivable_overdue", daIncasso, registro)).toBe(true);
    // lo stesso segnale che torna al gradino dopo NON è un doppione
    expect(debitoGiaSegnalato("invoice_overdue", daFattura, registro)).toBe(false);
    // un altro cliente, un'altra fattura
    expect(debitoGiaSegnalato("receivable_overdue", chiaviDebito("receivable_overdue", "s2", { invoice_id: "f2", contact_id: "c2" }), registro)).toBe(false);
    // gli altri eventi non c'entrano
    expect(chiaviDebito("order_overdue", "o1", { contact_id: cliente })).toEqual([]);
  });

  it("simulazione: filtro sul dato dell'evento (esito del collaudo, gradino dei giorni)", () => {
    const collaudo = { filtri_evento: [{ campo: "esito", operatore: "uguale", valore: "negativo" }] };
    expect(matchesAutomationTriggerConfig(collaudo, { esito: "negativo" })).toBe(true);
    expect(matchesAutomationTriggerConfig(collaudo, { esito: "positivo" })).toBe(false);
    expect(matchesAutomationTriggerConfig(collaudo, {})).toBe(false);
    const gradino = { filtri_evento: [{ campo: "gradino", operatore: "maggiore_uguale", valore: 15 }, { campo: "residuo", operatore: "maggiore", valore: 500 }] };
    expect(matchesAutomationTriggerConfig(gradino, { gradino: 30, residuo: 900 })).toBe(true);
    expect(matchesAutomationTriggerConfig(gradino, { gradino: 30, residuo: 100 })).toBe(false);
    expect(matchesAutomationTriggerConfig(gradino, { gradino: 7, residuo: 900 })).toBe(false);
    // scritto male → non parte; senza filtro → come prima
    expect(matchesAutomationTriggerConfig({ filtri_evento: "esito=negativo" }, { esito: "negativo" })).toBe(false);
    expect(matchesAutomationTriggerConfig({ filtri_evento: [{ campo: "esito", operatore: "simile", valore: "x" }] }, { esito: "x" })).toBe(false);
    expect(matchesAutomationTriggerConfig({}, { esito: "negativo" })).toBe(true);
  });

  it("simulazione: passo verso il cliente senza contatto → saltato e si prosegue; gli altri errori restano", async () => {
    const nessuno = async (): Promise<null> => null, esiste = async () => ({ id: "c1", phone: null as string | null });
    const whatsapp = { item_id: "invia_whatsapp" }, email = { item_id: "invia_email" };
    for (const error of ERRORI_SENZA_CONTATTO) {
      const esito = { success: false, error };
      expect(motore, error).toContain(`"${error}"`);
      expect(await saltaSeSenzaContatto(esito, "appointment", email, nessuno), error).toMatchObject({ success: true, output: { saltato: "senza_contatto" } });
      // il contatto c'è ma gli manca un recapito: resta un errore da sistemare
      expect(await saltaSeSenzaContatto(esito, "appointment", email, esiste), error).toBe(esito);
      // chi è iscritto è proprio il contatto: resta un errore
      expect(await saltaSeSenzaContatto(esito, "contact", whatsapp, nessuno), error).toBe(esito);
    }
    const errore = { success: false, error: "Contatto non trovato per questa azienda" };
    expect(await saltaSeSenzaContatto(errore, "order", { item_id: "crea_task" }, nessuno)).toBe(errore);
    expect(await saltaSeSenzaContatto(errore, "order", whatsapp, async () => { throw new Error("lettura fallita"); })).toBe(errore);
    const altro = { success: false, error: "Il servizio WhatsApp non risponde" };
    expect(await saltaSeSenzaContatto(altro, "order", whatsapp, nessuno)).toBe(altro);
    expect(motore).toContain("await saltaSeSenzaContatto(result, item.entity_type, node.config_json");
  });
});

describe("elenco automazioni: gli avvisi di errore", () => {
  it("nessun nome locale copre la funzione che scrive il messaggio", () => {
    const pagina = readFileSync(resolve(process.cwd(), "src/components/marketing/automations/AutomationFlowsList.tsx"), "utf8");
    expect(pagina).toContain("description: messaggioErrore(err)");
    expect(pagina).not.toMatch(/(const|let)\s+messaggioErrore\b/);
  });
});
