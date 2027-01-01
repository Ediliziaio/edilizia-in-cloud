import "@testing-library/jest-dom";
import { configure } from "@testing-library/dom";
import { afterAll, beforeEach } from "vitest";
import { svuotaTutteLeMemorie } from "@/lib/memorieDaSvuotare";

// Il client dell'app nei test non parla MAI col database vero. Prima era `??=`: in CI (senza .env) andava
// su 127.0.0.1, ma sul Mac Vite carica il .env e ogni componente non simulato interrogava la produzione
// con id finti («c1», «operazione-globale», «r1»): centinaia di 400/401 al giorno nei registri (08/12/2026).
// Le sonde dal vivo volute (superficieAnon, ivaCodici, attoreStorico…) leggono process.env e restano come sono.
// Per puntare il client dell'app al database vero, apposta: EIC_TEST_DB_VERO=1.
if (process.env.EIC_TEST_DB_VERO !== "1") {
  import.meta.env.VITE_SUPABASE_URL = "http://127.0.0.1:54321";
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
}

// Un secondo (il valore di serie) non basta su un computer carico: cadeva ogni volta una prova diversa. Chi trova subito non aspetta.
configure({ asyncUtilTimeout: 4000 });

// Chiudendosi, una finestra Radix restituisce il fuoco con un setTimeout a zero. Se la prova finisce in quell'istante il timer
// scatta a jsdom già smontato e fa fallire tutto il gruppo con ogni prova verde («parameter 1 is not of type 'Event'»).
// Si lascia passare un giro di timer veri, anche dove la prova usa quelli finti.
const attesaVera = globalThis.setTimeout;
afterAll(() => new Promise<void>((fatto) => { attesaVera(fatto, 0); }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testStorage = (() => {
  const values = new Map<string, string>();

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => {
      values.clear();
    },
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    get length() {
      return values.size;
    },
  } satisfies Storage;
})();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: testStorage,
});

if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null as MediaQueryList["onchange"],
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Le memorie del PDF vero (link firmati, immagini, miniature, archivio): ogni test parte senza (07/11/2026).
beforeEach(() => { svuotaTutteLeMemorie(); });

// Nell'app il pannello di destra dei preventivatori mostra di serie il PDF vero (07/11/2026). jsdom non sa
// disegnare un PDF: le prove partono dall'anteprima veloce, che è quella che controllano. Chi prova la scelta
// di serie lo toglie (guscioPdfVeroDiSerie.test.tsx).
(globalThis as typeof globalThis & { __anteprimaDiSerie?: string }).__anteprimaDiSerie = "veloce";
