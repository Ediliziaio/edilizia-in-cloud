// @vitest-environment node
import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error Fixture PostgreSQL condivisa con le prove Node in JavaScript.
import { setup, identity, ids } from "../fixtures/preventivi-progressivi-fixture.mjs";
// @ts-expect-error Bundle JavaScript per Deno generato dal codice dell’editor.
import { revisioneComputoMcp, preparaComputoMcp } from "../../../supabase/functions/platform-mcp/modelliVendita.mjs";
import { leggiBozzaComputo } from "@/lib/computo/editorNativo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { documentoDefinitivoComputo } from "@/lib/computo/documentoComputo";
import { generaComputoPdf } from "@/lib/computo/esportaComputo";

it("T03 salva con la RPC nativa, rilegge nell’editor ed esporta il PDF cliente", async () => {
  const db = new PGlite();
  try {
    await setup(db);
    const { payload, ...importi } = preparaComputoMcp({
      titolo: "Fornitura e posa di serramenti", cliente_nome: "Cliente dimostrativo",
      descrizione: "Esempio locale con dati di prova", sconto_percentuale: 5, iva_predefinita: 22,
      voci: [
        { nome: "Finestra", capitolo: "Serramenti", quantita: 6, prezzo_unitario: 600 },
        { nome: "Portafinestra", capitolo: "Serramenti", quantita: 1, prezzo_unitario: 900 },
        { nome: "Posa in opera", capitolo: "Installazione", quantita: 7, prezzo_unitario: 100 },
      ],
    }, []);
    expect(importi).toEqual({ lavori: 5200, sconto: 260, imponibile: 4940, iva: 1086.8, totale: 6026.8 });
    const salva = () => db.query("select public.computo_preventivo_salva_progressivo($1,$2,0,$3,$4,null) as esito",
      [ids.company, ids.request, payload, importi.totale]);
    await identity(db, { company: ids.other });
    await expect(salva()).rejects.toMatchObject({code:"42501"});
    await identity(db, { edit: false });
    await expect(salva()).rejects.toMatchObject({code:"42501"});
    await identity(db, { cost: false });
    expect((await salva()).rows[0]).toMatchObject({esito:{id:ids.request,revision:1}});
    await expect(salva()).rejects.toMatchObject({code:"PT409"});
    const record = (await db.query<{payload:unknown,total:string}>("select payload,total from public.computo_preventivo_drafts where company_id=$1 and id=$2", [ids.company, ids.request])).rows[0];
    const b = leggiBozzaComputo(JSON.stringify(record.payload));
    expect(totaleElencoComputo(b)).toBe(Number(record.total));
    expect(Number(record.total)).toBe(6026.8);
    const { voci, intestazione } = documentoDefinitivoComputo(b, { azienda:"Impresa dimostrativa" });
    const pdf = await generaComputoPdf(voci, intestazione);
    expect(pdf.output()).toContain("6.026,80");
    if (process.env.MCP_DEMO_PDF) writeFileSync(process.env.MCP_DEMO_PDF, Buffer.from(pdf.output("arraybuffer")));
    await db.exec("reset role");
    const sql = readFileSync("supabase/migrations/20291225090004_mcp_revisione_computo.sql","utf8");
    await db.exec(sql);
    await db.exec(sql);
    await identity(db);
    const modifica = revisioneComputoMcp(record.payload,{modifiche:[{voce_id:b.voci[0].id,quantita:7}]});
    const aggiorna = (rev:number) => db.query("select public.mcp_revisione_computo($1,$2,$3,$4,$5) as esito",
      [ids.company,ids.request,rev,modifica.payload,modifica.confronto.dopo.totale]);
    await identity(db,{edit:false});
    await expect(aggiorna(1)).rejects.toMatchObject({code:"42501"});
    await identity(db);
    expect((await aggiorna(1)).rows[0]).toMatchObject({esito:{revision:2}});
    await expect(aggiorna(1)).rejects.toMatchObject({code:"PT409"});
    const nuova=(await db.query<{payload:typeof b,total:string}>("select payload,total from public.computo_preventivo_drafts where id=$1",[ids.request])).rows[0];
    expect(nuova.payload.revisioni[0].voci[0].quantita).toBe(6);
    expect(Number(nuova.total)).toBe(6722.2);
    await db.query("update public.quotes set source=$1 where id=$2",["modulo:computo:"+ids.request,ids.source]);
    const altra=revisioneComputoMcp(nuova.payload,{sconto_percentuale:6});
    await expect(db.query("select public.mcp_revisione_computo($1,$2,2,$3,$4)",[ids.company,ids.request,altra.payload,altra.confronto.dopo.totale])).rejects.toMatchObject({code:"PT409"});
  } finally { await db.close(); }
}, 30000);
