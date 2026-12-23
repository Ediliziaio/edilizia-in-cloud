/** Da dove si parte creando una dashboard (23/12/2026): cinque già pronte, o vuota. */
import { Banknote, HardHat, Headphones, LayoutDashboard, LayoutGrid, TrendingUp, type LucideIcon } from "lucide-react";
import { aggiungiNumero, aggiungiRiquadro, chiaveNumero, type Blocco } from "@/lib/cruscotto/blocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";
import { TINTE, type Tinta } from "@/lib/cruscotto/tinte";

export interface Modello {
  id: string;
  nome: string;
  /** Cosa c'è dentro, in una riga. */
  cosa: string;
  icona: LucideIcon;
  tinta: Tinta;
  /** «area:numero» e «area:riquadro», nell'ordine in cui si vedono. */
  numeri: readonly string[];
  riquadri: readonly string[];
}

export const MODELLI: readonly Modello[] = [
  {
    id: "titolare", nome: "Titolare", cosa: "Soldi, vendite e cantieri insieme", icona: LayoutGrid, tinta: "acqua",
    numeri: ["economico:acquisito", "economico:incassato", "economico:scaduto", "economico:margine", "marketing:lead", "marketing:contratti", "operativo:lavori", "operativo:ritardi"],
    riquadri: ["economico:soldi", "economico:da-guardare", "marketing:percorso", "operativo:commesse"],
  },
  {
    id: "soldi", nome: "Soldi", cosa: "Incassi, pagamenti e scaduto", icona: Banknote, tinta: "oro",
    numeri: ["economico:incassato", "economico:scaduto", "economico:entrate-30", "economico:uscite-30", "economico:saldo-30", "economico:uscite-scadute", "economico:fatturato"],
    riquadri: ["economico:soldi", "economico:scaduto", "economico:andamento", "economico:pareggio", "economico:margini"],
  },
  {
    id: "cantieri", nome: "Cantieri", cosa: "Lavori, ritardi e margini", icona: HardHat, tinta: "arancio",
    numeri: ["operativo:lavori", "operativo:consegne", "operativo:appuntamenti", "operativo:ritardi", "operativo:approvazioni", "operativo:ordini-ritardo", "operativo:assistenze"],
    riquadri: ["operativo:programma", "operativo:da-fare", "operativo:commesse", "economico:margini"],
  },
  {
    id: "commerciale", nome: "Commerciale", cosa: "Lead, opportunità e contratti", icona: TrendingUp, tinta: "cielo",
    numeri: ["marketing:lead", "marketing:appuntamenti", "marketing:contratti", "marketing:opportunita", "marketing:valore-contratti", "marketing:valore-aperte", "marketing:preventivi", "marketing:da-contattare"],
    riquadri: ["marketing:percorso", "marketing:da-fare", "marketing:canali", "marketing:fasi", "marketing:persone"],
  },
  {
    id: "telefonate", nome: "Telefonate", cosa: "Chiamate, appuntamenti e operatori", icona: Headphones, tinta: "blu",
    numeri: ["call-center:chiamate", "call-center:raggiunti", "call-center:appuntamenti", "call-center:presenti", "call-center:da-chiamare", "call-center:prima-chiamata"],
    riquadri: ["call-center:coda", "call-center:percorso", "call-center:appuntamenti", "call-center:operatori", "marketing:canali"],
  },
  { id: "vuota", nome: "Vuota", cosa: "Scegli tu cosa metterci", icona: LayoutDashboard, tinta: "blu", numeri: [], riquadri: [] },
];

const divisa = (chiave: string) => chiave.split(":") as [IdScheda, string];

/** I blocchi di un modello, senza quelli delle aree che chi crea non può vedere. */
export function blocchiDelModello(m: Modello, aree: ReadonlySet<IdScheda>): Blocco[] {
  let blocchi: Blocco[] = [];
  for (const chiave of m.numeri) {
    const [area, numero] = divisa(chiave);
    if (aree.has(area)) blocchi = aggiungiNumero(blocchi, { id: chiaveNumero(area, numero), area, numero });
  }
  for (const chiave of m.riquadri) {
    const [area, riquadro] = divisa(chiave);
    if (aree.has(area)) blocchi = aggiungiRiquadro(blocchi, area, riquadro);
  }
  return blocchi;
}
/** Un modello si propone a chi vede la sua area principale, quella del primo numero: senza, ne resterebbe un pezzo. */
export const modelliPer = (aree: ReadonlySet<IdScheda>) => MODELLI.filter((m) => m.numeri.length === 0 || aree.has(divisa(m.numeri[0])[0]));

/** Il colore di una dashboard creata sta nella colonna dell'icona. */
export const iconaTinta = (tinta: Tinta) => `tinta:${tinta}`;
export function tintaDashboard(icon: string | null | undefined): Tinta {
  const nome = icon?.startsWith("tinta:") ? icon.slice(6) : "";
  return (TINTE as readonly string[]).includes(nome) ? (nome as Tinta) : "blu";
}
