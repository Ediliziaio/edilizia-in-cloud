import { sessioni } from "./listini-runtime.mjs";
import { randomUUID as id } from "node:crypto";
import assert from "node:assert/strict";
const { request, c, cliente, user } = await sessioni(process.argv[2]);
const passati = new Set();
function ok(n, descrizione) {
  assert(!passati.has(n));
  passati.add(n);
  console.log("OK", n, descrizione);
}
async function call(
  path,
  method = "GET",
  body,
  actor = 0,
  expected = [200, 201, 204],
) {
  const fields = {
    orders: "id,appalto_contratto_id",
    appalto_rendiconto_righe: "id,quantita",
    campo_rapportini: "id,ore_lavorate",
  }[path.split("?")[0]];
  if (fields) path += (path.includes("?") ? "&" : "?") + "select=" + fields;
  const r = await request("/" + path, method, body, actor, {
    Prefer: "return=representation",
  });
  if (!expected.includes(r.status)) {
    const msg = JSON.parse(r.body).message;
    throw Error(
      method +
        " " +
        path.split("?")[0] +
        " " +
        r.status +
        " " +
        msg?.slice(0, 200),
    );
  }
  return r.body.length ? JSON.parse(r.body) : null;
}
const insert = async (tab, row) =>
  (await call(tab, "POST", { company_id: c, ...row }))[0];
const update = async (tab, key, row) =>
  (await call(tab + "?id=eq." + key, "PATCH", row))[0];
const get = async (tab, key) => (await call(tab + "?id=eq." + key))[0];
const rpc = (name, body, expected) =>
  call("rpc/" + name, "POST", body, 0, expected);
const giorno = "2026-01-10",
  fine = "2026-01-31",
  oggi = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
const famiglia = await insert("article_families", {
  nome: "Piastrella QA",
  codice: "QA-TILE",
  vertical: "edilizia",
  unit_of_measure: "pz",
  prezzo_base_vendita: 20,
});
const articolo = await insert("article_templates", {
  family_id: famiglia.id,
  name: famiglia.nome,
  prezzo_vendita: 20,
  unit_of_measure: "pz",
});
assert.equal(
  (await get("article_templates", articolo.id)).family_id,
  famiglia.id,
);
ok(1, "Articolo e famiglia");
const acquisti = [];
for (const prezzo of [12, 10, 11]) {
  const supplier = await insert("suppliers", { name: "QA " + prezzo });
  const voci = Array.from({ length: 251 }, (_, i) => ({
    id: id(),
    codice: "QA-" + i,
    descrizione: i ? "Prodotto " + i : famiglia.nome,
    unita: "pz",
    prezzo,
    sconto_pct: 0,
    sort_order: i,
  }));
  const params = {
    p_azienda: c,
    p_fornitore: supplier.id,
    p_listino: null,
    p_revisione: null,
    p_voci: voci,
  };
  const listino = await rpc("salva_voci_listino_fornitore", params);
  assert.equal(listino.totale, 251);
  if (prezzo === 12) {
    ok(23, "Importazione massiva da API");
    const testata = await get("listini_fornitore", listino.id);
    const filtroData = (d) => (d ? "eq." + d : "is.null");
    const filtro =
      "listini_fornitore?select=id&id=eq." +
      listino.id +
      "&company_id=eq." +
      c +
      "&attivo=eq.true&valido_dal=" +
      filtroData(testata.valido_dal) +
      "&valido_al=" +
      filtroData(testata.valido_al);
    const versioni = await Promise.all(
      ["2099-01-01", "2099-01-02"].map((valido_al) =>
        call(filtro, "PATCH", { valido_al }),
      ),
    );
    assert.deepEqual(versioni.map((v) => v.length).sort(), [0, 1]);
    assert.equal(
      (await get("listini_fornitore", listino.id)).valido_al,
      versioni[0].length ? "2099-01-01" : "2099-01-02",
    );
    console.log("OK Conflitto su validità del fornitore");
    const errore = await rpc(
      "salva_voci_listino_fornitore",
      {
        ...params,
        p_listino: listino.id,
        p_revisione: listino.revisione,
        p_voci: [...voci, voci[0]],
      },
      [400],
    );
    assert.equal(errore.code, "22023");
    assert.equal(
      (
        await call(
          "listino_fornitore_voci?select=id&listino_id=eq." + listino.id,
        )
      ).length,
      251,
    );
    ok(24, "ID duplicato rifiutato, nessuna riga persa");
  }
  const ordine = await insert("orders", {
    description: "Commessa " + prezzo,
    total_amount: 20,
  });
  const oda = await insert("purchase_orders", {
    supplier_id: supplier.id,
    oda_number: "QA-" + prezzo,
    order_id: ordine.id,
  });
  const voce = await get("listino_fornitore_voci", voci[0].id);
  const item = await insert("purchase_order_items", {
    purchase_order_id: oda.id,
    description: voce.descrizione,
    article_template_id: articolo.id,
    quantity: 1,
    unit_price: voce.prezzo,
  });
  assert.equal(item.article_template_id, articolo.id);
  acquisti.push([oda.supplier_id, oda.order_id, item.unit_price]);
}
assert.deepEqual(
  acquisti.map((x) => x[2]),
  [12, 10, 11],
);
assert.equal(new Set(acquisti.map((x) => x[0])).size, 3);
assert.equal((await get("article_templates", articolo.id)).prezzo_vendita, 20);
ok(2, "Tre fornitori, tre costi, un solo articolo sugli ordini");
assert.equal(new Set(acquisti.map((x) => x[1])).size, 3);
ok(25, "Tre commesse distinte");
const d = (await insert("subappaltatori", { ragione_sociale: "QA Beta" })).id;
const tariffa = (nome, codice, unita, prezzo_vendita) =>
  insert("tariffe_aziendali", {
    tipo: "manodopera",
    nome,
    codice,
    unita,
    unita_fatturazione: unita,
    prezzo_vendita,
    costo_interno: 22,
    attivo: true,
    attiva: true,
  });
