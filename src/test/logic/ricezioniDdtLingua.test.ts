import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '@/lib/campo/lingua/dizionari/en?dizionario';
import de from '@/lib/campo/lingua/dizionari/de?dizionario';
import es from '@/lib/campo/lingua/dizionari/es?dizionario';
import esAR from '@/lib/campo/lingua/dizionari/esAR?dizionario';
import esPE from '@/lib/campo/lingua/dizionari/esPE?dizionario';
import fr from '@/lib/campo/lingua/dizionari/fr?dizionario';
import ro from '@/lib/campo/lingua/dizionari/ro?dizionario';
import sq from '@/lib/campo/lingua/dizionari/sq?dizionario';
import arEG from '@/lib/campo/lingua/dizionari/arEG?dizionario';
import arMA from '@/lib/campo/lingua/dizionari/arMA?dizionario';

const source = [
  'src/components/warehouse/CollegaRicezioneDdt.tsx',
  'src/components/fatturazione/CollegaRicezioneAutonomaFattura.tsx',
].map((path) => readFileSync(path, 'utf8')).join('\n');
const keys = [...new Set([...source.matchAll(/\bt\("([^"\n]+)"/g)].map((m) => m[1]))];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
describe('traduzioni collegamento ricezioni', () => {
  it.each(Object.entries({ en, de, es, esAR, esPE, fr, ro, sq, arEG, arMA }))('%s copre testi e segnaposto', (_language, dictionary) => {
    expect(keys.length).toBeGreaterThanOrEqual(34);
    for (const key of keys) {
      expect(dictionary[key], key).toBeTruthy();
      expect(placeholders(dictionary[key]), key).toEqual(placeholders(key));
    }
  });
});
