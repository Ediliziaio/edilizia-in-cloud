/** Risposte inventate per scheda, scadenzario, chiusure ed esportazioni: le modifiche valgono finché la pagina è aperta. */
type R = Record<string, unknown>;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fra = (g: number) => { const d = new Date(); d.setDate(d.getDate() + g); return iso(d); };
const COLLEGHI = [{ user_id: "demo", nome: "Giulia Conti", ruolo: "owner", sono_io: true }, { user_id: "c2", nome: "Marco Testa", ruolo: "collaborator", sono_io: false }, { user_id: "c3", nome: "Sara Lettrice", ruolo: "viewer", sono_io: false }, { user_id: "c4", nome: "Luca Ferri", ruolo: "collaborator", sono_io: false }];
const nomeDi = (id: unknown) => COLLEGHI.find((c) => c.user_id === id)?.nome ?? null;
const clienti: R[] = [["demo", "Chiamare la signora Anna dopo le 9", "mensile", "ordinario"], ["c2", null, "trimestrale", "ordinario"], ["demo", null, "mensile", "ordinario"], [null, null, null, null], ["c2", null, "trimestrale", "forfettario"]]
  .map(([responsabile, nota, iva_periodicita, iva_regime], i) => ({ company_id: `az-${i}`, responsabile, nota, iva_periodicita, iva_regime }));
let prossimo = 10;
const attivita: R[] = [
  { origine: "studio", id: "s1", company_id: "az-0", chiave: null, titolo: "Chiedere gli estratti conto", scadenza: fra(3), stato: "in_corso", assegnata_a: "c2", nota: "Manca la banca principale", importo: null, chiusa_da: null, chiusa_il: null },
  { origine: "studio", id: "s2", company_id: "az-3", chiave: null, titolo: "Raccogliere i dati per la dichiarazione", scadenza: fra(-6), stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null },
];
const azienda: R[] = [
  { origine: "azienda", id: null, company_id: "az-0", chiave: `f24:${fra(0)}`, titolo: "F24: Ritenute lavoro dipendente, Contributi INPS", scadenza: fra(0), stato: "da_fare", assegnata_a: null, nota: null, importo: 4312.4, chiusa_da: null, chiusa_il: null },
  { origine: "azienda", id: "x1", company_id: "az-2", chiave: "adempimento:x1", titolo: "Diritto camerale", scadenza: fra(12), stato: "fatto", assegnata_a: null, nota: null, importo: 120, chiusa_da: null, chiusa_il: null },
];
const chiusure = new Map<string, R>();
const controlli = (i: number, dal: string) => ({ emesse: 24 - i * 4, ricevute: i === 4 ? 0 : 41 - i * 6, bozze: i === 1 ? 3 : 0, scartate: i === 2 ? 1 : 0, da_contabilizzare: [12, 0, 7, 1, 0][i], senza_importi: i === 2 ? 2 : 0, possibili_doppioni: i === 0 && dal ? 2 : 0 });
const si = (x: unknown) => x as never as R;