const ora = await tariffa("Operaio QA", "QA-ORE", "h", 38);
assert.equal(ora.costo_interno, 22);
assert.equal(ora.prezzo_vendita, 38);
ok(3, "Manodopera 22/38");
const t = await tariffa("Posa QA", "QA-PAV", "mq", 50);
const analisi = await insert("analisi_prezzo", {
  tariffa_id: t.id,
  created_by: user,
});
const componenti = await call(
  "analisi_prezzo_componenti",
  "POST",
  [
    ["materiale", 1, 18],
    ["manodopera", 0.5, 24],
    ["nolo", 1, 3],
    ["altro", 1, 2],
  ].map(([tipo, quantita, prezzo_unitario]) => ({
    tipo,
    quantita,
    prezzo_unitario,
    company_id: c,
    analisi_id: analisi.id,
    descrizione: tipo,
    unita: "mq",
  })),
);
assert.equal(
  componenti.reduce((n, x) => n + x.quantita * x.prezzo_unitario, 0),
  35,
);
ok(6, "Lavorazione composta");
const salva = (dal, costo, atteso, expected) =>
  rpc(
    "listino_ditta_salva",
    {
      p_subappaltatore: d,
      p_valido_dal: dal,
      p_righe: [{ tariffa_id: t.id, costo, atteso }],
    },
    expected,
  );
const costi = () =>
  call(
    "tariffa_costi_varianti?tariffa_id=eq." +
      t.id +
      "&subappaltatore_id=eq." +
      d +
      "&order=valid_from.asc",
  );
await salva("2026-01-01", 25, null);
const [voceDitta] = await costi();
assert.equal(voceDitta.costo, 25);
ok(7, "Listino ditta");
const k = await insert("appalto_contratti", {
  committente_id: cliente,
  nome: "Alfa",
  valido_dal: "2026-01-01",
  attivo: true,
});
const at = await insert("appalto_tariffe", {
  contratto_id: k.id,
  tipo: "lavorazione",
  descrizione: t.nome,
  unita_misura: "mq",
  prezzo_unitario: 42,
  tariffa_id: t.id,
  attivo: true,
  ordine: 1,
});
assert.equal(at.tariffa_id, t.id);
ok(8, "Listino committente");
const o = (
  await insert("orders", {
    customer_id: cliente,
    description: "QA Pavimento",
    total_amount: 42000,
    vat_rate: 0,
    appalto_contratto_id: k.id,
    order_type: "appaltatore_lavoro",
    valorizzazione: "a_misura",
  })
).id;
const prezzo = (tariffa, p_data) =>
  rpc("prezzo_voce_commessa", { p_order_id: o, p_tariffa_id: tariffa, p_data });
const vendita = await prezzo(t.id, giorno);
assert.equal(vendita.prezzo, 42);
assert.equal(vendita.fonte, "committente");
assert.equal(voceDitta.tariffa_id, t.id);
ok(10, "Prezzi separati 42/25");
const sicurezza =
  (await call("subappaltatori_sicurezza?campo_subappaltatore_id=eq." + d))[0] ??
  (await insert("subappaltatori_sicurezza", {
    campo_subappaltatore_id: d,
    ragione_sociale: "QA Beta",
  }));
