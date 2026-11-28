import type { Destinazione } from "./modello.ts";

/** Dotazioni indicative del progetto preliminare per tipo e superficie del locale. */
export function dotazioneCei(dest: Destinazione, mq: number): { prese: number; luci: number } {
  switch (dest) {
    case "soggiorno": case "camera": case "studio":
      return mq <= 8 ? { prese: 2, luci: 1 } : mq <= 12 ? { prese: 3, luci: 1 } : mq <= 20 ? { prese: 4, luci: 2 } : { prese: 5, luci: 2 };
    case "cucina": return { prese: 5, luci: 2 };
    case "bagno": return { prese: 2, luci: 2 };
    case "lavanderia": return { prese: 3, luci: 1 };
    case "ingresso": case "disimpegno": case "corridoio": return { prese: 1, luci: mq > 6 ? 2 : 1 };
    case "ripostiglio": case "cantina": return { prese: 0, luci: 1 };
    case "garage": return { prese: 2, luci: 1 };
    case "balcone": case "terrazzo": return mq > 10 ? { prese: 1, luci: 1 } : { prese: 0, luci: 1 };
    case "giardino": return { prese: 1, luci: 2 };
    default: return { prese: 1, luci: 1 };
  }
}