// Revisione per controlli del mese scorso: un'attesa, un lavoro in corso, un verificato poi riaperto.
const oggiFinto = new Date(), dalScorso = iso(new Date(oggiFinto.getFullYear(), oggiFinto.getMonth() - 1, 1)), alScorso = iso(new Date(oggiFinto.getFullYear(), oggiFinto.getMonth(), 0));
const numeriFinti = (i: number, dal: string, controllo: string): R => {
  const { da_contabilizzare, ...doc } = controlli(i, dal);
  return controllo === "documenti_ricevuti" ? doc : controllo === "prima_nota" ? { da_contabilizzare } : controllo === "banca" ? { movimenti: [14, 0, 3, 0, 0][i] }
    : controllo === "registri_iva" ? { lipe_confermate: i === 0 ? 1 : 0, lipe_inviate: 0 } : {};
};
// Bagni Modello è forfettario e senza dipendenti: F24 fuori dall'incarico.
const report = new Map<string, R>();
const disattivati = new Set<unknown>();
// Messaggi con le imprese: Edil Nord ha scritto e lo studio non ha ancora letto.
const ore = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
// Clienti in arrivo: una richiesta in attesa, una collegata, un'azienda creata dallo studio con l'invito non partito.
const giorniFa = (g: number) => new Date(Date.now() - g * 86_400_000).toISOString();
const richiesteCollegamento: R[] = [
  { id: "rc1", partita_iva: "04455667788", messaggio: "Seguiamo la vostra contabilità dal 2024", chiesta_da: "Giulia Esempio", creata_il: giorniFa(3), scade_il: giorniFa(-27), stato: "in_attesa", company_id: null, azienda: null },
  { id: "rc2", partita_iva: "01234567890", messaggio: null, chiesta_da: "Giulia Esempio", creata_il: giorniFa(20), scade_il: giorniFa(-10), stato: "collegata", company_id: "az-1", azienda: "Impianti Demo Srl" },
];
const preseInCarico: R[] = [
  { company_id: "az-3", azienda: "Coperture Campione Srl", email_titolare: "titolare@coperture.it", creata_il: giorniFa(2), invito_esito: "errore", invito_il: giorniFa(2),
    invito_errore: "Casella del destinatario piena", tentativi: 1, titolare_attivo: false, delega_confermata_il: null, livello: "operational" },
];
const messaggi: R[] = [
  { id: "m1", company_id: "az-0", da_studio: true, autore: "demo", testo: "Buongiorno, ci mandate gli estratti conto di novembre? Manca la banca principale.", creato_il: ore(50), letto_il: ore(30) },
  { id: "m2", company_id: "az-0", da_studio: false, autore: null, nome: "Paolo Rossi", testo: "Ve li carichiamo domani. La carta aziendale serve anche quella?", creato_il: ore(3), letto_il: null },
  { id: "m3", company_id: "az-2", da_studio: false, autore: null, nome: "Elena Bianchi", testo: "Abbiamo ricevuto un avviso dall'Agenzia delle Entrate: ve lo giro qui?", creato_il: ore(20), letto_il: null },
];
const sostituzioni: R[] = [{ id: "so1", assente: "c2", sostituto: "c4", dal: fra(-2), al: fra(9), motivo: "Ferie", creata_da: "Giulia Conti", creata_il: new Date().toISOString() }];
function passaLavoro(da: unknown, a: unknown, cl: boolean, at: boolean, co: boolean) {
  let c = 0, t = 0, r = 0;
  if (cl) for (const x of clienti) if (x.responsabile === da) { x.responsabile = a ?? null; c++; }
  if (at) for (const x of attivita) if (x.assegnata_a === da && ["da_fare", "in_corso"].includes(x.stato as string)) { x.assegnata_a = a ?? null; t++; }
  if (co) for (const x of revisione.values()) if (x.assegnato_a === da && !["verificato", "non_applicabile"].includes(x.stato as string)) { x.assegnato_a = a ?? null; x.revisione = Number(x.revisione) + 1; r++; }
  return { clienti: c, attivita: t, controlli: r };
}
const perimetro: R[] = [{ company_id: "az-4", controllo: "f24", motivo: "Forfettario senza dipendenti: gli F24 li prepara il consulente del lavoro", deciso_da: "Giulia Conti", deciso_il: "2026-09-02T10:00:00Z" }];
const revisione = new Map<string, R>([
  ["az-0|documenti_ricevuti", { stato: "attesa_impresa", assegnato_a: "c2", motivo: "Mancano due fatture del fornitore di ponteggi", sollecitato_il: `${dalScorso}T09:00:00Z` }],
  ["az-0|banca", { stato: "in_lavorazione", assegnato_a: "demo", motivo: null }],
  ["az-1|prima_nota", { stato: "da_verificare", assegnato_a: "demo", motivo: null }],
  ["az-2|documenti_ricevuti", { stato: "verificato", assegnato_a: "demo", motivo: "Scarto SdI già segnalato al cliente", verificato_da: "Giulia Conti", verificato_il: `${alScorso}T16:00:00Z`, fonti: { ...numeriFinti(2, dalScorso, "documenti_ricevuti"), emesse: 15 } }],
].map(([k, r]) => [`${(k as string).split("|")[0]}|${dalScorso}|${alScorso}|${(k as string).split("|")[1]}`, { verificato_da: null, verificato_il: null, fonti: null, sollecitato_il: null, revisione: 1, aggiornato_da: "Giulia Conti", aggiornato_il: null, ...(r as R) }]));
export const areaStudioFinta: Record<string, (a: Record<string, string>) => unknown> = {
  studio_perimetro_clienti: () => perimetro.map((r) => ({ ...r })),
  studio_perimetro_cliente: (a) => {
    const i = perimetro.findIndex((r) => r.company_id === a.p_azienda && r.controllo === a.p_controllo);
    if (i >= 0) perimetro.splice(i, 1);
    if (a.p_escluso as never as boolean) perimetro.push({ company_id: a.p_azienda, controllo: a.p_controllo, motivo: a.p_motivo.trim(), deciso_da: nomeDi("demo"), deciso_il: new Date().toISOString() });
    return null;
  },
  studio_revisione_controlli: (a) => [...revisione.entries()].flatMap(([k, r]) => {
    const [company_id, dal, al, controllo] = k.split("|");
    return dal === a.p_dal && al === a.p_al ? [{ company_id, controllo, ...r }] : [];
  }),
  studio_salva_controllo: (a) => {
    const k = `${a.p_azienda}|${a.p_dal}|${a.p_al}|${a.p_controllo}`, prima = revisione.get(k), verificato = a.p_stato === "verificato";
    if (Number(prima?.revisione ?? 0) !== Number(a.p_revisione)) throw { code: "40001", message: "Un collega ha appena aggiornato questo controllo: ricarica e riprova." };
    revisione.set(k, { stato: a.p_stato, assegnato_a: a.p_assegnato, motivo: a.p_motivo?.trim() || null, verificato_da: verificato ? nomeDi("demo") : null, verificato_il: verificato ? new Date().toISOString() : null,
      fonti: verificato ? numeriFinti(Number(a.p_azienda.slice(3)), a.p_dal, a.p_controllo) : null, sollecitato_il: a.p_stato === "attesa_impresa" ? prima?.sollecitato_il ?? null : null,
      revisione: Number(prima?.revisione ?? 0) + 1, aggiornato_da: nomeDi("demo"), aggiornato_il: new Date().toISOString() });
    return Number(prima?.revisione ?? 0) + 1;
  },
  studio_revisione_sollecitata: (a) => {
    let n = 0;
    for (const [k, r] of revisione) if (k.startsWith(`${a.p_azienda}|${a.p_dal}|${a.p_al}|`) && r.stato === "attesa_impresa") { r.sollecitato_il = new Date().toISOString(); n++; }
    return n;
  },
  studio_colleghi: () => COLLEGHI.filter((c) => !disattivati.has(c.user_id)).map((c) => {
    const oggi = iso(new Date()), attive = sostituzioni.filter((s) => s.dal as string <= oggi && s.al as string >= oggi);
    const sua = attive.find((s) => s.assente === c.user_id);
    return { ...c, sostituisce: attive.filter((s) => s.sostituto === c.user_id).map((s) => s.assente), sostituito_da: sua?.sostituto ?? null, assente_al: sua?.al ?? null };
  }),
  // Team: Marco Testa è in ferie, lo sostituisce Luca Ferri.
  studio_sostituzioni: () => sostituzioni.map((s) => ({ ...s })),
  studio_crea_sostituzione: (a) => { sostituzioni.unshift({ id: `so${prossimo++}`, assente: a.p_assente, sostituto: a.p_sostituto, dal: a.p_dal, al: a.p_al, motivo: a.p_motivo.trim() || null, creata_da: nomeDi("demo"), creata_il: new Date().toISOString() }); return "ok"; },
  studio_annulla_sostituzione: (a) => { sostituzioni.splice(sostituzioni.findIndex((s) => s.id === a.p_id), 1); return null; },
  studio_carico_colleghi: (a) => COLLEGHI.filter((c) => !disattivati.has(c.user_id)).map((c) => ({ user_id: c.user_id,
    clienti: clienti.filter((x) => x.responsabile === c.user_id).length,
    attivita_aperte: attivita.filter((x) => x.assegnata_a === c.user_id && ["da_fare", "in_corso"].includes(x.stato as string)).length,
    attivita_in_ritardo: attivita.filter((x) => x.assegnata_a === c.user_id && ["da_fare", "in_corso"].includes(x.stato as string) && (x.scadenza as string) < iso(new Date())).length,
    controlli_aperti: [...revisione.entries()].filter(([k, r]) => k.includes(`|${a.p_dal}|`) && r.assegnato_a === c.user_id && !["verificato", "non_applicabile"].includes(r.stato as string)).length })),
  studio_passa_lavoro: (a) => passaLavoro(a.p_da, a.p_a, si(a).p_clienti as never, si(a).p_attivita as never, si(a).p_controlli as never),
  studio_disattiva_collega: (a) => { const e = passaLavoro(a.p_utente, a.p_a, true, true, true); disattivati.add(a.p_utente); for (let i = sostituzioni.length - 1; i >= 0; i--) if ([sostituzioni[i].assente, sostituzioni[i].sostituto].includes(a.p_utente)) sostituzioni.splice(i, 1); return e; },
  studio_elenco_clienti: () => clienti.map((c) => ({ ...c })),
  studio_assegna_clienti: (a) => { for (const c of clienti) if ((a.p_aziende as never as string[]).includes(c.company_id as string)) c.responsabile = a.p_responsabile; return 1; },
  studio_nota_cliente: (a) => { clienti.find((c) => c.company_id === a.p_azienda)!.nota = a.p_nota.trim() || null; return null; },
  studio_scadenze: (a) => [...azienda, ...attivita].filter((r) => (r.scadenza as string) >= a.p_dal && (r.scadenza as string) <= a.p_al).map((r) => ({ ...r })),
  studio_segna_scadenze: (a) => {
    for (const v of a.p_voci as never as R[]) {
      let r = attivita.find((x) => (v.id ? x.id === v.id : x.company_id === v.azienda && x.chiave === v.chiave));
      if (!r) { r = { origine: "studio", id: `n${prossimo++}`, company_id: v.azienda, chiave: v.chiave, titolo: v.titolo, scadenza: v.scadenza, stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null }; attivita.push(r); }
      Object.assign(r, si(a.p_cambi));
      const chiusa = r.stato === "fatto" || r.stato === "non_dovuto";
      r.chiusa_da = chiusa ? nomeDi("demo") : null; r.chiusa_il = chiusa ? new Date().toISOString() : null;
    }
    return 1;
  },
  studio_crea_attivita: (a) => {
    let n = 0;
    for (const company_id of a.p_aziende as never as string[]) for (let g = 0; g < Number(a.p_volte); g++) {
      const d = new Date(`${a.p_scadenza}T12:00:00`); d.setMonth(d.getMonth() + g * Number(a.p_ogni_mesi));
      attivita.push({ origine: "studio", id: `n${prossimo++}`, company_id, chiave: null, titolo: a.p_titolo, scadenza: iso(d), stato: "da_fare", assegnata_a: a.p_assegnata_a, nota: a.p_nota || null, importo: null, chiusa_da: null, chiusa_il: null }); n++;
    }
    return n;
  },
  studio_elimina_attivita: (a) => { attivita.splice(attivita.findIndex((x) => x.id === a.p_id), 1); return null; },
  studio_chiusura_periodo: (a) => clienti.map((c, i): R => ({ company_id: c.company_id, ...controlli(i, a.p_dal), iva_periodicita: c.iva_periodicita, iva_regime: c.iva_regime, lipe_confermate: i === 0 ? 1 : 0, lipe_inviate: 0, mesi_chiusi_azienda: 0,
    stato: "aperta", controlli: i === 1 ? ["documenti_ricevuti", "banca"] : [], nota: null, fotografia: null, chiusa_da: null, chiusa_il: null, revisione: 0, ...chiusure.get(`${c.company_id}|${a.p_dal}|${a.p_al}`) })),
  studio_salva_chiusura: (a) => {
    const revisione = Number(a.p_revisione) + 1, chiusa = a.p_stato === "chiusa", i = Number(a.p_azienda.slice(3));
    chiusure.set(`${a.p_azienda}|${a.p_dal}|${a.p_al}`, { stato: a.p_stato, controlli: a.p_controlli, nota: a.p_nota.trim() || null, revisione, fotografia: chiusa ? { ...controlli(i, a.p_dal), emesse: controlli(i, a.p_dal).emesse - (i === 2 ? 1 : 0) } : null, chiusa_da: chiusa ? nomeDi("demo") : null, chiusa_il: chiusa ? new Date().toISOString() : null });
    return revisione;
  },
  // Report al titolare: nessuno salvato all'inizio.
  studio_richieste_collegamento: () => richiesteCollegamento.map((r) => ({ ...r })),
  studio_prese_in_carico: () => preseInCarico.map((r) => ({ ...r })),
  studio_chiedi_collegamento: (a) => {
    const piva = String(a.p_partita_iva).replace(/\D/g, "");
    if (!richiesteCollegamento.some((r) => r.partita_iva === piva && r.stato === "in_attesa"))
      richiesteCollegamento.unshift({ id: `rc${prossimo++}`, partita_iva: piva, messaggio: a.p_messaggio, chiesta_da: "Giulia Esempio", creata_il: new Date().toISOString(), scade_il: giorniFa(-30), stato: "in_attesa", company_id: null, azienda: null });
    return "Richiesta registrata. Se l’impresa usa Edilizia in Cloud, il suo amministratore la trova nelle impostazioni e decide il livello; qui la vedi «in attesa» finché non risponde.";
  },
  studio_annulla_collegamento: (a) => { const r = richiesteCollegamento.find((x) => x.id === a.p_richiesta); if (r) r.stato = "annullata"; return null; },
  studio_messaggi_cliente: (a) => messaggi.filter((m) => m.company_id === a.p_azienda)
    .map((m) => ({ id: m.id, da_studio: m.da_studio, autore: m.da_studio ? nomeDi(m.autore) ?? "Ex collega" : m.nome, mio: m.autore === "demo", testo: m.testo, creato_il: m.creato_il, letto_il: m.letto_il })),
  studio_scrivi_messaggio: (a) => { messaggi.push({ id: `m${prossimo++}`, company_id: a.p_azienda, da_studio: true, autore: "demo", testo: String(a.p_testo).trim(), creato_il: new Date().toISOString(), letto_il: null }); return "ok"; },
  studio_messaggi_letti: (a) => { let n = 0; for (const m of messaggi) if (m.company_id === a.p_azienda && !m.da_studio && !m.letto_il) { m.letto_il = new Date().toISOString(); n++; } return n; },
  studio_messaggi_da_leggere: () => [...new Set(messaggi.filter((m) => !m.da_studio && !m.letto_il).map((m) => m.company_id))].map((company_id) => {
    const suoi = messaggi.filter((m) => m.company_id === company_id && !m.da_studio && !m.letto_il);
    return { company_id, da_leggere: suoi.length, ultimo_il: suoi.at(-1)!.creato_il, ultimo_testo: suoi.at(-1)!.testo };
  }),
  studio_report_cliente: (a) => { const r = report.get(`${a.p_azienda}|${a.p_dal}|${a.p_al}`); return r ? [{ ...r }] : []; },
  studio_report_salva: (a) => {
    const k = `${a.p_azienda}|${a.p_dal}|${a.p_al}`, ora = report.get(k);
    if ((ora?.revisione ?? 0) !== Number(a.p_revisione)) throw { code: "40001", message: "Un collega ha appena salvato questo report: ricarica e riprova." };
    report.set(k, { stato: "bozza", commento: a.p_commento.trim() || null, criticita: a.p_criticita, revisione: Number(ora?.revisione ?? 0) + 1, aggiornato_da: nomeDi("demo"), aggiornato_il: new Date().toISOString(), consegnato_da: null, consegnato_il: null });
    return Number(ora?.revisione ?? 0) + 1;
  },
  studio_report_consegnato: (a) => { const r = report.get(`${a.p_azienda}|${a.p_dal}|${a.p_al}`)!; Object.assign(r, { stato: "consegnato", consegnato_da: nomeDi("demo"), consegnato_il: new Date().toISOString() }); return null; },
  studio_cliente_scaduti_fasce: (a) => a.p_azienda !== "az-0" ? [] : [
    // Gli stessi scaduti di studio_cliente_scaduti, divisi per ritardo.
    { verso: "entrata", fascia: "31_60", quante: 3, residuo: 22400 }, { verso: "uscita", fascia: "1_30", quante: 1, residuo: 4100 },
  ],
  studio_cliente_andamento: (a) => Array.from({ length: 24 }, (_, i) => {
    const k = Number(a.p_azienda.slice(3)) + 1, anno = Number(a.p_anno) - (i < 12 ? 1 : 0), m = i % 12, mese = `${anno}-${String(m + 1).padStart(2, "0")}-01`;
    const v = mese > iso(new Date()) || k === 5 ? 0 : Math.round((14000 + 9000 * Math.sin(i * 1.3 + k) + i * 400) / k * 100) / 100, r = Math.round(v * (0.45 + 0.2 * Math.cos(i)) * 100) / 100;
    return { mese, emesse: v ? 4 + (i % 5) : 0, emesse_imponibile: v, emesse_iva: Math.round(v * 17.3) / 100, ricevute: v ? 7 + (i % 4) : 0, ricevute_imponibile: r, ricevute_iva: Math.round(r * 20.5) / 100, da_contabilizzare: v && i > 20 ? 4 : 0, chiuso: i < 21 && i >= 12 };
  }),
  studio_cliente_scaduti: (a) => a.p_azienda !== "az-0" ? [] : [
    ...[8200, 9100, 5100].map((residuo, i) => ({ id: `e${i}`, verso: "entrata", descrizione: ["Saldo fattura 41, Condominio Prova", "Secondo acconto, ristrutturazione attico", "Fattura 58"][i], scadenza: fra(-60 + i * 12), residuo, quante: 3, totale: 22400 })),
    { id: "u1", verso: "uscita", descrizione: "Fornitore laterizi, fattura 1120", scadenza: fra(-20), residuo: 4100, quante: 1, totale: 4100 },
  ],
  contabilita_puo_leggere: () => true,
  fattura_iva_documenti_protetti: (a) => a.p_company === "az-2" ? (() => { throw { code: "P0001", message: "Documenti potenzialmente sovrapposti" }; })() : [{ id: "v1", origine: "nativa", stato: "consegnata", tipo: "fattura", numero: "41", data_emissione: a.p_dal, cliente_snapshot: { ragione_sociale: "Condominio Prova" }, imponibile_totale: 1000, iva_totale: 100, totale_documento: 1100, riepilogo_iva: [{ aliquota: 10, imponibile: 1000, imposta: 100 }], esigibilita_iva: "I", sdi_stato: "consegnata" }],
  fattura_registro_vendite_snapshot: () => [],
  // Il riparto di una fattura ricevuta (Lotto 1): l'elenco e la proposta, che finisce fra le richieste.
  studio_fatture_da_ripartire: () => FATTURE_RIPARTO,
  studio_proponi_riparto: (a) => {
    const f = FATTURE_RIPARTO.find((x) => x.id === a.p_fattura)!;
    const quote = (a.p_quote as unknown as { order_id: string; importo: number }[]).map((q) => ({ ...q, commessa: COMMESSE.find((c) => c.id === q.order_id)?.order_code }));
    const id = `r${prossimo++}`;
    tabelleStudioFinte.accountant_change_requests.unshift({ id, company_id: "az-0", requested_by: "demo", firm_id: "studio", resource_type: "fattura_riparto", resource_id: f.id, operation: "update",
      payload: { fattura: f.numero, fornitore: f.fornitore, imponibile: f.imponibile, quote, totale: quote.reduce((t, q) => t + q.importo, 0), prima: { quote: f.quote }, motivo: a.p_motivo ?? undefined },
      status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: new Date().toISOString(), decided_by: null, decided_at: null, decision_note: null });
    f.in_attesa = true;
    return id;
  },
};

