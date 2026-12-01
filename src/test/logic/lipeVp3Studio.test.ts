// VP3 (operazioni passive) sui due periodi reali di Edilizia Scavolo, contro il
// valore che lo studio ha trasmesso (docs/piano-liquidazione-iva-completa-20261130.md,
// verifica B). Gira la funzione SQL vera, `liquidazione_iva_periodo`, in PGlite.
//
// Dal foglio dello studio: la colonna «imponibile» del registro acquisti NON comprende
// le operazioni non imponibili/esenti, che stanno in una colonna a parte. Il VP3
// trasmesso è quell'imponibile più il solo esente art. 10 (ES10, natura N4): l'escluso
// art. 15 (EL15, N1) e il fuori campo (FCI, N2.2) restano fuori.
//
// Veri: i totali del registro e i tre importi EL15/ES10/FCI di ciascun mese. La
// ripartizione dell'imponibile fra le aliquote è illustrativa: al VP3 conta la somma.
//
// La funzione si ricostruisce dalle migrazioni che la toccano, in ordine. Mancano le
// patch di 20290117130000 e 20290128100000 (TD16 emessa da qui, note scartate dallo
// SDI): toccano altre dieci funzioni che qui non esistono, e nessuna delle due incide
// sul VP3 di fatture ricevute ordinarie.
import type { PGlite } from "@electric-sql/pglite";
import { describe, expect, it, vi } from "vitest";
import { c, migrazione, setup } from "./ivaPglite";

vi.setConfig({ testTimeout: 120000 });

/** I blocchi DO di una migrazione che riscrivono liquidazione_iva_periodo. */
const patchPeriodo = (nome: string) =>
  [...migrazione(nome).matchAll(/DO (\$[a-z]+\$)[\s\S]*?END \1;/g)]
    .map((m) => m[0])
    .filter((b) => b.includes("'public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'"));

async function motore(conCorrezione: boolean) {
  const db = await setup();
  await db.exec(`
    alter table documenti_fiscali add column origine text default 'nativa', add column fattura_ricevuta_id uuid,
      add column pagato_at timestamptz;
    alter table fatture_ricevute add column detraibilita_percentuale numeric;
    -- Le stesse patch toccano anche i righi VP: qui li si dichiara già corretti, così le
    -- patch li saltano (il loro contenuto non conta per il VP3, che nasce nel periodo).
    create function liquidazione_iva_righi(uuid,integer,integer,jsonb) returns jsonb language sql stable
      as $$select '{}'::jsonb /* iva_indetraibile vendite_importate_da_verificare */$$;`);
  const catena = [
    "20290130100000_iva_detraibilita_per_fattura",
    "20290422213539_lipe_tracciato_e_registri",
    "20290422213604_lipe_esigibilita_importazioni",
    ...(conCorrezione ? ["20290721170000_lipe_vp3_senza_fuori_campo"] : []),
  ];
  for (const nome of catena) {
    const blocchi = patchPeriodo(nome);
    expect(blocchi.length, nome).toBeGreaterThan(0);
    for (const b of blocchi) await db.exec(b);
  }
  return db;
}

type Riga = { aliquota?: string; natura?: string; imponibile: number; imposta: number };

async function ricevuta(db: PGlite, data: string, riepilogo: Riga[]) {
  const imponibile = riepilogo.reduce((s, r) => s + r.imponibile, 0);
  const iva = riepilogo.reduce((s, r) => s + r.imposta, 0);
  await db.query(
    `insert into fatture_ricevute(company_id,numero_fattura,tipo_documento,cedente_ragione_sociale,cedente_piva,data_fattura,
       data_ricezione_sdi,imponibile_totale,iva_totale,totale_documento,riepilogo_iva,stato)
     values($1,$2,'TD01','Fornitore','01234567890',$3,$4,$5,$6,$7,$8,'letta')`,
    [c, `A-${data}-${Math.random()}`, data, `${data}T10:00:00Z`, imponibile, iva, imponibile + iva, JSON.stringify(riepilogo)],
  );
}

async function vp3(db: PGlite, mese: number) {
  await db.exec("set role authenticated");
  const r = await db.query<{ l: { lipe: { vp3: number }; imponibile_acquisti: number } }>(
    "select liquidazione_iva_periodo($1,'mensile',2026,$2,null) as l",
    [c, mese],
  );
  await db.exec("reset role");
  return Number(r.rows[0].l.lipe.vp3);
}

const centesimi = (n: number) => Math.round(n * 100);

/** Imponibile soggetto (colonna «imponibile» del registro) + i tre righi a parte. */
const PERIODI = [
  {
    mese: 3,
    data: "2026-03-12",
    registro: 188283.26,
    soggetto: [
      { aliquota: "22", imponibile: 120000.0, imposta: 26400.0 },
      { aliquota: "10", imponibile: 48283.26, imposta: 4828.33 },
      { aliquota: "4", imponibile: 5000.0, imposta: 200.0 },
      // 4RE e 10RE: edilizia in reverse charge, art. 17 c. 6.
      { natura: "N6.7", imponibile: 12000.0, imposta: 0 },
      { natura: "N6.7", imponibile: 3000.0, imposta: 0 },
    ],
    el15: 49.3, es10: 52.6, fci: 12.99,
    trasmesso: 188335.86,
  },
  {
    mese: 10,
    data: "2026-10-14",
    registro: 221974.51,
    soggetto: [
      { aliquota: "22", imponibile: 150000.0, imposta: 33000.0 },
      { aliquota: "10", imponibile: 35974.51, imposta: 3597.45 },
      { aliquota: "4", imponibile: 2000.0, imposta: 80.0 },
      // 4RE 34.000,00: lo stesso importo del registro Vendite 3 del foglio di ottobre.
      { natura: "N6.7", imponibile: 34000.0, imposta: 0 },
    ],
    el15: 15.26, es10: 141.6, fci: -83.19,
    trasmesso: 222116.11,
  },
];

async function carica(db: PGlite, p: (typeof PERIODI)[number]) {
  await ricevuta(db, p.data, p.soggetto);
  await ricevuta(db, p.data, [{ natura: "N1", imponibile: p.el15, imposta: 0 }]);
  await ricevuta(db, p.data, [{ natura: "N4", imponibile: p.es10, imposta: 0 }]);
  await ricevuta(db, p.data, [{ natura: "N2.2", imponibile: p.fci, imposta: 0 }]);
}

describe("VP3 come lo trasmette lo studio: esente dentro, escluso e fuori campo fuori", () => {
  it.each(PERIODI)("mese $mese/2026: VP3 = $trasmesso", async (p) => {
    // I dati di prova tornano col registro dello studio.
    expect(centesimi(p.soggetto.reduce((s, r) => s + r.imponibile, 0))).toBe(centesimi(p.registro));
    expect(centesimi(p.registro + p.es10)).toBe(centesimi(p.trasmesso));

    const db = await motore(true);
    await carica(db, p);
    expect(centesimi(await vp3(db, p.mese))).toBe(centesimi(p.trasmesso));
  });

  it.each(PERIODI)("mese $mese/2026: senza la correzione il fuori campo entrava nel VP3", async (p) => {
    const db = await motore(false);
    await carica(db, p);
    expect(centesimi(await vp3(db, p.mese))).toBe(centesimi(p.trasmesso + p.fci));
  });
});
