/** Lavoro quotidiano dell'agenzia con dati inventati. Le scritture restano nella memoria della scheda: ricaricando si riparte. */
type Riga = Record<string, unknown>;
type Argomenti = Record<string, string>;
const AZIENDE = ["Edil Nord Esempio Srl", "Serramenti Prova Snc", "Impianti Demo Srl", "Coperture Campione Srl"].map((nome, i) => ({ company_id: `az-${i}`, nome }));
const nome = (id: unknown) => AZIENDE.find((a) => a.company_id === id)?.nome ?? "";
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fra = (giorni: number) => { const d = new Date(); d.setDate(d.getDate() + giorni); return iso(d); };
const fa = (ore: number) => new Date(Date.now() - ore * 3_600_000).toISOString();

const PERSONE = [{ id: "demo", nome: "Giulia Esempio", io: true, aziende: AZIENDE.map((a) => a.company_id) }, { id: "p2", nome: "Marco Prova", io: false, aziende: ["az-0", "az-2"] }];
const persona = (id: unknown) => PERSONE.find((p) => p.id === id)?.nome ?? null;

const STATI = ["senza_risposta", "nuovo", "in_lavorazione", "fermo", "vinto", "in_lavorazione", "perso", "senza_risposta"];
const NOMI = ["Paolo Conti", "Elena Sarti", "Davide Moro", "Chiara Villa", "Luca Ferri", "Marta Riva", "Andrea Costa", "Sofia Leone", "Pietro Gallo", "Irene Bassi"];
const LEAD = Array.from({ length: 86 }, (_, i) => {
  const stato = STATI[i % STATI.length], azienda = `az-${[0, 2, 1, 0, 2, 0, 1, 2, 0][i % 9]}`;
  const ore = stato === "nuovo" ? 2 + i / 3 : stato === "senza_risposta" ? 52 + i * 5 : 180 + i * 6, scritto = i % 16 === 7;
  return {
    contact_id: `l-${i}`, company_id: azienda, azienda: nome(azienda), nome: `${NOMI[i % 10]}`, telefono: i % 11 === 4 ? null : `+39 333 000 ${String(1000 + i)}`, email: i % 3 ? null : `lead${i}@esempio.it`, citta: ["Forlì", "Rimini", null, "Cesena"][i % 4],
    creato: fa(ore), canale: ["meta", "meta", "google", "sito", "altro"][i % 5], campagna: i % 5 < 2 ? "Ristrutturazione chiavi in mano" : null, stato,
    prima_azione: stato === "nuovo" || (stato === "senza_risposta" && !scritto) ? null : fa(ore - 5), ultima_azione: stato === "fermo" ? fa(24 * 9 + i) : stato === "nuovo" || (stato === "senza_risposta" && !scritto) ? null : fa(scritto ? 60 : 20 + i),
    ha_scritto: scritto ? fa(40) : null, fase: i % 7 === 3 ? null : ["Nuovo lead", "Contattato", "Sopralluogo fissato", "Preventivo inviato"][i % 4], assegnato: i % 4 ? "Carlo Venditore" : null,
  };
});
const nelPeriodo = (dal: string, al: string) => LEAD.filter((l) => iso(new Date(l.creato)) >= dal && iso(new Date(l.creato)) <= al);
export const contaSenzaRisposta = (azienda: string, dal: string, al: string) => nelPeriodo(dal, al).filter((l) => l.company_id === azienda && l.stato === "senza_risposta").length;
const conta = (righe: typeof LEAD, chiave: "stato" | "company_id") => righe.reduce<Record<string, number>>((t, l) => ({ ...t, [l[chiave]]: (t[l[chiave]] ?? 0) + 1 }), {});

