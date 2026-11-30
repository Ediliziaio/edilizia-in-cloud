/**
 * «Quale fattura storna questa nota?»: la proposta e il suo percorso (30/11/2026), sulle
 * migrazioni vere in un Postgres in memoria (PGlite).
 *
 * I casi sono quelli di Impresa Vulcano del 30/11/2026: 33 note di credito mai collegate
 * per 71.581 €, di cui tre storni totali con la fattura ancora aperta per l'intero
 * (GALIMBERTI, CRIVELLI, CANDIANI: 30.979 € di debito che non esiste). `nota_credito_candidate`
 * e `nota_credito_importo` sono quelle di produzione, copiate qui com'erano il 30/11/2026:
 * è il fornitore che fa da prova, e senza quel filtro la proposta non vale niente.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const pg = new PGlite();
const az = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";

interface Proposta {
  fattura_id: string; numero: string; data: string | null; totale: number;
  importo: number; modo: string; percorso: string; motivo: string | null;
}
interface Esito {
  importo_nota: number; collegata: boolean; certezza: "certa" | "proposta" | "nessuna";
  non_assegnato: number; proposte: Proposta[];
  irrisolti: { numero: string; motivo: string; percorso: string }[];
}

let n = 0;
/** Una fattura o una nota nel database, come la lascia il lettore dell'XML. */
async function doc(o: {
  numero: string; data: string; totale: number; tipo?: string; piva?: string;
  righe?: { descrizione: string; numero_linea?: number }[]; xml?: string;
}): Promise<string> {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  await pg.query(
    `insert into fatture_ricevute (id, company_id, numero_fattura, data_fattura, totale_documento,
       tipo_documento, cedente_piva, righe, xml_raw) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, az, o.numero, o.data, o.totale, o.tipo ?? "TD01", o.piva ?? "01",
     JSON.stringify((o.righe ?? []).map((r, i) => ({ ...r, numero_linea: r.numero_linea ?? i + 1 }))), o.xml ?? null],
  );
  return id;
}
const proposta = async (id: string): Promise<Esito> =>
  (await pg.query<{ x: Esito }>("select public.nota_credito_proposta($1) as x", [id])).rows[0].x;

const collegate = (numero: string, data?: string) =>
  `<p:FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiFattureCollegate>
     <IdDocumento>${numero}</IdDocumento>${data ? `<Data>${data}</Data>` : ""}
   </DatiFattureCollegate></DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>`;

beforeAll(async () => {
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create table fatture_ricevute(id uuid primary key, company_id uuid, numero_fattura text, data_fattura date,
      tipo_documento text, cedente_piva text, cedente_cf text, cedente_ragione_sociale text, fornitore_id uuid,
      imponibile_totale numeric, iva_totale numeric, totale_documento numeric, ritenuta_importo numeric,
      righe jsonb, xml_raw text, stato text default 'letta', storico_esterno boolean default false,
      company_cost_id uuid);
    create table note_credito_storni(nota_id uuid, fattura_id uuid, company_id uuid, importo numeric);
    create table rate_fornitori(fattura_ricevuta_id uuid, importo numeric, stato text);
    create function public.partner_tax_key(v text) returns text language sql immutable
      as $$ select upper(regexp_replace(coalesce(v,''), '\\s', '', 'g')) $$;
    create function public.e_nota_credito_ricevuta(t text) returns boolean language sql immutable
      as $$ select coalesce(t,'') in ('TD04','TD08','passive_credit_note') $$;
    create function public.e_autofattura_ricevuta(t text) returns boolean language sql immutable
      as $$ select coalesce(t,'') in ('TD16','TD17','TD18','TD19','TD20','TD21','TD27','TD28','self_invoice') $$;
    -- Le due di produzione, com'erano il 30/11/2026.
    create function public.nota_credito_importo(p_totale numeric, p_imponibile numeric, p_iva numeric, p_ritenuta numeric)
      returns numeric language sql immutable as $$
      select greatest(0, round(
        case when coalesce(p_totale, 0) <> 0 then abs(p_totale)
             else abs(coalesce(p_imponibile, 0)) + abs(coalesce(p_iva, 0)) end
        - abs(coalesce(p_ritenuta, 0)), 2)) $$;
    create function public.nota_credito_candidate(p_nota uuid) returns jsonb language sql stable as $$
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', f.id, 'numero_fattura', f.numero_fattura, 'data_fattura', f.data_fattura,
               'totale_documento', f.totale_documento, 'stato', f.stato, 'storico_esterno', f.storico_esterno,
               'company_cost_id', f.company_cost_id,
               'aperto', (select coalesce(sum(r.importo), 0) from public.rate_fornitori r
                           where r.fattura_ricevuta_id = f.id and r.stato not in ('pagata', 'stornata')),
               'stornato', (select coalesce(sum(s.importo), 0) from public.note_credito_storni s
                             where s.fattura_id = f.id and s.nota_id <> n.id))
             order by f.data_fattura desc, f.numero_fattura), '[]'::jsonb)
        from public.fatture_ricevute n
        join public.fatture_ricevute f
          on f.company_id = n.company_id and f.id <> n.id
         and ((public.partner_tax_key(n.cedente_piva) <> '' and public.partner_tax_key(f.cedente_piva) = public.partner_tax_key(n.cedente_piva))
              or (public.partner_tax_key(n.cedente_cf) <> '' and public.partner_tax_key(f.cedente_cf) = public.partner_tax_key(n.cedente_cf))
              or (n.fornitore_id is not null and f.fornitore_id = n.fornitore_id))
         and not public.e_nota_credito_ricevuta(f.tipo_documento)
         and not public.e_autofattura_ricevuta(f.tipo_documento)
         and f.stato <> 'rifiutata'
       where n.id = p_nota $$;
  `);
  await pg.exec(readFileSync("supabase/migrations/20290709100000_nota_credito_riferimenti_dal_testo.sql", "utf8"));
  await pg.exec(readFileSync("supabase/migrations/20290709100100_nota_credito_proposta.sql", "utf8"));
});

