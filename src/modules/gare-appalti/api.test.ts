import { createClient } from '@supabase/supabase-js';
import { File as NodeFile } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GareApi } from './api';

const companyId = 'd2000000-0000-4000-a000-000000000002';
const document = { tender_id: 'synthetic-tender', category: 'fonte', document_kind: 'allegato', version: 1 };

beforeEach(() => vi.stubGlobal('crypto', webcrypto));
afterEach(() => vi.unstubAllGlobals());

function uploadFile(content: string) {
  return new NodeFile([content], 'Allegato.txt') as unknown as File;
}

let sessionId = 0;

function setup({ concurrentUploads = false, skipBeforeRace = 0 } = {}) {
  const blobs = new Map<string, ArrayBuffer>();
  const records: Record<string, unknown>[] = [];
  const faults = { storage: false, beforeInsert: false, afterInsert: false };
  let uploads = 0;
  let releaseUploads: () => void;
  const arrivals = new Promise<void>(resolve => { releaseUploads = resolve; });
  function json(data: unknown, status = 200) {
    return Response.json(data, { status });
  }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method || 'GET';
    if (url.pathname.startsWith('/storage/')) {
      const path = decodeURIComponent(url.pathname.split('/gare-private/')[1]);
      if (method === 'GET') {
        const data = blobs.get(path);
        return data ? new Response(data) : json({ message: 'Originale assente' }, 404);
      }
      if (concurrentUploads && ++uploads > skipBeforeRace) {
        if (uploads === skipBeforeRace + 2) releaseUploads();
        await arrivals;
      }
      if (blobs.has(path)) return json({ message: 'Originale già acquisito' }, 409);
      blobs.set(path, init?.body as ArrayBuffer);
      if (faults.storage) {
        faults.storage = false;
        throw new TypeError('Connessione interrotta dopo lo storage');
      }
      return json({ Key: path });
    }
    if (method === 'POST') {
      if (faults.beforeInsert) {
        faults.beforeInsert = false;
        throw new TypeError('Connessione interrotta prima del record');
      }
      const row = { participation_id: null, lot_id: null, previous_id: null, ...JSON.parse(String(init?.body)) };
      row.id ??= `record-${records.length + 1}`;
      const duplicate = records.some(record => record.id === row.id || (
        url.pathname.endsWith('/gare_documents') && record.storage_path === row.storage_path
      ) || (
        row.previous_id ? record.previous_id === row.previous_id : url.pathname.endsWith('/gare_documents') &&
        record.tender_id === row.tender_id && record.category === row.category && record.version === row.version && record.sha256 === row.sha256
      ));
      if (duplicate) return json({ message: 'Versione già registrata', code: '23505' }, 409);
      records.push(row);
      if (faults.afterInsert) {
        faults.afterInsert = false;
        throw new TypeError('Connessione interrotta dopo il record');
      }
      return json(row, 201);
    }
    const matches = records.filter(row => [...url.searchParams].every(([field, filter]) => {
      if (filter.startsWith('eq.')) return String(row[field]) === filter.slice(3);
      if (filter === 'is.null') return row[field] == null;
      if (filter.startsWith('like.') && filter.endsWith('%')) return String(row[field]).startsWith(filter.slice(5,-1));
      return true;
    }));
    const [order, direction] = (url.searchParams.get('order') || '').split('.');
    if (order) matches.sort((a,b) => String(a[order]).localeCompare(String(b[order])) * (direction === 'desc' ? -1 : 1));
    if (new Headers(init?.headers).get('accept') === 'application/vnd.pgrst.object+json') return json(matches[0]);
    return json(matches.slice(0, Number(url.searchParams.get('limit') || matches.length)));
  };
  const api = () => new GareApi(createClient('http://127.0.0.1:59999', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `gare-test-${++sessionId}` },
    global: { fetch },
  }), companyId);
  return { api, blobs, faults, records };
}