function lead(a: Argomenti) {
  const q = (a.p_cerca ?? "").toLowerCase();
  const base = nelPeriodo(a.p_dal, a.p_al).filter((l) => (!a.p_canale || l.canale === a.p_canale) && (!q || `${l.nome} ${l.telefono}`.toLowerCase().includes(q)));
  const diAzienda = base.filter((l) => !a.p_azienda || l.company_id === a.p_azienda), diStato = base.filter((l) => !a.p_stato || l.stato === a.p_stato);
  const ordine = ["senza_risposta", "nuovo", "fermo", "in_lavorazione", "vinto", "perso"];
  const righe = diAzienda.filter((l) => !a.p_stato || l.stato === a.p_stato).sort((x, y) => ordine.indexOf(x.stato) - ordine.indexOf(y.stato) || y.creato.localeCompare(x.creato));
  const n = conta(diStato, "company_id"), salta = Number(a.p_salta);
  return { totale: righe.length, per_stato: conta(diAzienda, "stato"), per_azienda: AZIENDE.map((z) => ({ ...z, lead: n[z.company_id] ?? 0 })), senza_permesso: [{ company_id: "az-4", nome: "Bagni Modello" }], righe: righe.slice(salta, salta + Number(a.p_limite)) };
}

const CAMPAGNE: [string, string, string, boolean, number, number, number, number, number | null, number | null][] = [
  ["az-0", "Ristrutturazione chiavi in mano — Romagna — modulo istantaneo", "meta", false, 31, 34, 3, 42000, 1240.5, 1100], ["az-0", "Ricerca «impresa edile»", "google", false, 9, 11, 1, 18500, 450, 430],
  ["az-0", "Video cantieri finiti", "meta", true, 0, 0, 0, 0, 180, 120], ["az-0", "Cappotto termico — Forlì", "meta", false, 14, 12, 1, 18500, 420, 400], ["az-0", "Passaparola", "altro", false, 4, 3, 1, 9800, null, null],
  ["az-1", "Finestre in PVC, sconto in fattura", "meta", false, 22, 20, 2, 21400, 420, 380], ["az-1", "Persiane Torino", "meta", false, 4, 9, 0, 0, 200, 190],
  ["az-2", "Pompe di calore Bari", "meta", false, 11, 24, 1, 7800, 910, 760], ["az-3", "Rifacimento tetti Verona", "meta", false, 0, 14, 0, 0, 380, 350],
];
const campagne = () => CAMPAGNE.map(([company_id, campagna, canale, notorieta, l, lp, vendite, valore, spesa, spesa_prec], i) => ({ company_id, azienda: nome(company_id), chiave: `c${i}`, campagna, canale, notorieta, lead: l, lead_prec: lp, vendite, valore, spesa, spesa_prec, ultima_spesa: spesa ? fra(i === 8 ? -6 : 0) : null }));

// azienda, nome, nuove, convertite, vinte, perse, aperte, ferme, venduto, in trattativa, appuntamenti, effettuati, non presentati, senza esito
const VENDITORI: [string, string | null, ...number[]][] = [
  ["az-0", "Carlo Venditore", 26, 3, 4, 7, 14, 3, 58400, 212000, 12, 9, 1, 2], ["az-0", "Silvia Commerciale", 19, 2, 2, 9, 11, 5, 28000, 148500, 8, 5, 2, 1], ["az-0", null, 7, 0, 0, 0, 6, 6, 0, 41000, 0, 0, 0, 0],
  ["az-1", "Roberta Infissi", 24, 2, 3, 5, 18, 2, 31250, 96400, 9, 1, 0, 7], ["az-2", "Nicola Impianti", 11, 1, 1, 13, 12, 8, 7800, 54000, 4, 2, 2, 0],
];
const venditori = () => VENDITORI.map(([company_id, chi, ...n], i) => ({ company_id, azienda: nome(company_id), venditore_id: chi ? `v${i}` : null, nome: chi, nuove: n[0], convertite: n[1], vinte: n[2], perse: n[3], aperte: n[4], ferme: n[5],
  venduto: n[6], in_trattativa: n[7], giorni_vinte: n[2] * 34, appuntamenti: n[8], effettuati: n[9], non_presentati: n[10], senza_esito: n[11] }));
