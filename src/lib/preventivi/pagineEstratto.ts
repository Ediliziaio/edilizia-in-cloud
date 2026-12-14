import { estrattiSerramenti } from "./estrattiSettore";
import {
  resolveEdileSectionPage,
  type SectionDestinationDocument,
} from "@/components/preventivi/pdf/sectionDestinations";
export async function proposteEstratto(doc: SectionDestinationDocument) {
  const sr = await estrattiSerramenti(doc);
  if (sr) return sr;
  const capitoli = [
    "cover",
    "comeFunziona",
    "compreso",
    "investimento",
    "progetto",
    "percorso",
    "piano",
    "tempi",
    "chiusura",
    "chiSiamo",
    "lavori",
    "foto",
    "garanzie",
    "protezione",
    "controlli",
    "documenti",
    "diario",
    "domande",
  ];
  const pagine = await Promise.all(
    capitoli.map((c) => resolveEdileSectionPage(doc, c)),
  );
  function scegli(n: number) {
    return [
      ...new Set([
        1,
        ...pagine.slice(0, n).filter((v): v is number => v !== null),
      ]),
    ].sort((a, b) => a - b);
  }
  return {
    rapida: scegli(4),
    commerciale: scegli(9),
    premium: scegli(capitoli.length),
  };
}