describe("lo storno totale provato si propone da sé", () => {
  it("CANDIANI: la frase dice la fattura, l'importo coincide al centesimo", async () => {
    const f = await doc({ numero: "822", data: "2026-06-23", totale: 5290, piva: "CANDIANI" });
    const nota = await doc({
      numero: "968", data: "2026-08-03", totale: 5290, tipo: "TD04", piva: "CANDIANI",
      righe: [{ descrizione: "STORNO TOTALE FATT. NR. 822 DEL 23/06/26  PER ERRATA FATTURAZIONE" },
              { descrizione: "Nota di accredito in reverse charge art.17 comma 6 lett. A TER DPR 633/72" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("certa");
    expect(e.proposte).toHaveLength(1);
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, numero: "822", importo: 5290, modo: "totale", motivo: null });
    expect(e.proposte[0].percorso).toBe("dalla frase: STORNO TOTALE FATT. NR. 822 DEL 23/06/26");
    expect(e.non_assegnato).toBe(0);
  });

  it("GALIMBERTI: «ft. n. 650» trova la fattura «FTV/00650» dalle cifre", async () => {
    const f = await doc({ numero: "FTV/00650", data: "2026-05-29", totale: 16470, piva: "GALIMBERTI" });
    await doc({ numero: "FTV/00682", data: "2026-05-29", totale: 13500, piva: "GALIMBERTI" });
    const nota = await doc({
      numero: "FTV/00681", data: "2026-05-29", totale: 16470, tipo: "TD04", piva: "GALIMBERTI",
      righe: [{ descrizione: "NOTA DI ACCREDITO A storno totale ns. ft. n. 650 del 29.05.2026 per errata imputazione IVA" },
              { descrizione: "per un totale di" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("certa");
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, numero: "FTV/00650", importo: 16470 });
  });

  it("CRIVELLI: «VEDI NOSTRA FT. I/100050» trova la «100050»", async () => {
    const f = await doc({ numero: "100050", data: "2026-03-26", totale: 9219.22, piva: "CRIVELLI" });
    const nota = await doc({
      numero: "100052", data: "2026-03-30", totale: 9219.22, tipo: "TD04", piva: "CRIVELLI",
      righe: [{ descrizione: "TERRAE BEIGE RETT.120X120 9MM 018090041 NOTA DI CREDITO PER ERRATA FATTURAZIONE VEDI NOSTRA FT. I/100050 DEL 26/03/2026 ." }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("certa");
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, importo: 9219.22 });
  });

  it("DeG: il riferimento nel file, senza che il testo dica niente", async () => {
    const f = await doc({ numero: "FPR 58/26", data: "2026-11-03", totale: 18300, piva: "DEG" });
    const nota = await doc({
      numero: "FPR 59/26", data: "2026-11-03", totale: 18300, tipo: "TD04", piva: "DEG",
      righe: [{ descrizione: "Elaborazione dati per progetto architettonico finalizzato alla richiesta di permesso di costruire" }],
      xml: collegate("FPR 58/26", "2026-11-03"),
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("certa");
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, numero: "FPR 58/26" });
    expect(e.proposte[0].percorso).toBe("dal riferimento nel file della nota");
  });
});

describe("il file del fornitore elenca più documenti del necessario", () => {
  /**
   * GALIMBERTI FTV/00681, il caso vero del 30/11/2026: nell'XML ci sono la fattura
   * stornata (FTV/00650), un'altra fattura (FTV/00682) e la nota stessa, e la frase ripete
   * la fattura col numero corto («ft. n. 650»). Deve restare UNA proposta certa: 16.470 €
   * di debito che non esiste.
   */
  it("la stessa fattura trovata dal file e dalla frase è un riferimento solo", async () => {
    const f = await doc({ numero: "FTV/00650", data: "2026-05-29", totale: 16470, piva: "GALIM2" });
    await doc({ numero: "FTV/00682", data: "2026-05-29", totale: 13500, piva: "GALIM2" });
    const nota = await doc({
      numero: "FTV/00681", data: "2026-05-29", totale: 16470, tipo: "TD04", piva: "GALIM2",
      righe: [{ descrizione: "NOTA DI ACCREDITO A storno totale ns. ft. n. 650 del 29.05.2026" }],
      xml: `<p:FatturaElettronica><FatturaElettronicaBody><DatiGenerali>
              <DatiFattureCollegate><IdDocumento>FTV/00650</IdDocumento><Data>2026-05-29</Data></DatiFattureCollegate>
              <DatiFattureCollegate><IdDocumento>FTV/00682</IdDocumento><Data>2026-05-29</Data></DatiFattureCollegate>
              <DatiFattureCollegate><IdDocumento>FTV/00681</IdDocumento><Data>2026-05-29</Data></DatiFattureCollegate>
              <DatiFattureCollegate><IdDocumento>FTV/00650</IdDocumento><Data>2026-05-29</Data></DatiFattureCollegate>
            </DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>`,
    });
    const e = await proposta(nota);
    expect(e.proposte).toHaveLength(1);
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, numero: "FTV/00650", importo: 16470 });
    expect(e.irrisolti).toEqual([]);
    expect(e.certezza).toBe("certa");
  });

  it("una fattura in più, quando la nota è già coperta, non diventa una proposta da zero euro", async () => {
    const f = await doc({ numero: "A-1", data: "2026-05-29", totale: 1000, piva: "ZEROEURO" });
    await doc({ numero: "A-2", data: "2026-05-29", totale: 500, piva: "ZEROEURO" });
    const nota = await doc({
      numero: "NC-A", data: "2026-05-30", totale: 1000, tipo: "TD04", piva: "ZEROEURO",
      righe: [{ descrizione: "Storno totale fattura A-1 del 29/05/2026" },
              { descrizione: "Rif. ns. fattura A-2 del 29/05/2026" }],
    });
    const e = await proposta(nota);
    expect(e.proposte.map((p) => p.fattura_id)).toEqual([f]);
    expect(e.proposte[0].importo).toBe(1000);
    expect(e.non_assegnato).toBe(0);
  });
});

describe("lo storno parziale si mostra, non si decide", () => {
  it("FERRO E METALLI: parziale, quindi proposta anche con un solo candidato", async () => {
    const f = await doc({ numero: "248/A", data: "2026-03-31", totale: 5151.33, piva: "FERRO" });
    const nota = await doc({
      numero: "4", data: "2026-03-31", totale: 549.98, tipo: "TD04", piva: "FERRO",
      righe: [{ descrizione: "Storno parziale fattura 248/A del 31/03/2026 per errato riferimento formulario" }],
      xml: collegate("248/A", "2026-03-31"),
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("proposta");
    expect(e.proposte).toHaveLength(1);
    expect(e.proposte[0]).toMatchObject({ fattura_id: f, importo: 549.98 });
    // L'XML e la frase dicono la stessa fattura: si propone una volta, col percorso più forte.
    expect(e.proposte[0].percorso).toBe("dal riferimento nel file della nota");
  });

  it("KLASSE: due fatture citate, l'importo si spalma e quel che resta si dice", async () => {
    const a = await doc({ numero: "3310", data: "2026-07-31", totale: 109.8, piva: "KLASSE" });
    const b = await doc({ numero: "3566", data: "2026-08-31", totale: 109.8, piva: "KLASSE" });
    const nota = await doc({
      numero: "4252", data: "2026-10-14", totale: 439.2, tipo: "TD04", piva: "KLASSE",
      righe: [{ descrizione: "Rif. ns. ft.3310 del 31/07/26" }, { descrizione: "Storno parziale delle pulizie" },
              { descrizione: "Rif. ns. ft.3566 del 31/08/26" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("proposta");
    expect(e.proposte.map((p) => p.fattura_id)).toEqual([a, b]);
    expect(e.proposte.map((p) => p.importo)).toEqual([109.8, 109.8]);
    expect(e.non_assegnato).toBe(219.6);
  });

  it("un importo più grande della fattura si dichiara, non si nasconde", async () => {
    await doc({ numero: "500", data: "2026-01-10", totale: 100, piva: "GRANDE" });
    const nota = await doc({
      numero: "NC9", data: "2026-02-10", totale: 900, tipo: "TD04", piva: "GRANDE",
      righe: [{ descrizione: "Storno totale fattura 500 del 10/01/2026" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("proposta");
    expect(e.proposte[0]).toMatchObject({ importo: 100, motivo: "importo_maggiore" });
    expect(e.non_assegnato).toBe(800);
  });

  it("una fattura già stornata del tutto non si propone di nuovo", async () => {
    const f = await doc({ numero: "600", data: "2026-01-10", totale: 100, piva: "PIENA" });
    const altra = await doc({ numero: "NC-prima", data: "2026-01-20", totale: 100, tipo: "TD04", piva: "PIENA" });
    await pg.query("insert into note_credito_storni values ($1,$2,$3,100)", [altra, f, az]);
    const nota = await doc({
      numero: "NC-dopo", data: "2026-02-10", totale: 50, tipo: "TD04", piva: "PIENA",
      righe: [{ descrizione: "Storno parziale fattura 600 del 10/01/2026" }],
    });
    const e = await proposta(nota);
    expect(e.proposte).toEqual([]);
    expect(e.irrisolti[0]).toMatchObject({ numero: "600", motivo: "niente_da_stornare" });
  });
});

describe("senza prova non si propone niente", () => {
  it("il numero citato non è una fattura di quel fornitore (HABITAT, «FATTURA NUMERO 36»)", async () => {
    await doc({ numero: "99", data: "2026-07-01", totale: 180, piva: "HABITAT" });
    const nota = await doc({
      numero: "56/EL", data: "2026-07-31", totale: 180, tipo: "TD04", piva: "HABITAT",
      righe: [{ descrizione: "NOTA DI CREDITO RELATIVA ALLA FATTURA NUMERO 36" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("nessuna");
    expect(e.proposte).toEqual([]);
    expect(e.irrisolti[0]).toMatchObject({ numero: "36", motivo: "non_trovata" });
  });

  it("una fattura con lo stesso numero di un altro fornitore non c'entra", async () => {
    await doc({ numero: "822", data: "2026-06-23", totale: 5290, piva: "ALTRO-FORNITORE" });
    const nota = await doc({
      numero: "968bis", data: "2026-08-03", totale: 5290, tipo: "TD04", piva: "SOLO-LUI",
      righe: [{ descrizione: "STORNO TOTALE FATT. NR. 822 DEL 23/06/26" }],
    });
    const e = await proposta(nota);
    expect(e.proposte).toEqual([]);
    expect(e.irrisolti[0]).toMatchObject({ motivo: "non_trovata" });
  });

  it("due fatture dello stesso fornitore con quel numero: si chiede", async () => {
    await doc({ numero: "70", data: "2026-01-10", totale: 100, piva: "DUEVOLTE" });
    await doc({ numero: "70", data: "2025-01-10", totale: 100, piva: "DUEVOLTE" });
    const nota = await doc({
      numero: "NC70", data: "2026-02-10", totale: 100, tipo: "TD04", piva: "DUEVOLTE",
      righe: [{ descrizione: "Storno totale fattura 70" }],
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("nessuna");
    expect(e.irrisolti[0]).toMatchObject({ numero: "70", motivo: "piu_fatture" });
    expect((e.irrisolti[0] as unknown as { candidati: string[] }).candidati).toHaveLength(2);
  });

  it("la data citata non è quella della fattura con quel numero: si chiede", async () => {
    await doc({ numero: "80", data: "2026-01-10", totale: 100, piva: "DATADIVERSA" });
    const nota = await doc({
      numero: "NC80", data: "2026-02-10", totale: 100, tipo: "TD04", piva: "DATADIVERSA",
      righe: [{ descrizione: "Storno totale fattura 80 del 05/01/2026" }],
    });
    const e = await proposta(nota);
    expect(e.proposte).toEqual([]);
    expect(e.irrisolti[0]).toMatchObject({ numero: "80", motivo: "data_diversa" });
  });

  it("la nota cita sé stessa nel file: non è un riferimento (Orsolini FV41-2602062)", async () => {
    await doc({ numero: "FV41-2600807", data: "2026-02-28", totale: 591.55, piva: "ORSOLINI" });
    const nota = await doc({
      numero: "FV41-2602062", data: "2026-05-07", totale: 183, tipo: "TD04", piva: "ORSOLINI",
      righe: [{ descrizione: "." }], xml: collegate("FV41-2602062", "2026-05-07"),
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("nessuna");
    expect(e.proposte).toEqual([]);
    expect(e.irrisolti).toEqual([]);
  });

  it("i numeri di contratto e di ordine nel file non sono riferimenti a fatture", async () => {
    await doc({ numero: "5415162", data: "2026-09-09", totale: 132.98, piva: "DELAGE" });
    const nota = await doc({
      numero: "300203/2026/01", data: "2026-10-27", totale: 132.98, tipo: "TD04", piva: "DELAGE",
      righe: [{ descrizione: "Rata n. 16 del 01/10/2026 - Contratto n. 5415162" }],
      // Il numero di contratto sta in DatiContratto, non in DatiFattureCollegate: non si legge.
      xml: `<p:FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiContratto>
              <IdDocumento>5415162</IdDocumento><Data>2026-09-09</Data>
            </DatiContratto></DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>`,
    });
    const e = await proposta(nota);
    expect(e.certezza).toBe("nessuna");
    expect(e.proposte).toEqual([]);
  });

  it("una nota di credito non si storna con un'altra nota di credito", async () => {
    await doc({ numero: "90", data: "2026-01-10", totale: 100, tipo: "TD04", piva: "SOLONOTE" });
    const nota = await doc({
      numero: "NC90", data: "2026-02-10", totale: 100, tipo: "TD04", piva: "SOLONOTE",
      righe: [{ descrizione: "Storno totale fattura 90 del 10/01/2026" }],
    });
    expect((await proposta(nota)).proposte).toEqual([]);
  });

  it("una nota già collegata lo dice", async () => {
    const f = await doc({ numero: "95", data: "2026-01-10", totale: 100, piva: "GIAFATTO" });
    const nota = await doc({
      numero: "NC95", data: "2026-02-10", totale: 100, tipo: "TD04", piva: "GIAFATTO",
      righe: [{ descrizione: "Storno totale fattura 95 del 10/01/2026" }],
    });
    await pg.query("insert into note_credito_storni values ($1,$2,$3,100)", [nota, f, az]);
    expect((await proposta(nota)).collegata).toBe(true);
  });

  it("una nota che non esiste non fa esplodere niente", async () => {
    const e = await proposta("ffffffff-ffff-4fff-8fff-ffffffffffff");
    expect(e).toMatchObject({ certezza: "nessuna", proposte: [], irrisolti: [], collegata: false });
  });
});
