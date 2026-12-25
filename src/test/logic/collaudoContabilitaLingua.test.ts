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

const keys = [
  'La quota IVA di una fattura non è determinabile dai dati disponibili. Apri il documento e controlla aliquote e ripartizione tra ordini.',
  'La valorizzazione o le quantità di una ricezione richiedono verifica. Apri la fattura e controlla il collegamento alla bolla e le quantità.',
  'Apri fattura {numero}',
  'Apri fattura ricevuta',
  'Non è stato possibile verificare le commesse collegate. Ricarica la pagina prima di aggiungerne una.',
  'Questa fattura è collegata a più commesse senza una ripartizione completa. Verifica le quote: i totali delle commesse potrebbero essere duplicati.',
  'Per attribuire questa fattura a più commesse serve una ripartizione degli importi; qui puoi collegare una sola commessa.',
  'Scrivi un importo valido, per esempio 1.234,50.',
];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
describe('traduzioni delle verifiche contabili', () => {
  it.each(Object.entries({ en, de, es, esAR, esPE, fr, ro, sq, arEG, arMA }))('%s traduce testi e conserva segnaposto', (_language, dictionary) => {
    for (const key of keys) {
      expect(dictionary[key], key).toBeTruthy();
      expect(dictionary[key], key).not.toBe(key);
      expect(placeholders(dictionary[key]), key).toEqual(placeholders(key));
    }
  });
});