const commerciale = (solo?: string) => ({
  venditori: venditori().filter((v) => !solo || v.company_id === solo),
  fasi: AZIENDE.slice(0, 3).flatMap((a, i) => (["Nuovo lead", "Contattato", "Sopralluogo fissato", "Preventivo inviato"] as const).map((fase, j) => ({ company_id: a.company_id, pipeline: "Vendita", fase, n: [[12, 8, 5, 6], [5, 4, 3, 6], [6, 3, 1, 2]][i][j], ferme: [[6, 4, 1, 3], [0, 1, 0, 1], [5, 2, 0, 1]][i][j], valore: [0, 42000, 96000, 180000][j] }))).filter((f) => !solo || f.company_id === solo),
  motivi: ([["az-0", "prezzo", 6], ["az-0", "nessuna_risposta", 5], ["az-0", "Fuori zona", 3], ["az-0", null, 2], ["az-1", "concorrente", 3], ["az-1", "prezzo", 2], ["az-2", "nessuna_risposta", 9], ["az-2", null, 4]] as const).map(([company_id, motivo, n]) => ({ company_id, motivo, n })).filter((m) => !solo || m.company_id === solo),
  prima: [{ company_id: "az-0", nuove: 44, vinte: 5, perse: 13, venduto: 61000, appuntamenti: 18 }, { company_id: "az-1", nuove: 30, vinte: 4, perse: 6, venduto: 44000, appuntamenti: 10 }, { company_id: "az-2", nuove: 20, vinte: 4, perse: 8, venduto: 7000, appuntamenti: 7 }],
});
const conto = (id: string, n: string, spesa_30: number | null, quando: number | null, stato = "1") => ({ id: `act_${id}`, nome: n, valuta: "EUR", stato, spesa_30, ultima_spesa: quando === null ? null : fra(quando), aggiornato: fa(5) });
const collegamenti = () => [
  { company_id: "az-0", azienda: nome("az-0"), meta: { stato: "connected", salute: "ok", ultimo_ok: fa(2) }, google: { stato: "connected", account: "Edil Nord Esempio", ultimo_ok: fa(6), errore: false }, account: [conto("100000000000001", "Edil Nord — Lead", 1660.5, 0), conto("100000000000002", "Edil Nord — Marchio", 180, -4)], account_non_scelti: 3, pagine: [{ nome: "Edil Nord Esempio", business: "Edil Nord Business" }], moduli: 4, ultimo_lead_meta: fa(3) },
  { company_id: "az-1", azienda: nome("az-1"), meta: { stato: "connected", salute: "ok", ultimo_ok: fa(2) }, google: null, account: [conto("100000000000003", "Serramenti Prova", 620, -1, "3")], account_non_scelti: 0, pagine: [{ nome: "Serramenti Prova", business: null }], moduli: 2, ultimo_lead_meta: fa(30) },
  { company_id: "az-2", azienda: nome("az-2"), meta: { stato: "token_expired", salute: "critical", ultimo_ok: fa(90) }, google: { stato: "needs_customer_selection", account: null, ultimo_ok: null, errore: false }, account: [conto("100000000000004", "Impianti Demo", 910, -3)], account_non_scelti: 1, pagine: [{ nome: "Impianti Demo", business: null }], moduli: 1, ultimo_lead_meta: fa(80) },
  { company_id: "az-3", azienda: nome("az-3"), meta: null, google: null, account: [], account_non_scelti: 0, pagine: [], moduli: 0, ultimo_lead_meta: null },
];

const schede: Riga[] = AZIENDE.map((a, i) => ({ company_id: a.company_id, azienda: a.nome, obiettivo_mese: i === 3 ? null : fra(-40).slice(0, 8) + "01", lead: [90, 40, 60, null][i], costo_lead: [30, 18, 25, null][i], budget: [2000, 900, 1800, null][i], vendite: [8, null, 4, null][i],
  referente_id: ["demo", "demo", "p2", null][i], referente: ["Giulia Esempio", "Giulia Esempio", "Marco Prova", null][i], note: i === 0 ? "Vuole i lead solo entro 40 km. Chiamata fissa il primo lunedì del mese." : null }));