const sub = await insert("contratti_subappalto", {
  subappaltatore_id: sicurezza.id,
  order_id: o,
  numero_contratto: "QA-01",
  descrizione_lavori: t.nome,
  importo_contrattuale: 1000 * voceDitta.costo,
  ritenuta_garanzia_pct: 0,
});
assert.equal(sub.order_id, o);
assert.equal((await get("orders", o)).appalto_contratto_id, k.id);
ok(9, "Contratti sulla stessa commessa");
const q = id(),
  voce = id(),
  misura = id(),
  sal = id();
const contratto = { p_company: c, p_contratto: sub.id };
await rpc("subappalto_quadro_registra", {
  ...contratto,
  p_id: q,
  p_voci: [
    {
      id: voce,
      descrizione: t.nome,
      base: "misura",
      unita: "mq",
      quantita: 1000,
      prezzo: voceDitta.costo,
    },
  ],
  p_maturazione: "sal_periodici",
  p_giorni: 30,
  p_motivo: "Prima impostazione QA",
  p_importo_atteso: 25000,
});
const misuraArgs = {
  p_company: c,
  p_quadro: q,
  p_voce: voce,
  p_id: misura,
  p_data: giorno,
  p_quantita: 430,
  p_riferimento: "Rilievo QA",
};
await rpc("subappalto_misura_registra", misuraArgs);
assert.equal((await get("subappalto_misure", misura)).quantita_dichiarata, 430);
ok(11, "Rilievo 430");
await rpc("subappalto_misura_verifica", {
  p_company: c,
  p_id: misura,
  p_revisione: 1,
  p_quantita: 420,
  p_nota: "Parziale QA",
});
assert.equal(
  (await get("subappalto_misure", misura)).importo_riconosciuto,
  10500,
);
ok(12, "Approvati 420");
const passivo = {
  ...contratto,
  p_id: sal,
  p_misure: [misura],
  p_data: fine,
  p_ritenuta: 0,
  p_note: "SAL QA",
};
await rpc("subappalto_sal_da_misure", passivo);
await rpc("subappalto_sal_da_misure", passivo);
assert.equal((await get("sal_subappaltatori", sal)).importo_lordo, 10500);
ok(14, "SAL passivo");
const riga = await insert("appalto_rendiconto_righe", {
  order_id: o,
  data: giorno,
  tariffa_id: at.id,
  descrizione: t.nome,
  unita_misura: "mq",
  prezzo_unitario: vendita.prezzo,
  quantita: 400,
  origine: "manuale",
  stato: "bozza",
  created_by: user,
  prezzo_fonte: vendita.fonte,
});
await update("appalto_rendiconto_righe", riga.id, {
  stato: "confermata",
  confermata_da: user,
  confermata_at: new Date().toISOString(),
});
const salArgs = {
  p_committente_id: cliente,
  p_dal: "2026-01-01",
  p_al: fine,
  p_order_id: o,
  p_note: "SAL QA",
};
await rpc("appalto_sal_crea", salArgs);
const [attivo] = await call("appalto_sal?order_id=eq." + o);
assert.equal(attivo.totale, 16800);
ok(13, "SAL attivo");
const riconosciuta = await get("subappalto_misure", misura);
assert.equal(riconosciuta.quantita_riconosciuta - riga.quantita, 20);
assert.equal(
  riconosciuta.importo_riconosciuto - riga.quantita * voceDitta.costo,
  500,
);
ok(26, "Differenza 20 mq e 500 euro");
const annullata = id();
await rpc("subappalto_misura_registra", {
  ...misuraArgs,
  p_id: annullata,
  p_quantita: 2,
  p_riferimento: "Da stornare",
});
await rpc("subappalto_misura_annulla", {
  p_company: c,
  p_id: annullata,
  p_revisione: 1,
  p_motivo: "Rilievo duplicato",
});
assert.equal((await get("subappalto_misure", annullata)).stato, "annullata");
ok(34, "Annullamento del rilievo e rettifica con nota di credito nel caso 22");
const atteso = { id: voceDitta.id, costo: 25 };
const esiti = await Promise.all(
  [28, 29].map((costo) => salva("2026-03-01", costo, atteso, [200, 409])),
);
assert.equal(esiti.filter((x) => x.code === "PT409").length, 1);
assert.equal(esiti.filter((x) => x.nuovi === 1).length, 1);
ok(33, "Due scritture, una versione obsoleta respinta");
const versioni = await costi();
assert.equal(versioni.length, 2);
assert.equal(versioni[0].valid_to, "2026-02-28");
assert([28, 29].includes(versioni[1].costo));
ok(19, "Nuovo prezzo dal primo marzo");
assert.equal((await get("subappalto_misure", misura)).prezzo_unitario, 25);
assert.equal((await get("sal_subappaltatori", sal)).importo_lordo, 10500);
ok(20, "Prezzo consolidato");
await rpc("subappalto_variante_registra", {
  ...contratto,
  p_importo: 26000,
  p_oneri: 0,
  p_motivo: "Ampliamento autorizzato QA",
});
assert.equal(
  (await get("contratti_subappalto", sub.id)).importo_contrattuale,
  26000,
);
ok(21, "Variante contrattuale");
await update("sal_subappaltatori", sal, { stato: "verificato" });
const fattura = await insert("fatture_ricevute", {
  cedente_ragione_sociale: "QA Beta",
  numero_fattura: "QA-BETA-01",
  data_fattura: fine,
  imponibile_totale: 10500,
  totale_documento: 10500,
  tipo_documento: "TD01",
  stato: "letta",
});
await rpc("subappalto_collega_fattura", {
  p_fattura: fattura.id,
  p_contratto: sub.id,
  p_sal: sal,
  p_esito: "manuale",
  p_regola: "subappalto_controllo_fattura",
  p_prove: [],
  p_acconto: false,
});
assert.equal(
  (await get("fatture_ricevute", fattura.id)).sal_subappaltatore_id,
  sal,
);
ok(15, "Fattura fornitore collegata");
const pagamento = {
  p_sal: sal,
  p_richiesta: id(),
  p_importo: 1500,
  p_data: "2026-02-01",
  p_metodo: "bonifico",
};
await rpc("registra_pagamento_sal_sub", pagamento);
await rpc("registra_pagamento_sal_sub", pagamento);
assert.equal((await get("sal_subappaltatori", sal)).pagato_registrato, 1500);
ok(17, "Pagamento parziale idempotente");
await update("appalto_sal", attivo.id, { stato: "inviato" });
await update("appalto_sal", attivo.id, {
  stato: "approvato",
  accettato_da_nome: "QA Alfa",
  accettato_come: "carta",
  accettato_il: oggi,
});
const bozza = (tipo, n, data_emissione) =>
  insert("documenti_fiscali", {
    ordine_id: o,
    tipo,
    numero: "Bozza " + tipo,
    numero_progressivo: 0,
    anno: 2026,
    data_emissione,
    stato: "bozza",
    imponibile_totale: n,
    totale_documento: n,
    totale_da_pagare: n,
    importo_pagato: 0,
    cliente_snapshot: {
      ragione_sociale: "QA Alfa",
      partita_iva: "00000000000",
    },
    righe: [
      {
        descrizione: tipo === "fattura" ? "Pavimentazione QA" : "Rettifica QA",
        quantita: tipo === "fattura" ? riga.quantita : 1,
        prezzo_unitario: tipo === "fattura" ? vendita.prezzo : n,
        imponibile: n,
        aliquota_iva: 0,
      },
    ],
  });
