import { contoPaghe, propostePaghe } from "@/lib/contabilita/standardPaghe";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
// @vitest-environment node
import { mastrino } from "@/lib/contabilita/mastrini";
import { modelloConti, leggiConti } from "@/lib/paghe/modelloConti";
import type { RigaScrittura, Scrittura } from "@/lib/contabilita/libroGiornale";
import { it, expect } from "vitest";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
const txt = (file: string) => readFileSync(file, "utf8");
const c = "00000000-0000-0000-0000-000000000001";
const base = txt("src/test/logic/stprimRegistrazione.test.ts")
  .split("await db.exec(`")[1]
  .split("insert into contabilita_conti")[0]
  .replace("${c}", c);
const fn = txt(
  "supabase/migrations/20290210130000_contabilita_genera_corretta.sql",
)
  .split("CREATE OR REPLACE FUNCTION public.contabilita_riga(")[1]
  .split("REVOKE")[0];
const migration = txt(
  "supabase/migrations/20291217210000_paghe_fonte_mensile.sql",
);
const sample = {
  anno: 2026,
  mese: 9,
  netto: 10000,
  attesi: { DM10: 3000, "1001": 1000 },
  contabilita: {
    stipendi: 12000,
    competenze: 0,
    compensi: 0,
    inps: 1000,
    trattenute: 0,
    erogazioni: 0,
    quotaCxx: 0,
    quotaInail: 0,
  },
  dettaglio: {
    azienda: 2000,
    solidarieta: 0,
    incentivi: 0,
    rettifica: 0,
    collaboratori: 0,
    cxx: 0,
    ritenute: 1000,
  },
};
type Voce = {
  nome: string;
  codice: string | null;
  key: string;
  natura: string;
  cent: number;
};
async function prova(
  nota: typeof sample | ReturnType<typeof leggiPrimaNota>,
  attesi: number[],
) {
  const db = new PGlite();
  try {
    await db.exec(
      base +
        `
 create schema private;
 alter table hr_cedolini add scadenza_id uuid;
 alter table f24_versamenti add scadenza_id uuid;
 create table scadenze(id uuid,company_id uuid,status text,paid_amount numeric,amount numeric,prima_nota_entry_id uuid);

 create table contabilita_scritture(id uuid default gen_random_uuid(),company_id uuid,origine text,origine_id uuid,storno_di uuid,a_mano boolean default false,data_registrazione date,numero serial,esercizio int default 2026);
 create table contabilita_righe(company_id uuid,scrittura_id uuid,conto_id uuid,dare numeric,avere numeric,descrizione text,riga serial);
 create table paghe_prospetti(company_id uuid,origine_id uuid);
 alter table contabilita_conti add natura text, add voce_cee text;
 create or replace function public.contabilita_riga(${fn}
 create function private.stipendio_scadenza_allinea() returns trigger language plpgsql as $$begin if tg_op = 'UPDATE' then return null; end if;return null;end$$;
 create function public.paghe_conferma_stprim(p_company uuid,f uuid,h text,j jsonb,b boolean) returns jsonb language plpgsql as $$declare v_origine text; mese date;begin v_origine:=md5('');return j;end$$;
 create function public.generatore_test(p_company uuid,p_anno int) returns int language plpgsql as $$
 declare e record; v_cedolini bool; begin
 v_cedolini := EXISTS (SELECT 1 FROM public.hr_cedolini h WHERE h.company_id = p_company AND h.anno = p_anno AND h.stato IN ('emesso', 'pagato'));
 for e in select 'cedolini' tipo,make_date(p_anno,9,30) data loop
 if false then return -1; ELSIF e.tipo = 'cedolini' THEN
 -- public.paghe_righe_confermate(
 return 1;end if;end loop;return 0;end $$;
 create function public.contabilita_inserisci_scrittura(c uuid,d date,ca text,de text,n text,dt date,rr jsonb,orig text,o uuid,st uuid) returns uuid language plpgsql set search_path=public as $$
 declare i uuid;begin insert into contabilita_scritture(company_id,data_registrazione,origine,origine_id,storno_di) values(c,d,orig,o,st) returning id into i;
 insert into contabilita_righe(company_id,scrittura_id,conto_id,dare,avere,descrizione) select c,i,(j->>'conto_id')::uuid,coalesce((j->>'dare')::numeric,0),coalesce((j->>'avere')::numeric,0),j->>'descrizione' from jsonb_array_elements(rr) j;return i;end$$;
 insert into contabilita_scritture(company_id,origine,origine_id,data_registrazione) values(auth.uid(),'cedolini',md5('cedolini:'||auth.uid()||':2026:9')::uuid,'2026-09-30');
 insert into contabilita_righe(company_id,scrittura_id,conto_id,dare,avere) select auth.uid(),id,gen_random_uuid(),v.d,v.a from contabilita_scritture cross join (values(10,0),(0,10)) v(d,a);
 `,
    );
    if (nota !== sample) {
      await db.exec(
        "update contabilita_righe set dare=dare*1806.975,avere=avere*1806.975;insert into hr_cedolini(company_id,anno,mese,stato,netto) values(auth.uid(),2026,9,'emesso',10459)",
      );
    }
    await db.exec(migration);
    await db.exec(migration);
    await db.exec(
      txt("supabase/migrations/20291217220000_paghe_controlli_mese.sql"),
    );
    await db.exec(`create function is_super_admin(uuid) returns boolean language sql as $$select current_setting('test.support',true)='on'$$;
    create function get_effective_company_id() returns uuid language sql as $$select auth.uid()$$;
    create or replace function e_amministratore_di(uuid) returns boolean language sql as $$select $1=auth.uid() and current_setting('test.support',true) is distinct from 'on'$$;
    create function private.bank_operativa_access(uuid,boolean) returns boolean language sql as $$select true$$;
    create table bank_transactions(id uuid,company_id uuid,booking_date date,amount numeric,status text,currency text,reconciliation_status text,cassa_voce_id uuid,proposta_rifiutata_at date,linked_scadenza_id uuid);
    create table bank_transaction_contexts(transaction_id uuid,company_id uuid,removed_at date,target_id uuid,kind text);
    create table prima_nota_entries(bank_transaction_id uuid,company_id uuid,cedolino_id uuid,scadenza_id uuid);
    alter table hr_cedolini add id uuid default gen_random_uuid();`);
    await db.exec(
      txt("supabase/migrations/20291218080000_paghe_riscontri.sql"),
    );
    await db.exec(
      txt(
        "supabase/migrations/20291218100500_paghe_superadmin_consultazione.sql",
      ),
    );
    const defaultConsulente = txt(
      "supabase/migrations/20291225180500_paghe_consulente_predefinito.sql",
    );
    await db.exec(defaultConsulente);
    await db.exec(defaultConsulente);
    const batchSql = txt(
      "supabase/migrations/20291225191000_paghe_conti_in_blocco.sql",
    );
    await db.exec(batchSql);
    await db.exec(batchSql);
    const rpc = async (azione = "leggi", input: object = {}, company = c) =>
      (
        await db.query<{
          res: { versione: { id: string }; voci: Voce[]; id: string };
        }>("select paghe_mese($1,2026,9,$2,$3) res", [company, azione, input])
      ).rows[0].res;
    await expect(
      rpc("leggi", {}, "00000000-0000-0000-0000-000000000002"),
    ).rejects.toThrow("Accesso negato");
    await db.exec(`update hr_cedolini set scadenza_id=gen_random_uuid() where stato='emesso';
    insert into scadenze select scadenza_id,company_id,'da_pagare',0,netto,null from hr_cedolini where stato='emesso';
    insert into scadenze values(gen_random_uuid(),auth.uid(),'parziale',5,10,null)`);
    const scadenze = async () =>
      (await db.query("select * from scadenze order by id")).rows;
    const registri = async () =>
      (await db.query("select * from contabilita_righe order by riga")).rows;
    const iniziali = await scadenze();
    const genera = async () =>
      (await db.query("select generatore_test(auth.uid(),2026) n")).rows[0];
    expect(await rpc()).toMatchObject({
      fonte: "consulente",
      scadenzeAutomatiche: true,
      registrata: false,
    });
    expect(await genera()).toEqual({ n: 0 });
    if (nota === sample) {
      await rpc("fonte", {
        versione: (await rpc()).versione,
        fonte: "cedolini",
      });
      expect(await genera()).toEqual({ n: 1 });
      for (const fonte of ["archivio", "consulente"]) {
        await rpc("fonte", { versione: (await rpc()).versione, fonte });
        expect(await rpc()).toMatchObject({
          fonte,
          scadenzeAutomatiche: false,
        });
        expect(await genera()).toEqual({ n: 0 });
      }
    }
    await db.exec(
      "create or replace function contabilita_data_utile(uuid,date) returns date language sql as $$select $2+1$$",
    );
    await expect(
      rpc("fonte", { versione: (await rpc()).versione, fonte: "archivio" }),
    ).rejects.toThrow("Periodo chiuso");
    await db.exec(
      "create or replace function contabilita_data_utile(uuid,date) returns date language sql as $$select $2$$",
    );
    const versione = (await rpc()).versione;
    const bytes =
      process.env.STPRIM_PDF && nota !== sample
        ? readFileSync(process.env.STPRIM_PDF)
        : Buffer.from("%PDF-test");
    const input = {
      nota,
      versione,
      hash: createHash("sha256").update(bytes).digest("hex"),
      pdf: bytes.toString("base64"),
      verificato: true,
      decisioni: {
        tfr: "periodica",
        inail: "periodica",
        compenso: nota === sample ? "assente" : "collaboratore",
      },
      riferimento: "Prova locale",
      controlli: {
        compenso: true,
        tfr: true,
        inail: true,
        cassa: true,
        pagamenti: true,
        commesse: true,
      },
      motivo: "Collaudo isolato",
      sostituisci: versione.id,
      f24: c,
    };
    await db.exec("set test.support='on'");
    expect(await rpc()).toMatchObject({ solaLettura: true });
    expect((await rpc("anteprima", input)).voci.length).toBeGreaterThan(0);
    await db.query("select paghe_riscontri(auth.uid(),2026,9)");
    for (const action of ["fonte", "originale", "bozza", "conferma"])
      await expect(rpc(action, input)).rejects.toThrow("Accesso negato");
    await db.exec(
      "create or replace function get_effective_company_id() returns uuid language sql as $$select null::uuid$$",
    );
    await expect(rpc()).rejects.toThrow("Accesso negato");
    await expect(
      db.query("select paghe_riscontri(auth.uid(),2026,9)"),
    ).rejects.toThrow("Accesso negato");
    await db.exec("set test.support='off'");
    const { voci } = await rpc("anteprima", input);
    if (nota === sample) {
      await rpc("fonte", { versione, fonte: "cedolini" });
      const automatico = { ...input, versione: (await rpc()).versione };
      expect((await rpc("anteprima", automatico)).voci).toEqual(voci);
      await expect(rpc("conferma", automatico)).rejects.toThrow("fonte");
      await rpc("fonte", {
        versione: automatico.versione,
        fonte: "consulente",
      });
      input.versione = (await rpc()).versione;
    }
    expect(voci.map((r) => Number(r.cent))).toEqual(attesi);
    const mappa: Record<string, string> = {};
    if (nota === sample)
      for (const v of voci)
        mappa[v.key] = (
          await db.query<{ id: string }>(
            "insert into contabilita_conti(natura) values($1) returning id",
            [v.natura],
          )
        ).rows[0].id;
    await expect(rpc("conferma", { ...input, mappa })).rejects.toThrow("F24");
    let saldo = 0;
    for (const [k, n] of Object.entries(nota.attesi)) {
      saldo += n;
      await db.query(
        "insert into f24_versamenti_righe values(auth.uid(),auth.uid(),2026,9,'erario',$1,null,$2,$3)",
        [k, Math.max(n, 0) / 100, Math.max(-n, 0) / 100],
      );
    }
    await db.query("update f24_versamenti set saldo=$1", [saldo / 100]);
    if (nota !== sample) {
      await db.exec(
        `alter table contabilita_conti add descrizione text,add mastro_id uuid,add sezione_cee text,add unique(company_id,codice);`,
      );
      const baseSql = txt(
        "supabase/migrations/20290312220000_contabilita_lotto_b_fisco.sql",
      );
      await db.exec(
        baseSql.slice(
          baseSql.indexOf(
            "CREATE OR REPLACE FUNCTION public.contabilita_piano_standard(",
          ),
          baseSql.indexOf(
            "CREATE OR REPLACE FUNCTION public.contabilita_assegna_ruolo(",
            baseSql.indexOf(
              "CREATE OR REPLACE FUNCTION public.contabilita_piano_standard(",
            ),
          ),
        ),
      );
      const creaSql = txt(
        "supabase/migrations/20290210100000_contabilita_partita_doppia.sql",
      );
      await db.exec(
        creaSql.slice(
          creaSql.indexOf(
            "CREATE OR REPLACE FUNCTION public.contabilita_crea_conto(",
          ),
          creaSql.indexOf(
            "CREATE OR REPLACE FUNCTION public.contabilita_inserisci_scrittura(",
          ),
        ),
      );
      await db.exec(`select contabilita_piano_standard(auth.uid());insert into scadenze values(auth.uid(),auth.uid(),'pagata',5713.23,5713.23,auth.uid());
    update f24_versamenti set scadenza_id=auth.uid();
    insert into contabilita_scritture(company_id,origine,origine_id) values(auth.uid(),'prima_nota',auth.uid());
    insert into contabilita_righe(company_id,scrittura_id,conto_id,dare,avere) select auth.uid(),s.id,c.id,0,459.32 from contabilita_scritture s cross join contabilita_conti c where c.codice='13.12' and s.origine='prima_nota'`);
      const prima = await registri();
      const primaScad = await scadenze();
      const report = await rpc("anteprima", input);
      await rpc("anteprima", input);
      expect(await registri()).toEqual(prima);
      expect(await scadenze()).toEqual(primaScad);
      const codici = [
        "30.10",
        "30.11",
        "30.15",
        "30.11",
        "30.10",
        "30.14",
        "30.11",
        "30.11",
        "05.12",
        "05.12",
        "13.12",
        "13.20",
        "13.20",
        "13.21",
        "13.30",
        "20.06",
        "30.41",
      ];
      const elenco = async () =>
        (
          await db.query<ContoContabile>(
            "select * from contabilita_conti where company_id=auth.uid() order by codice",
          )
        ).rows;
      const primaConti = await elenco();
      const iniziale = Object.fromEntries(
        report.voci.map((v) => [v.key, contoPaghe(v, primaConti)]),
      );
      expect(Object.values(iniziale).filter(Boolean)).toHaveLength(12);
      const mancanti = propostePaghe(report.voci, primaConti, iniziale).map(
        (g) => g.modello.codice,
      );
      expect(mancanti).toEqual(["30.15", "30.14", "13.21", "20.06", "30.41"]);
      const crea = async (cod: string[], company = c) =>
        (
          await db.query<{ esito: Record<string, string> }>(
            "select paghe_crea_conti_standard($1,$2) esito",
            [company, cod],
          )
        ).rows[0].esito;
      await expect(
        crea(mancanti, "00000000-0000-0000-0000-000000000002"),
      ).rejects.toThrow("Accesso negato");
      await db.exec("set test.support='on'");
      await expect(crea(mancanti)).rejects.toThrow("Accesso negato");
      await db.exec("set test.support='off'");
      await expect(crea(["30.15", "99.99"])).rejects.toThrow("fuori modello");
      expect(await elenco()).toEqual(primaConti);
      const creati = await crea(mancanti);
      expect(await crea(mancanti)).toEqual(creati);
      const dopo = await elenco();
      expect(dopo).toHaveLength(primaConti.length + 5);
      const conti = dopo.filter((c) => codici.includes(c.codice));
      expect(conti).toHaveLength(11);
      for (const [i, v] of report.voci.entries()) {
        mappa[v.key] = contoPaghe(v, dopo);
        expect(conti.find((c) => c.id === mappa[v.key])?.codice).toBe(
          codici[i],
        );
      }
      expect(await registri()).toEqual(prima);
      expect(await scadenze()).toEqual(primaScad);
      const dati = await modelloConti(
        "test",
        report.voci,
        Object.fromEntries(report.voci.map((v, i) => [v.key, codici[i]])),
      );
      const { mappa: piano } = await leggiConti(
        dati,
        "test",
        report.voci,
        conti,
      );
      expect(piano).toEqual(mappa);
      // Scrittura di prova nel solo database effimero. Nessuna conferma sul mese reale.
      await db.exec("begin");
      const simulata = await db.query<{ id: string }>(
        `
        select contabilita_inserisci_scrittura(auth.uid(),'2026-09-30','Simulazione',null,null,null,
          jsonb_agg(j order by n),'simulazione',gen_random_uuid(),null) id
        from jsonb_array_elements($1::jsonb) with ordinality as x(v,n)
        cross join lateral jsonb_array_elements(contabilita_riga($2::jsonb->>(v->>'key'),'dare',(v->>'cent')::numeric/100,v->>'nome')) as t(j)`,
        [JSON.stringify(report.voci), JSON.stringify(piano)],
      );
      const linee = (
        await db.query<RigaScrittura>(
          "select riga, conto_id, descrizione, dare::float, avere::float from contabilita_righe where scrittura_id=$1 order by riga",
          [simulata.rows[0].id],
        )
      ).rows;
      await db.exec("rollback");
      expect(linee).toHaveLength(17);
      expect(
        linee.map((r) => conti.find((c) => c.id === r.conto_id)?.codice),
      ).toEqual(codici);
      expect(linee.map((r) => r.descrizione)).toEqual(
        report.voci.map((v) => v.nome),
      );
      expect(linee.map((r) => Math.round((r.dare - r.avere) * 100))).toEqual(
        attesi,
      );
      const scrittura: Scrittura = {
        id: "prova",
        numero: 1,
        esercizio: 2026,
        data_registrazione: "2026-09-30",
        causale: "Paghe",
        origine: "cedolini",
        descrizione: null,
        documento_numero: null,
        documento_data: null,
        storno_di: null,
        contabilita_righe: linee,
      };
      for (const { id, codice } of conti) {
        const risultati = mastrino([scrittura], id);
        expect(
          risultati.movimenti.map((m) => [m.descrizione, m.dare, m.avere]),
        ).toEqual(
          attesi.flatMap((n, i) =>
            codici[i] === codice
              ? [
                  [
                    report.voci[i].nome,
                    Math.max(0, n) / 100,
                    Math.max(0, -n) / 100,
                  ],
                ]
              : [],
          ),
        );
      }
      if (process.env.STPRIM_REPORT) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(
          process.env.STPRIM_REPORT,
          JSON.stringify(
            linee.map((r, i) => {
              const conto = conti.find((c) => c.id === r.conto_id)!;
              return {
                riga: i + 1,
                voce: r.descrizione,
                conto: conto.codice,
                descrizione: conto.descrizione,
                nuovo: mancanti.some((codice) => codice === conto.codice),
                dare: r.dare,
                avere: r.avere,
              };
            }),
          ),
          { mode: 0o600, flag: "wx" },
        );
      }
      expect(report).toMatchObject({
        scarto: 120000,
        residuoCxx: 219,
        creditiErario: 45932,
        coerente: true,
      });
      await expect(
        rpc("conferma", {
          ...input,
          decisioni: { ...input.decisioni, compenso: "amministratore" },
          mappa,
        }),
      ).rejects.toThrow("Netti");
      expect(await registri()).toEqual(prima);
      expect(await scadenze()).toEqual(primaScad);
      expect((await rpc()).versione.id).toBe(versione.id);
      return;
    }
    await expect(
      rpc("conferma", { ...input, mappa, controlli: {} }),
    ).rejects.toThrow("verifiche");
    await expect(rpc("conferma", input)).rejects.toThrow("Conto");
    await rpc("bozza", { ...input, mappa });
    await expect(rpc("conferma", { ...input, mappa })).rejects.toThrow(
      "cambiato",
    );
    expect(await rpc("originale", { hash: input.hash })).toBeTruthy();
    expect(
      (
        await db.query<{ m: Record<string, string> }>(
          `select paghe_mese(auth.uid(),2026,10)->'mappa' m`,
        )
      ).rows[0].m,
    ).toEqual(mappa);
    const next = { ...input, mappa, versione: (await rpc()).versione };
    await db.exec(
      "alter table contabilita_scritture add constraint prova_errore check (numero=1 or origine='storno')",
    );
    await expect(rpc("conferma", next)).rejects.toThrow("prova_errore");
    expect((await rpc()).versione.id).toBe(versione.id);
    expect(
      (await db.query("select count(*)::int n from contabilita_scritture"))
        .rows[0],
    ).toEqual({ n: 1 });
    await db.exec(
      "alter table contabilita_scritture drop constraint prova_errore",
    );
    const result = await rpc("conferma", next);
    const dopo = await registri();
    expect(await genera()).toEqual({ n: 0 });
    await expect(rpc("conferma", next)).rejects.toThrow("cambiato");
    expect(
      (await rpc("conferma", { ...next, versione: (await rpc()).versione })).id,
    ).toBe(result.id);
    expect(await registri()).toEqual(dopo);
    expect(await scadenze()).toEqual(iniziali);
    expect(
      (
        await db.query(
          "select conto_id from contabilita_righe where scrittura_id<>$1 group by conto_id having sum(dare-avere)<>0",
          [result.id],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (await db.query("select count(*)::int n from contabilita_scritture"))
        .rows[0],
    ).toEqual({ n: 3 });
    expect(
      (await db.query("select sum(dare-avere)::int n from contabilita_righe"))
        .rows[0],
    ).toEqual({ n: 0 });
  } finally {
    await db.close();
  }
}
it(
  "isola le aziende, esclude gli automatismi e sostituisce una sola volta",
  () => prova(sample, [12000, 2000, -1000, -3000, -10000]),
  30000,
);
if (process.env.STPRIM_PROVA)
  it("confronta il PDF elaborato con la distinta del consulente", async () => {
    const pagine = JSON.parse(txt(process.env.STPRIM_PROVA + "0.json"));
    const modello = JSON.parse(
      txt(process.env.STPRIM_PROVA + "1.json"),
    )[0] as string[];
    const cifre = modello.flatMap((l) =>
      Array.from(l.matchAll(/€\s*([\d.,]+)/g), (m) =>
        Number(m[1].replace(/[.,]/g, "")),
      ),
    );
    expect(cifre.length).toBe(19);
    expect(cifre.at(-1)).toBe(cifre.at(-2));
    const amounts = cifre
      .slice(0, -2)
      .map((n, i) => ([7, 10, 11, 12, 13, 14, 15].includes(i) ? -n : n));
    expect(amounts.filter((n) => n > 0).reduce((a, b) => a + b, 0)).toBe(
      cifre[17],
    );
    const parsed = leggiPrimaNota(
      pagine,
      pagine[0][1].split("CF ")[1].split(" ")[0],
      2026,
      9,
    );
    if (process.env.STPRIM_F24)
      expect(parsed.attesi).toEqual(JSON.parse(process.env.STPRIM_F24));
    await prova(parsed, amounts);
  }, 30000);

it("modello conti rifiuta importi, aziende e conti incompatibili", async () => {
  const rows = [{ nome: "Salari", key: "salari", natura: "costo", cent: 101 }];
  const file = await modelloConti("azienda/2026/9", rows, { salari: "30.10" });
  await expect(leggiConti(file, "altra/2026/9", rows, [])).rejects.toThrow(
    "modello",
  );
  await expect(
    leggiConti(file, "azienda/2026/9", [{ ...rows[0], cent: 102 }], []),
  ).rejects.toThrow("Riga");
  await expect(leggiConti(file, "azienda/2026/9", rows, [])).rejects.toThrow(
    "conto",
  );
});
