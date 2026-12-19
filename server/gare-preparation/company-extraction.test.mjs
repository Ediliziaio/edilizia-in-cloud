import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

test('l’estrattore aziendale invia il testo letto alla RPC che verifica la lease', async t => {
 const variables = { GARE_AI_BACKEND: 'ollama', GARE_AI_MODEL: 'qwen3.5:4b', GARE_AI_ORIGIN: 'http://127.0.0.1:11434' };
 const old = Object.fromEntries(Object.keys(variables).map(name => [name, process.env[name]]));
 Object.assign(process.env, variables);
 t.after(() => {
  for (const [name, value] of Object.entries(old)) {
   if (value === undefined) delete process.env[name];
   else process.env[name] = value;
  }
 });
 t.mock.method(globalThis, 'fetch', async () => assert.fail('Nessuna chiamata al provider durante il test'));
 const { extractCompany } = await import('./company-extraction.mjs');
 const buffer = Buffer.from('Lettura sintetica locale per il controllo del salvataggio della prova.');
 const file = { id: randomUUID(), name: 'prova.txt', version: 1, storage_path: 'prova', sha256: createHash('sha256').update(buffer).digest('hex') };
 const companyId = randomUUID(), extractionId = randomUUID();
 const reads = [];
 const selection = {
  eq: () => selection,
  single: async () => ({ data: file, error: null }),
  limit: async () => ({ data: [], error: null }),
  maybeSingle: async () => ({ data: null, error: null }),
 };
 const ctx = {
  companyId, userId: randomUUID(),
  token: `dummy.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now()/1000)+60 })).toString('base64url')}.dummy`,
  client: {
   from: () => ({ select: () => selection }),
   storage: { from: () => ({ download: async () => ({ data: new Blob([buffer]), error: null }) }) },
  },
  service: {
   from: () => assert.fail('La cache deve passare dalla RPC e non da upsert'),
   rpc(name, params) {
    return { abortSignal: async () => {
     if (name === 'gare_claim_asset_extraction') return { data: { row: { id: extractionId }, acquired: true } };
     assert.equal(name, 'gare_write_asset_extraction');
     assert.equal(params.p_extraction_id, extractionId);
     const reading = params.p_patch?.reading;
     if (reading) reads.push(reading);
     return { data: !reading, error: null }; // Lease lost right before saving the read.
    } };
   },
  },
 };
 await assert.rejects(extractCompany(ctx, file.id), {status:409,message:/non è più in carico a questo servizio/});
 assert.equal(reads.length, 1);
 assert.equal(reads[0].company_id, companyId);
 assert.equal(reads[0].document_id, file.id);
 assert.equal(reads[0].sha256, file.sha256);
 assert.equal(reads[0].coverage.status, 'complete');
});