const doc = await bozza("fattura", attivo.totale, fine);
await rpc("appalto_sal_collega_fattura", {
  p_sal_id: attivo.id,
  p_documento_id: doc.id,
});
await rpc("documento_emetti", { p_documento_id: doc.id });
assert.equal((await get("appalto_sal", attivo.id)).stato, "fatturato");
const emessa = await get("documenti_fiscali", doc.id);
assert.equal(
  emessa.righe[0].quantita * emessa.righe[0].prezzo_unitario,
  attivo.totale,
);
assert.equal(emessa.imponibile_totale, attivo.totale);
ok(16, "Fattura emessa senza invio esterno");
const incasso = {
  p_company: c,
  p_doc: doc.id,
  p_key: id(),
  p_amount: 3000,
  p_metodo: "bonifico",
  p_data: "2026-02-01",
  p_ref: null,
  p_note: null,
};
await rpc("registra_incasso_singolo_idempotente", incasso);
await rpc("registra_incasso_singolo_idempotente", incasso);
assert.equal((await get("documenti_fiscali", doc.id)).importo_pagato, 3000);
ok(18, "Incasso parziale idempotente");
const nc = await bozza("nota_credito", 100, "2026-02-02");
await update("documenti_fiscali", nc.id, { documento_correlato_id: doc.id });
await rpc("documento_emetti", { p_documento_id: nc.id });
assert.equal((await get("documenti_fiscali", nc.id)).stato, "emessa");
ok(22, "Nota di credito emessa");
const quadro = await rpc("commessa_quadro_pagamenti", { p_order_id: o });
const ce = await rpc("cg_get_conto_economico_riclassificato", {
  p_company_id: c,
  p_anno: 2026,
});
const ricavi = ce.voci.find((v) => v.codice === "01").valore;
const costo = ce.meta.costi_non_classificati;
assert.equal(ricavi - costo, 6200);
assert.equal(Math.round(((ricavi - costo) * 10000) / ricavi), 3713);
ok(27, "Margine diretto sui documenti netti, prima del rapportino");
assert.equal(quadro.uscite.length, 1);
const [uscita] = quadro.uscite;
assert.deepEqual(
  [uscita.importo, uscita.pagato, uscita.residuo],
  [10500, 1500, 9000],
);
assert.equal(costo, uscita.importo);
ok(28, "SAL e fattura, una sola uscita");
const retry = await rpc("appalto_sal_crea", salArgs, [400]);
assert.equal(retry.code, "22023");
assert.equal((await call("appalto_sal?order_id=eq." + o)).length, 1);
const { fatturato, incassato, residuo } = quadro.crediti_misura;
assert.deepEqual([fatturato, incassato, residuo], [16700, 3000, 13700]);
ok(29, "Nessun secondo SAL o doppio incasso");
const classificati = await call(
  "v_cg_ricavi_classificati?select=importo_imponibile&order_id=eq." + o,
);
assert.equal(
  classificati.reduce((n, x) => n + x.importo_imponibile, 0),
  fatturato,
);
assert.equal(ricavi, fatturato);
ok(35, "Conto economico, controllo di gestione e quadro della commessa");
for (const path of [
  "appalto_sal?order_id=eq." + o,
  "tariffa_costi_varianti?tariffa_id=eq." + t.id,
  "article_templates?id=eq." + articolo.id,
]) {
  assert.deepEqual(await call(path, "GET", undefined, 1), []);
}
ok(30, "Seconda azienda esclusa da SAL, costi e articolo");
const scaduta = await tariffa("Scaduta QA", "QA-EXP", "h", null);
await insert("appalto_tariffe", {
  contratto_id: k.id,
  tipo: "manodopera",
  descrizione: "Scaduta QA",
  unita_misura: "ora",
  prezzo_unitario: 38,
  tariffa_id: scaduta.id,
  attivo: true,
  ordine: 2,
  valido_dal: "2026-01-01",
  valido_al: fine,
});
assert.equal((await prezzo(scaduta.id, fine)).prezzo, 38);
const assente = await prezzo(scaduta.id, "2026-02-01");
assert.equal(assente.fonte, "mancante");
assert.equal(assente.prezzo, null);
ok(31, "Data di scadenza inclusa e prezzo mancante");
const operaio = await insert("employees", {
  first_name: "QA",
  last_name: "Operaia",
  costo_orario: ora.costo_interno,
  user_id: user,
});
await call("order_employees", "POST", {
  order_id: o,
  employee_id: operaio.id,
  hourly_rate: ora.costo_interno,
  hours_worked: 0,
});
const report = await insert("campo_rapportini", {
  order_id: o,
  user_id: user,
  role_type: "employee",
  data_lavoro: oggi,
  stato: "inviato",
  ore_lavorate: 8,
  presenze: [{ employee_id: operaio.id, nome: "QA Operaia", ore: 8 }],
});
assert.equal(report.ore_lavorate, 8);
ok(4, "Otto ore registrate");
const quadroOre = await rpc("rapportino_quadro_economico", {
  p_rapportino_id: report.id,
});
assert.equal(quadroOre.persone[0].costo, 176);
ok(5, "Costo effettivo del rapportino");
const { verificaMobile } = await import("./listini-mobile.mjs");
await verificaMobile({
  request,
  companyId: c,
  anagraficaId: d,
  async leggiPrezzo(nome) {
    const [v] = await call(
      "tariffe_aziendali?company_id=eq." + c + "&nome=eq." + nome,
    );
    const [prezzo] = await call(
      "tariffa_costi_varianti?tariffa_id=eq." +
        v.id +
        "&subappaltatore_id=eq." +
        d +
        "&valid_to=is.null",
    );
    return [v.unita_fatturazione, prezzo.costo];
  },
});
ok(32, "Mobile con lettura, creazione, modifica e CSV via PostgREST");
assert.deepEqual(
  [...passati].sort((a, b) => a - b),
  Array.from({ length: 35 }, (_, i) => i + 1),
);
console.log("35 scenari verificati");
