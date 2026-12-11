import { createHash } from 'node:crypto';

// Match the selected source versions and preserve the order of their text segments.
export function readingFingerprint(sources, readings) {
  const byDocument = new Map(readings.map(row => [row.document_id, row]));
  const hash = createHash('sha256').update('gare-readings-v1\n');
  for (const source of [...sources].sort((a, b) => a.id.localeCompare(b.id))) {
    const cached = byDocument.get(source.id);
    const reading = cached?.sha256 === source.sha256 ? cached : undefined;
    const coverage = reading?.coverage;
    hash.update(JSON.stringify([
      source.id, source.sha256, Boolean(reading),
      coverage?.reader_revision ?? null, coverage?.status ?? null,
      coverage?.partial ?? null, coverage?.total_pages ?? null,
    ])).update('\n');
    for (const page of reading?.pages ?? []) {
      hash.update(JSON.stringify([page.page ?? null, page.section ?? null, page.text])).update('\n');
    }
  }
  return hash.digest('hex');
}
