/**
 * «Risulta pagata, ma non c'è nessun movimento» (30/11/2026, un'impresa cliente).
 *
 * In un'azienda 507 fatture avevano una data in `fatture_ricevute.pagata_il` e dietro
 * niente: nessuna scrittura di prima nota, nessuna quota di banca, nessuna rata pagata,
 * nessuna traccia di saldo rapido, costo `is_paid = false`. I saldi prendono quella data
 * come prova («Pagato = Dovuto, Residuo 0,00»), il pannello dei pagamenti non aveva nessun
 * movimento da togliere, la pastiglia verde rispondeva «Saldo rapido non identificabile» e
 * l'avviso «Riapri» guardava solo le rate: tre strade, tre muri.
 *
 * Qui si tiene fermo l'impianto della migrazione 20290717100000. I numeri veri sono stati
 * provati in produzione, in transazioni annullate: la fattura 2134 di un fornitore torna da
 * pagare (data via, rata `da_pagare`), una fattura con una scrittura in prima nota continua
 * a rispondere PT409, l'elenco restituisce 506 righe per 655.566 € e «Riapri» le pulisce.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20290717100000_pagata_senza_niente_dietro.sql", "utf8");
const fra = (da: string, a: string) => sql.slice(sql.indexOf(da), sql.indexOf(a));

describe("«dietro c'è qualcosa?»", () => {
  const f = fra("function private.ricevuta_pagamento_tracciato", "revoke all on function private.ricevuta_pagamento_tracciato");

  it("guarda tutte le prove di un pagamento vero, non solo la prima nota", () => {
    expect(f).toContain("private.saldi_rapidi_fatture_ricevute");
    expect(f).toContain("public.prima_nota_entries");
    expect(f).toContain("r.stato = 'pagata'");
    expect(f).toContain("public.scadenze");
    expect(f).toContain("private.anticipi_compensazioni_al");
    expect(f).toContain("private.fornitore_quote_banca");
  });

  it("resta chiusa: la legge solo chi è definer", () => {
    expect(sql).toMatch(/revoke all on function private\.ricevuta_pagamento_tracciato\(public\.fatture_ricevute\) from public, anon, authenticated;/);
  });
});

describe("la pastiglia verde torna a funzionare", () => {
  const f = fra("create or replace function public.annulla_saldo_fattura_ricevuta", "create or replace function public.pagamenti_segnati_da_sistemare");

  it("toglie la data solo quando dietro non c'è niente", () => {
    expect(f).toContain("and not private.ricevuta_pagamento_tracciato(f) then");
    expect(f).toContain("set pagata_il = null, pagamento_segnato_at = null, pagamento_segnato_da = null");
  });

  it("riapre il costo lasciando fare al trigger, e chiede il permesso dei pagamenti", () => {
    expect(f).toContain("perform public.spesa_pagamento_autorizza(f.company_id);");
    expect(f).toContain("set is_paid = false, paid_date = null");
    // Rate e fattura le riallinea costo_allinea_rate_fornitori: niente scritture a mano.
    expect(f).not.toContain("update public.rate_fornitori r set stato = 'da_pagare'");
  });

  it("su un pagamento vero risponde come prima", () => {
    expect(f).toContain("raise exception 'Saldo rapido non identificabile. Correggi il pagamento dai movimenti di origine.'");
  });
});

describe("l'avviso le vede", () => {
  const f = fra("create or replace function public.pagamenti_segnati_da_sistemare", "revoke all on function public.pagamenti_segnati_da_sistemare");

  it("aggiunge le fatture segnate pagate senza niente dietro, come riga senza rata", () => {
    expect(f).toContain("union all");
    expect(f).toContain("and not private.ricevuta_pagamento_tracciato(f)");
    expect(f).toContain("null::uuid, null::integer");
  });

  it("lascia fuori note di credito, autofatture e documenti annullati", () => {
    expect(f).toContain("not public.e_nota_credito_ricevuta(f.tipo_documento)");
    expect(f).toContain("not public.e_autofattura_ricevuta(f.tipo_documento)");
    expect(f).toContain("f.stato not in ('annullata', 'scartata', 'rifiutata')");
  });

  it("lo vede solo chi gestisce i pagamenti ai fornitori", () => {
    expect(f.match(/public\.puo_gestire_scadenze\(p_company\)/g)).toHaveLength(2);
    expect(sql).toMatch(/revoke all on function public\.pagamenti_segnati_da_sistemare\(uuid\) from public, anon;/);
  });
});

describe("«Riapri» le pulisce in blocco", () => {
  const f = fra("create or replace function public.riapri_pagamenti_segnati", "revoke all on function public.riapri_pagamenti_segnati");

  it("toglie la data solo dove non c'è niente dietro, e conta anche quelle", () => {
    expect(f).toContain("and not private.ricevuta_pagamento_tracciato(f)");
    expect(f).toContain("return n_costi + n_rate + n_fatture;");
  });

  it("rispetta la scelta per costo e non tocca i documenti che non si pagano", () => {
    expect(f).toContain("(tutte or c.id = any (p_costi))");
    expect(f).toContain("not public.e_nota_credito_ricevuta(f.tipo_documento)");
  });

  it("chiede permesso e utente, e resta chiusa ad anon", () => {
    expect(f).toContain("public.puo_gestire_scadenze(p_company) is not true");
    expect(f).toContain("public.user_can_access_company(p_company) is not true");
    expect(sql).toMatch(/revoke all on function public\.riapri_pagamenti_segnati\(uuid, uuid\[\], uuid\[\]\) from public, anon;/);
  });
});