const COMMESSE = [
  { id: "o1", order_code: "C-014 Via Roma", description: "Ristrutturazione palazzina Via Roma" },
  { id: "o2", order_code: "C-017 Scuola Verdi", description: "Adeguamento sismico scuola Verdi" },
  { id: "o3", order_code: "C-021 Capannone", description: "Copertura capannone zona industriale" },
];
const FATTURE_RIPARTO: R[] = [
  { id: "fr1", numero: "118/2026", data: fra(-12), fornitore: "Calcestruzzi Esempio Srl", imponibile: 10000, quote: [], bloccata: null, in_attesa: false },
  { id: "fr2", numero: "2290", data: fra(-20), fornitore: "Noleggi Prova Spa", imponibile: 2400, quote: [{ order_id: "o3", commessa: "C-021 Capannone", importo: 2400 }], bloccata: null, in_attesa: false },
  { id: "fr3", numero: "77", data: fra(-25), fornitore: "Ferramenta Demo", imponibile: 860, quote: [], bloccata: "Collegata a un ordine d’acquisto", in_attesa: false },
];

export const tabelleStudioFinte: Record<string, R[]> = {
  fatture_ricevute_periodo_iva: [{ id: "a1", numero_fattura: "1120", data_fattura: fra(-40), data_detrazione: fra(-40), data_ricezione_sdi: fra(-39), ricezione_origine: "sdi", tipo_documento: "TD01", cedente_ragione_sociale: "Laterizi Esempio Spa", imponibile_totale: 500, iva_totale: 110, totale_documento: 610, riepilogo_iva: [{ aliquota: 22, imponibile: 500, imposta: 110 }] }],
  fatture_ricevute: [{ id: "a1", data_fattura: fra(-40), numero_fattura: "1120", cedente_ragione_sociale: "Laterizi Esempio Spa", cedente_piva: "00000000000", xml_raw: "<FatturaElettronica/>" }],
  orders: COMMESSE,
  accountant_change_requests: [{ id: "r2", company_id: "az-2", requested_by: "demo", firm_id: "studio", resource_type: "fattura_riparto", resource_id: "fx", operation: "update",
    payload: { fattura: "93/2026", fornitore: "Laterizi Esempio Spa", imponibile: 5000, quote: [{ order_id: "o1", commessa: "C-014 Via Roma", importo: 3000 }, { order_id: "o2", commessa: "C-017 Scuola Verdi", importo: 2000 }], totale: 5000, prima: { quote: [{ order_id: "o1", commessa: "C-014 Via Roma", importo: 5000 }] }, motivo: "Metà dei laterizi è andata alla scuola (DDT 412).", applicata: { il: `${fra(-3)}T09:12:00Z` } },
    status: "approved", expires_at: "2099-01-01T00:00:00Z", created_at: `${fra(-5)}T10:00:00Z`, decided_by: "titolare", decided_at: `${fra(-3)}T09:12:00Z`, decision_note: null },
  { id: "r3", company_id: "az-1", requested_by: "demo", firm_id: "studio", resource_type: "proposta", resource_id: null, operation: "create", payload: { description: "Registrare il giroconto fra i due conti correnti", motivo: "Estratto conto di novembre" }, status: "approved", expires_at: "2099-01-01T00:00:00Z", created_at: `${fra(-8)}T10:00:00Z`, decided_by: "titolare", decided_at: `${fra(-6)}T10:00:00Z`, decision_note: null },
  { id: "r1", company_id: "az-0", requested_by: "demo", firm_id: "studio", resource_type: "proposta", resource_id: null, operation: "create", payload: { descrizione: "Correggere la data" }, status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: `${fra(-2)}T10:00:00Z`, decided_by: null, decided_at: null, decision_note: null }],
};