describe('Recupero upload di Gare', () => {
  const file = () => uploadFile('originale sintetico');

  it('due sessioni acquisiscono gli stessi byte con un solo record e un solo blob', async () => {
    const { api, blobs, records } = setup({ concurrentUploads: true });
    const [first, second] = await Promise.all([api().upload(file(), document), api().upload(file(), document)]);
    expect(first.id).toBe(second.id);
    expect(records).toHaveLength(1);
    expect(blobs.size).toBe(1);
  });

  it('il retry da una nuova sessione riusa il blob rimasto senza metadati', async () => {
    const { api, blobs, faults, records } = setup();
    faults.beforeInsert = true;
    await expect(api().upload(file(), document)).rejects.toThrow(/riprova/i);
    expect(records).toHaveLength(0);
    const [path] = blobs.keys();
    const recovered = await api().upload(file(), document);
    expect(recovered.storage_path).toBe(path);
    expect(blobs.size).toBe(1);
  });

  it('recupera una risposta persa dopo lo Storage e mantiene gli stessi byte', async () => {
    const { api, blobs, faults } = setup();
    faults.storage = true;
    const recovered = await api().upload(file(), document);
    expect(blobs.size).toBe(1);
    expect(await (await api().blob(recovered)).text()).toBe('originale sintetico');
  });

  it('recupera una nuova versione dopo il commit e segnala metadati concorrenti', async () => {
    const { api, blobs, faults, records } = setup();
    const original = await api().upload(file(), document);
    const next = { ...document, previous_id: original.id, version: 2 };
    const nextFile = () => uploadFile('nuova versione');
    faults.afterInsert = true;
    const saved = await api().upload(nextFile(), next);
    expect((await api().upload(nextFile(), next)).id).toBe(saved.id);
    await expect(api().upload(nextFile(), { ...next, mandatory: true })).rejects.toThrow(/versione|concorren/i);
    expect(records).toHaveLength(2);
    expect(blobs.size).toBe(2);
  });

  it('rende idempotente la prima prova aziendale anche senza un indice per hash', async () => {
    const { api, blobs, records } = setup({ concurrentUploads: true });
    const scope = { evidence_id: 'synthetic-evidence', version: 1 };
    const [first, second] = await Promise.all([api().upload(file(), scope, 'evidenceFiles'), api().upload(file(), scope, 'evidenceFiles')]);
    expect(first.id).toBe(second.id);
    expect(records).toHaveLength(1);
    expect(blobs.size).toBe(1);
  });

  it.each([
    ['documents', document],
    ['evidenceFiles', { evidence_id:'synthetic-evidence', version:1 }],
  ] as const)('il file che perde una nuova versione concorrente resta recuperabile in %s', async (table, scope) => {
    const { api, blobs, records } = setup({ concurrentUploads:true, skipBeforeRace:1 });
    const original = await api().upload(file(), scope, table);
    const update = { ...scope, previous_id:original.id, version:2 };
    const results = await Promise.allSettled([
      api().upload(uploadFile('prima candidata'), update, table),
      api().upload(uploadFile('seconda candidata'), update, table),
    ]);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled','rejected']);
    expect(results.find(r => r.status === 'rejected')?.reason).toMatchObject({ message:expect.stringMatching(/versione corrente/i) });
    expect(records).toHaveLength(2);
    const winner = results.find(r => r.status === 'fulfilled')!.value;
    const winningBytes = await (await api().blob(winner)).text();
    const otherBytes = winningBytes === 'prima candidata' ? 'seconda candidata' : 'prima candidata';
    const pending = [...blobs.keys()].find(path => !records.some(row => row.storage_path === path));
    expect(pending).toBeDefined();
    const recovered = await api().upload(uploadFile(otherBytes), { ...update, previous_id:winner.id, version:3 }, table);
    expect(recovered.storage_path).toBe(pending);
    expect(await (await api().blob(recovered)).text()).toBe(otherBytes);
    expect(records).toHaveLength(3);
    expect(blobs.size).toBe(3);
    expect([...blobs.keys()].every(path => records.some(row => row.storage_path === path))).toBe(true);
  });

  it('recupera il file rimasto senza metadati quando un altro utente ha già salvato la versione', async () => {
    const { api, blobs, faults, records } = setup();
    const original = await api().upload(file(), document);
    const next = { ...document, previous_id:original.id, version:2 };
    faults.beforeInsert = true;
    await expect(api().upload(uploadFile('nuovo originale'), next)).rejects.toThrow(/riprova/i);
    const winner = await api().upload(uploadFile('altro originale'), next);
    await expect(api().upload(uploadFile('nuovo originale'), next)).rejects.toThrow(/versione corrente/i);
    const version = await api().upload(uploadFile('nuovo originale'), { ...next, previous_id:winner.id, version:3 });
    expect(await (await api().blob(version)).text()).toBe('nuovo originale');
    expect(records).toHaveLength(3);
    expect(blobs.size).toBe(3);
  });

  it('conserva gli stessi byte in famiglie distinte quando cambiano gara o categoria', async () => {
    const { api, blobs } = setup();
    const saves = await Promise.all([
      api().upload(file(), document),
      api().upload(file(), { ...document, tender_id:'second-synthetic-tender' }),
      api().upload(file(), { ...document, category:'amministrativa', participation_id:'synthetic-participation' }),
    ]);
    expect(new Set(saves.map(row => row.id)).size).toBe(3);
    expect(new Set(saves.map(row => row.storage_path)).size).toBe(3);
    expect(blobs.size).toBe(3);
  });

  it('salva di nuovo i byte storici in una nuova versione e conserva l’originale', async () => {
    const { api, blobs } = setup();
    const first = await api().upload(file(), document);
    const second = await api().upload(uploadFile('variante'), { ...document, previous_id:first.id, version:2 });
    const third = await api().upload(file(), { ...document, previous_id:second.id, version:3 });
    expect(first.sha256).toBe(third.sha256);
    expect(first.storage_path).not.toBe(third.storage_path);
    expect(await (await api().blob(first)).text()).toBe(await (await api().blob(third)).text());
    expect(blobs.size).toBe(3);
  });
});