const attivita: Riga[] = ([["az-2", "Rifare il collegamento Meta", -3, "mai", "p2"], ["az-0", "Report mensile", 0, "mese", "demo"], ["az-0", "Nuove foto per la campagna ristrutturazioni", 3, "mai", "p2"], ["az-1", "Proporre la campagna persiane di primavera", 25, "mai", "demo"], ["az-3", "Sentire il titolare: lead fermi da settimane", null, "mai", null]] as const)
  .map(([company_id, titolo, giorni, ripete, chi], i): Riga => ({ id: `t-${i}`, company_id, azienda: nome(company_id), titolo, note: i === 2 ? "Le manda il geometra entro venerdì." : null, scadenza: giorni === null ? null : fra(giorni), ripete, assegnata_a: chi, persona: persona(chi), creata_il: fa(100), fatta_il: null }));
const report: Riga[] = [];
let marchio: Riga = { nome: "Agenzia Esempio", contatti: null, logo: null, salvato: false };

export function risposteAgenzia(clienti: (dal: string, al: string) => Riga[]): Record<string, (a: Argomenti) => unknown> {
  const dati = (a: Argomenti) => {
    const giorni = Math.round((Date.parse(a.p_al) - Date.parse(a.p_dal)) / 86_400_000) + 1, d = new Date(`${a.p_dal}T12:00:00`), f = new Date(`${a.p_dal}T12:00:00`);
    d.setDate(d.getDate() - giorni); f.setDate(f.getDate() - 1);
    const cliente = clienti(a.p_dal, a.p_al).find((c) => c.company_id === a.p_azienda)!, n = Number(cliente.lead), np = Number(cliente.lead_prec);
    const prima = { ...clienti(iso(d), iso(f)).find((c) => c.company_id === a.p_azienda)!, lead: np, vendite: cliente.vendite_prec, valore_vendite: cliente.valore_vendite_prec, appuntamenti: Math.round(np * 0.25), spesa_meta: Number(cliente.spesa_meta) * 0.9 };
    const imbuto = (x: number, v: number) => ({ lead: x, contattati: Math.round(x * 0.82), appuntamenti: Math.round(x * 0.3), preventivi: Math.round(x * 0.22), vendite: v, persi: Math.round(x * 0.2) });
    const s = schede.find((x) => x.company_id === a.p_azienda);
    return { cliente, prima, imbuto: imbuto(n, Number(cliente.vendite) - (n > 5 ? 1 : 0)), imbuto_prima: imbuto(np, Number(cliente.vendite_prec)), campagne: campagne().filter((c) => c.company_id === a.p_azienda), commerciale: commerciale(a.p_azienda), obiettivi: a.p_dal.slice(0, 7) === a.p_al.slice(0, 7) && s?.obiettivo_mese ? s : null };
  };
  return {
    // Percorso: i numeri del collaudo §11 del master prompt (Meta · Offerta A, Google · Ricerca B), più una campagna senza spesa.
    agenzia_percorso: (a) => ({ modo: a.p_modo, finestra: a.p_finestra, osservato_il: new Date().toISOString(), lead: 206, maturi: a.p_modo === "coorte" ? 180 : null, ordini_scollegati: 3, righe: [
      { chiave: "m-a", campagna: "Meta · Offerta A", canale: "meta", spesa: 3000, lead: 150, contattati: 90, fissati: 45, svolti: 30, senza_esito: 4, preventivi: 20, ordini: 3, clienti: 3, valore_ordini: 24000, vinte: 3, valore_vinte: 24000, persi: 41, non_qualificati: 6, assenze: 5 },
      { chiave: "g-b", campagna: "Google · Ricerca B", canale: "google", spesa: 2000, lead: 50, contattati: 40, fissati: 25, svolti: 20, senza_esito: 1, preventivi: 15, ordini: 5, clienti: 5, valore_ordini: 45000, vinte: 5, valore_vinte: 45000, persi: 9, non_qualificati: 1, assenze: 2 },
      { chiave: null, campagna: "Senza campagna", canale: "sito", spesa: null, lead: 6, contattati: 5, fissati: 2, svolti: 1, senza_esito: 0, preventivi: 1, ordini: 0, clienti: 0, valore_ordini: 0, vinte: 0, valore_vinte: 0, persi: 1, non_qualificati: 0, assenze: 0 },
    ] }),
    agenzia_lead: lead, agenzia_campagne_clienti: campagne, agenzia_commerciale: () => commerciale(), agenzia_collegamenti: collegamenti, agenzia_schede: () => schede.map((s) => ({ ...s })), agenzia_persone: () => PERSONE, agenzia_report_dati: dati, agenzia_marchio: () => [marchio],
    agenzia_io: () => ({ agenzia: { id: "ag-1", nome: "Studio Esempio Marketing" }, ruolo: "titolare",
      membri: [{ id: "demo", nome: "Giulia Esempio", email: "giulia@esempio.it", ruolo: "titolare", io: true }, { id: "p2", nome: "Marco Prova", email: "marco@esempio.it", ruolo: "membro", io: false }],
      clienti: AZIENDE.map((x, i) => ({ company_id: x.company_id, nome: x.nome, delegato: i !== 1, posso_delegare: i === 1 })) }),
    agenzia_scheda_salva: (a) => { Object.assign(schede.find((s) => s.company_id === a.p_azienda)!, { obiettivo_mese: a.p_mese, lead: a.p_lead, costo_lead: a.p_costo_lead, budget: a.p_budget, vendite: a.p_vendite, referente_id: a.p_referente, referente: persona(a.p_referente), note: a.p_note || null }); },
    agenzia_attivita_elenco: (a) => attivita.filter((t) => (t.fatta_il !== null) === !!a.p_fatte).map((t) => ({ ...t })),
    agenzia_attivita_salva: (a) => {
      const riga = { company_id: a.p_azienda, azienda: nome(a.p_azienda), titolo: a.p_titolo, note: a.p_note || null, scadenza: a.p_scadenza, ripete: a.p_ripete, assegnata_a: a.p_assegnata, persona: persona(a.p_assegnata) };
      const t = attivita.find((x) => x.id === a.p_id);
      if (t) Object.assign(t, riga); else attivita.push({ id: `t-${Date.now()}`, ...riga, creata_il: fa(0), fatta_il: null });
    },
    agenzia_attivita_segna: (a) => {
      const t = attivita.find((x) => x.id === a.p_id)!;
      t.fatta_il = a.p_fatta ? fa(0) : null;
      if (!a.p_fatta) { const i = attivita.findIndex((x) => x.nata_da === t.id); if (i >= 0) attivita.splice(i, 1); return null; }
      if (t.ripete === "mai") return null;
      const d = new Date(`${t.scadenza}T12:00:00`);
      if (t.ripete === "mese") d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + 7);
      attivita.push({ ...t, id: `t-${Date.now()}`, nata_da: t.id, scadenza: iso(d), fatta_il: null });
      return iso(d);
    },
    agenzia_attivita_elimina: (a) => { attivita.splice(attivita.findIndex((x) => x.id === a.p_id), 1); },
    agenzia_report_salva: (a) => {
      const d = dati(a), c = d.cliente, id = `r-${a.p_azienda}-${a.p_dal}-${a.p_al}`, i = report.findIndex((r) => r.id === id);
      if (i >= 0) report.splice(i, 1);
      report.unshift({ id, company_id: a.p_azienda, azienda: nome(a.p_azienda), dal: a.p_dal, al: a.p_al, commento: a.p_commento.trim(), salvato_il: fa(0), salvato_da: "Giulia Esempio", lead: c.lead, vendite: c.vendite, valore: c.valore_vendite, dati: d });
      return id;
    },
    agenzia_report_elenco: (a) => report.filter((r) => !a.p_azienda || r.company_id === a.p_azienda).map((r) => ({ ...r })),
    agenzia_report_apri: (a) => { const r = report.find((x) => x.id === a.p_id); return r ? { ...r } : null; },
    agenzia_report_commenta: (a) => { report.find((x) => x.id === a.p_id)!.commento = a.p_commento.trim(); },
    agenzia_report_elimina: (a) => { report.splice(report.findIndex((x) => x.id === a.p_id), 1); },
    agenzia_marchio_salva: (a) => { marchio = { nome: a.p_nome, contatti: a.p_contatti || null, logo: a.p_logo, salvato: true }; },
  };
}
