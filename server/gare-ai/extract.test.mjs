import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { extractDocuments, READER_REVISION, reusableReading } from './extract.mjs';
import { execFile } from './runtime.mjs';

const exec = promisify(execFile);
const fixture = new URL('./fixtures/word-with-raster-text.docx', import.meta.url);
const rasterText = /REQUISITO RASTERIZZATO/i;
const sourceHash = bytes => createHash('sha256').update(bytes).digest('hex');

function wordReading(source) {
  const document = {
    id: randomUUID(), version: 2, name: 'allegato.docx', storage_path: 'fixture/allegato.docx',
    sha256: sourceHash(source),
  };
  let cache = {
    pages: [{ page: null, text: 'Lettura obsoleta', method: 'testo DOCX' }],
    coverage: { reader_revision: READER_REVISION - 1, status: 'complete', partial: false },
  };
  const savedStatuses = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: cache }),
  };
  const context = {
    companyId: 'collaudo-word',
    client: {
      from: () => query,
      storage: { from: () => ({ download: async () => ({ data: new Blob([source]) }) }) },
    },
  };
  const run = options => extractDocuments(context, [document], randomUUID(), {
    ...options,
    async saveReading(row) {
      cache = structuredClone(row);
      savedStatuses.push(row.coverage.status);
    },
  });
  return { document, run, cache: () => cache, savedStatuses };
}

async function wordToolsAvailable(t) {
  try {
    await Promise.all([
      exec('soffice', ['--version']),
      exec('pdfinfo', ['-v']),
      exec('pdftotext', ['-v']),
      ...(process.platform === 'darwin' ? [exec('/usr/bin/swiftc', ['--version'])] : [
        exec('pdftoppm', ['-v']),
        exec('tesseract', ['--list-langs']).then(({ stdout }) => {
          if (!/^ita$/m.test(stdout) || !/^eng$/m.test(stdout)) throw Error('Lingue OCR non disponibili');
        }),
      ]),
    ]);
  } catch {
    t.skip('Il collaudo OCR richiede LibreOffice, Poppler e Apple Vision o Tesseract con le lingue del lettore.');
    return false;
  }
  return true;
}

test('acquisisce il testo rasterizzato anche con testo selezionabile e riprende dalle pagine salvate', async t => {
  if (!(await wordToolsAvailable(t))) return;
  const source = await readFile(fixture);
  const { document, run, cache } = wordReading(source);
  const controller = new AbortController();
  await assert.rejects(run({
    signal: controller.signal,
    progress: async (_percent, message) => { if (message.includes('pagina 2/2')) controller.abort(); },
  }), /annullata|aborted/i);

  const interrupted = cache();
  assert.equal(interrupted.coverage.status, 'interrupted');
  assert.deepEqual(interrupted.coverage.completed_pages, [1]);
  assert.deepEqual(interrupted.coverage.unread_pages, [2]);
  assert.match(interrupted.pages[0].text, /Prima pagina con testo selezionabile/);
  assert.match(interrupted.pages[1].text, rasterText);

  const resumed = await run();
  assert.equal(resumed.vision_pages, 1);
  assert.deepEqual(resumed.pages.slice(0, 2), interrupted.pages);
  assert.deepEqual(resumed.pages.map(segment => segment.page), [1, 1, 2, 2]);
  assert.match(resumed.pages[2].text, /Seconda pagina con un ulteriore paragrafo/);
  assert.match(resumed.pages[3].text, rasterText);
  assert.ok(resumed.pages.every(segment => segment.document_id === document.id && segment.version === document.version));
  assert.equal(cache().sha256, document.sha256);
  assert.equal(sourceHash(source), document.sha256);
  assert.deepEqual(resumed.coverage[0].completed_pages, [1, 2]);
  assert.equal(resumed.coverage[0].needs_visual_review, true);
  assert.equal(reusableReading(cache()), true);
});

test('conserva il testo disponibile e segnala copertura parziale se la copia visiva è bloccata', async () => {
  const archive = await JSZip.loadAsync(await readFile(fixture));
  const body = await archive.file('word/document.xml').async('string');
  const blocked = body.replace('<w:body>', '<w:body><w:p><w:fldSimple w:instr="INCLUDEPICTURE"/></w:p>');
  archive.file('word/document.xml', blocked);
  const { run, cache } = wordReading(await archive.generateAsync({ type: 'nodebuffer' }));

  const result = await run();
  assert.match(result.pages.map(page => page.text).join('\n'), /Prima pagina con testo selezionabile/);
  assert.equal(result.coverage[0].status, 'partial');
  assert.equal(result.coverage[0].needs_visual_review, true);
  assert.equal(reusableReading(cache()), false);
  assert.match(result.warnings.join('\n'), /Conversione.*non riuscita/);

  archive.file('word/document.xml', blocked.replace(/<w:t\b[^>]*>[\s\S]*?<\/w:t>/g, ''));
  const visualOnly = await wordReading(await archive.generateAsync({ type: 'nodebuffer' })).run();
  assert.equal(visualOnly.pages.length, 0);
  assert.equal(visualOnly.coverage[0].status, 'partial');
  assert.equal(visualOnly.coverage[0].needs_visual_review, true);
});

test('conserva i paragrafi Word se un programma PDF manca dopo il rendering e li sostituisce al ripristino', async t => {
  if (!(await wordToolsAvailable(t))) return;
  const { document, run, cache, savedStatuses } = wordReading(await readFile(fixture));
  const folder = await mkdtemp(join(tmpdir(), 'gare-word-tools-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const originalPath = process.env.PATH;

  for (const [tool, input] of [['pdfinfo', '$1'], ['pdftotext', '$4']]) {
    const replacement = join(folder, tool);
    await writeFile(replacement, `#!/bin/sh
test "$(head -c 5 "${input}")" = "%PDF-" || exit 2
echo "${tool} indisponibile dopo la conversione" >&2
exit 127
`, { mode: 0o700 });
    let partial;
    try {
      process.env.PATH = [folder, originalPath].join(delimiter);
      partial = await run();
    } finally {
      process.env.PATH = originalPath;
      await rm(replacement);
    }
    assert.match(partial.warnings.join('\n'), new RegExp(`${tool} indisponibile dopo la conversione`));
    assert.deepEqual(partial.pages.map(segment => segment.page), [null, null]);
    assert.match(partial.pages[0].text, /Prima pagina con testo selezionabile/);
    assert.match(partial.pages[1].text, /Seconda pagina con un ulteriore paragrafo/);
    assert.equal(partial.coverage[0].status, 'partial');
    assert.equal(partial.coverage[0].needs_visual_review, true);
    assert.equal(reusableReading(cache()), false);
  }
  assert.ok(!savedStatuses.includes('complete'));

  const recovered = await run();
  assert.equal(recovered.coverage[0].status, 'complete');
  assert.deepEqual(recovered.pages.map(segment => segment.page), [1, 1, 2, 2]);
  assert.match(recovered.pages[1].text, rasterText);
  assert.equal(cache().sha256, document.sha256);
});
