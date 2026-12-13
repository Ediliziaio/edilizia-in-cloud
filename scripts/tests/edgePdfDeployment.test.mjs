import assert from 'node:assert/strict';
import {test} from 'node:test';
import {funzioniDaRipubblicare} from '../funzioni-da-ripubblicare.mjs';

test('shared compact PDF changes redeploy import-map and transitive consumers',()=>{
  const lib=funzioniDaRipubblicare(['supabase/functions/_shared/vendor/pdf/pdfLib.mjs']);
  for(const name of ['firma-odv-webhook','genera-verbale-sal-sub','variante-commessa','ddt-documenti-processa'])assert.ok(lib.includes(name),name);
  const fonts=funzioniDaRipubblicare(['supabase/functions/_shared/vendor/pdf/pdfFonts.mjs']);
  assert.ok(fonts.includes('genera-pos'));
  assert.ok(fonts.includes('genera-verbale-sal-sub'));
  assert.ok(!fonts.includes('firma-odv-webhook'),'unrelated signing handler does not use pdfmake fonts');
  const worker=funzioniDaRipubblicare(['supabase/functions/_shared/vendor/pdf/pdfjs/pdf.worker.mjs']);
  assert.ok(worker.includes('ddt-documenti-processa'));
  assert.ok(worker.includes('genera-pos'));
});
