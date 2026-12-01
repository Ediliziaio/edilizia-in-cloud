import type { Plugin } from 'vite';
import type { PGlite } from '@electric-sql/pglite';

const DEMO_COMPANY = 'd2000000-0000-4000-a000-000000000002';
export function searchEngineLab(): Plugin {
  let database: Promise<PGlite> | undefined;
  return {
    name: 'search-engine-isolated-lab', apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        try {
          const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname).replaceAll('\\', '/');
          if (/(?:^|\/)demo2[^/]*\.json$/i.test(path) || /(?:^|\/)\.env[^/]*(?:\/|$)/i.test(path)) {
            res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ message: 'File privato del laboratorio: lettura HTTP non consentita.' })); return;
          }
        } catch { res.statusCode = 400; res.end(); return; }
        next();
      });
      server.middlewares.use('/__search-engine/rpc', async (req, res) => {
        const host = req.headers.host ?? '';
        const remote = req.socket.remoteAddress ?? '';
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const fail = (status: number, message: string) => { res.statusCode = status; res.end(JSON.stringify({ message })); };
        if (!/^(localhost|127\.0\.0\.1|\[::1\]):8109$/.test(host) ||
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) ||
          req.method !== 'POST' || req.headers.origin !== `http://${host}`) {
          fail(403, 'Accesso consentito solo dal laboratorio locale.'); return;
        }
        try {
          let body = '';
          for await (const chunk of req) {
            body += chunk.toString();
            if (Buffer.byteLength(body) > 16000) { fail(413, 'Richiesta troppo grande.'); return; }
          }
          const { name, args } = JSON.parse(body);
          if (!['search_invoice_documents', 'local_search_document'].includes(name) || args?.p_company_id !== DEMO_COMPANY) {
            fail(403, 'Il laboratorio contiene soltanto il campione Demo Azienda 2.'); return;
          }
          if (!database) {
            // Same SQL as the tests; only local fixture data, no network credentials.
            database = import('../../scripts/search-engine-fixture.mjs').then(async m => {
              const { loadSearchDemo } = await import('../../scripts/load-search-demo.mjs');
              const fixture = await loadSearchDemo();
              const db = await m.createSearchDatabase({ demoFixture: fixture });
              await m.asSearchUser(db, DEMO_COMPANY, { billing: true });
              return db;
            });
          }
          const db = await database;
          if (name === 'local_search_document') {
            const sources: Record<string, { table: string; lineTable?: string; foreignKey?: string; lineCompany?: boolean }> = {
              ricevute: { table: 'fatture_ricevute' }, native: { table: 'documenti_fiscali' },
              importate: { table: 'invoices', lineTable: 'invoice_lines', foreignKey: 'invoice_id' },
              ddt: { table: 'ddt_ricezione', lineTable: 'ddt_righe', foreignKey: 'ddt_ricezione_id', lineCompany: true },
              ordine: { table: 'purchase_orders', lineTable: 'purchase_order_items', foreignKey: 'purchase_order_id', lineCompany: true },
              allegato: { table: 'fattura_allegati' },
            };
            const source = sources[args.p_source];
            if (!source || typeof args.p_id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(args.p_id)) {
              fail(400, 'Identificativo locale non valido.'); return;
            }
            // Only fixed table identifiers above; source RLS still runs under authenticated.
            const parent = args.p_source === 'allegato' ? ` and exists(select 1 from search_private.documents p where p.company_id=d.company_id and ((p.source='ricevute' and p.id=d.fattura_ricevuta_id) or(p.source='native' and p.id=d.documento_fiscale_id)or(p.source='importate' and p.id=d.invoice_id)))` : '';
            const rows = await db.query(`select to_jsonb(d) document from public.${source.table} d where d.id=$1::uuid and d.company_id=$2::uuid${parent}`, [args.p_id, DEMO_COMPANY]);
            if (!rows.rows.length) { fail(404, 'Documento non presente o non accessibile nello snapshot locale.'); return; }
            const lines = source.lineTable ? (await db.query(`select to_jsonb(l) line from public.${source.lineTable} l where l.${source.foreignKey}=$1::uuid${source.lineCompany ? ' and l.company_id=$2::uuid' : ''}`, source.lineCompany ? [args.p_id, DEMO_COMPANY] : [args.p_id])).rows.map(row => row.line) : [];
            const analysis = args.p_source === 'allegato' ? (await db.query(`select a.id,a.status,a.raw_text from public.document_analysis_results a join public.fattura_allegati f on f.company_id=a.company_id and a.storage_bucket='fatture-allegati' and f.storage_path=a.storage_path where f.id=$1::uuid and f.company_id=$2::uuid order by a.updated_at desc nulls last,a.id desc limit 1`, [args.p_id, DEMO_COMPANY])).rows[0] : null;
            res.end(JSON.stringify({ source: args.p_source, document: rows.rows[0].document, lines, extractedText: analysis?.status === 'success' ? analysis.raw_text : null })); return;
          }
          const result = await db.query('select public.search_invoice_documents($1::uuid,$2::text,$3::jsonb,$4::integer,$5::integer) as result',
            [DEMO_COMPANY, args.p_direction, JSON.stringify(args.p_query), args.p_limit ?? 25, args.p_offset ?? 0]);
          res.end(JSON.stringify(result.rows[0].result));
        } catch (error) {
          // Local diagnostics only; never return a false empty search on SQL errors.
          fail(500, error instanceof Error ? error.message : 'Errore nel database locale.');
        }
      });
      server.httpServer?.once('close', () => { database?.then(db => db.close()); });
    },
  };
}
