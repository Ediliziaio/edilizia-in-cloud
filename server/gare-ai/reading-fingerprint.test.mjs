import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { extractDocuments, READER_REVISION } from './extract.mjs';
import { readingFingerprint } from './reading-fingerprint.mjs';

const source = { id: 'a', sha256: 'original' };
const firstPage = { page: 1, section: 'Pagina 1', text: 'Prima pagina del disciplinare' };
const secondPage = { page: 2, section: 'Pagina 2', text: 'Ulteriore requisito per la domanda' };
const partial = {
  document_id: source.id,
  sha256: source.sha256,
  pages: [firstPage],
  coverage: { status: 'partial', partial: true, reader_revision: READER_REVISION, total_pages: 2 },
};
const complete = {
  ...partial, pages: [firstPage, secondPage],
  coverage: { ...partial.coverage, status: 'complete', partial: false },
};

test('L’impronta distingue la lettura parziale, lo stato, la revisione del lettore e l’ordine delle pagine', () => {
  const hash = readingFingerprint([source], [complete]);
  assert.notEqual(hash, readingFingerprint([source], [partial]));
  assert.notEqual(hash, readingFingerprint([source], [{ ...complete, coverage: partial.coverage }]));
  assert.notEqual(hash, readingFingerprint([source], [{
    ...complete, coverage: { ...complete.coverage, reader_revision: READER_REVISION + 1 },
  }]));
  assert.notEqual(hash, readingFingerprint([source], [{ ...complete, pages: [secondPage, firstPage] }]));
  assert.notEqual(hash, readingFingerprint([source], [{
    ...complete, pages: [{ ...firstPage, text: firstPage.text + '.' }, secondPage],
  }]));
  assert.notEqual(hash, readingFingerprint([source], [{
    ...complete, pages: [{ ...firstPage, section: 'Sezione diversa' }, secondPage],
  }]));
});

test('Impronte identiche per la stessa lettura con ordine delle fonti e metadati di salvataggio diversi', () => {
  const other = { id: 'b', sha256: 'other' };
  const otherReading = { ...complete, document_id: other.id, sha256: other.sha256 };
  const unchanged = {
    ...complete,
    warnings: ['Programma aggiornato'],
    coverage: { ...complete.coverage, updated_at: '2026-11-28T08:00:00Z' },
  };
  assert.equal(
    readingFingerprint([source, other], [complete, otherReading]),
    readingFingerprint([other, source], [otherReading, unchanged]),
  );
  assert.equal(
    readingFingerprint([source], [{ ...complete, sha256: 'historical' }]),
    readingFingerprint([source], []),
  );
});

test('L’estrazione conserva l’impronta delle righe effettivamente usate, anche se cambia la cache', async () => {
  const original = Buffer.from('Termine di presentazione della domanda: 12 dicembre 2026.');
  const document = {
    ...source, version: 1, name: 'disciplinare.txt', storage_path: 'fixture/disciplinare.txt',
    sha256: createHash('sha256').update(original).digest('hex'),
  };
  let cache;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: cache, error: null }),
  };
  const context = {
    companyId: 'azienda-sintetica',
    client: {
      from: () => query,
      storage: { from: () => ({ download: async () => ({ data: new Blob([original]), error: null }) }) },
    },
  };
  const options = {
    fingerprintReading: true,
    async saveReading(row) { cache = structuredClone(row); },
  };

  const extracted = await extractDocuments(context, [document], randomUUID(), options);
  assert.equal(extracted.coverage[0].status, 'complete');
  assert.equal(extracted.reading_hash, readingFingerprint([document], [cache]));
  const reused = await extractDocuments(context, [document], randomUUID(), options);
  assert.equal(reused.reading_hash, extracted.reading_hash);

  cache = { ...cache, pages: [...cache.pages, secondPage] };
  assert.notEqual(extracted.reading_hash, readingFingerprint([document], [cache]));
});
