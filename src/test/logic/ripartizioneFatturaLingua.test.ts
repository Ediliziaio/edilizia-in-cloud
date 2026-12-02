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
  "Ripartisci l'incasso tra le commesse",
  "Importo assegnato",
  "Ripartizione dell'incasso non disponibile.",
  "Verifica le quote della fattura prima di registrare l'incasso.",
  "Un incasso parziale riguarda una fattura condivisa: non è possibile stabilire quanto spetti a questa commessa. I totali non sono disponibili.",
  "Un incasso di una fattura condivisa non è attribuibile con certezza a questa commessa. I totali non sono disponibili.",
  "Questo è un bonifico parlante.",
  "Confermo la ritenuta e le commissioni indicate nella contabile bancaria.",
  "L'effetto sarà annullato e la fattura tornerà da incassare.",
  "La ripartizione automatica di questo movimento tra più commesse non è disponibile.",
  "Nessun importo è attribuito alle commesse.",
  "Confermo che nessun importo della fattura sarà attribuito alle commesse. I riferimenti fiscali non cambiano.",
  "I totali degli incassi non sono disponibili: verifica la ripartizione delle fatture tra le commesse.",
  "Le quote di alcune fatture sono da verificare. Apri i documenti per ripartire gli importi tra le commesse.",
  "Verifica prima la ripartizione tra le commesse.",
  "Nessuna fattura intera della commessa da collegare. Verifica le ripartizioni delle fatture condivise.",
  "Fatture non disponibili. Riprova.",
  "Non riesco a verificare le fatture già collegate. Apri Fatturazione e controlla le ripartizioni prima di creare una fattura.",
  "Aggiungi una commessa e inserisci la sua quota.",
  "Attribuisci il totale della fattura alle commesse, senza modificare i riferimenti fiscali.",
  "Attribuito {attribuito} su {totale}",
  "Attribuito {attribuito} · Da attribuire {residuo}",
  "Commessa principale",
  "Commessa senza nome",
  "Gestisci ripartizione",
  "Inserisci gli importi IVA inclusa. Puoi lasciare una parte non attribuita; i riferimenti fiscali rimangono invariati.",
  "Inserisci importi positivi con al massimo due decimali, senza superare il totale.",
  "Inserisci un totale positivo nella fattura prima di ripartirla.",
  "Questa fattura ha più commesse di riferimento, ma nessuna ripartizione economica confermata. Verifica gli importi.",
  "Quota commessa {n}",
  "Ricerca commesse in corso...",
  "Ricerca delle commesse non disponibile. Riprova.",
  "Rimuovi commessa {n}",
  "Ripartisci la fattura tra commesse",
  "Ripartizione economica",
  "Ripartizione economica della fattura",
  "Ripartizione non disponibile. Riprova.",
  "Ripartizione non salvata. Potrebbe essere cambiata: chiudi, ricarica e riprova.",
  "Salva prima le modifiche alla fattura.",
  "Salva ripartizione",
  "Impossibile leggere i riferimenti alle commesse. Riprova."
];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
describe('traduzioni ripartizione fattura', () => {
  it.each(Object.entries({ en, de, es, esAR, esPE, fr, ro, sq, arEG, arMA }))('%s traduce e conserva i segnaposto', (_language, dictionary) => {
    for (const key of keys) { expect(dictionary[key], key).toBeTruthy(); expect(dictionary[key], key).not.toBe(key); expect(placeholders(dictionary[key]), key).toEqual(placeholders(key)); }
  });
});
