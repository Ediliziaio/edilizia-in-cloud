/**
 * Il menu del commercialista dentro l'azienda di un cliente: prima quello che gli serve (documenti, IVA,
 * contabilità, banca), poi i cantieri e le persone. Le voci nascono da quelle del gestionale, così
 * permessi e piano restano gli stessi: qui si decide solo l'ordine e la scheda che si apre.
 */
import { Archive, BookOpenCheck, Calculator, FileDown, FileText, Landmark, PieChart, ReceiptText, Scale, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import { macroAreas, type MacroArea, type NavItem } from "@/lib/sidebarConfig";

const tutte = macroAreas.flatMap((a) => a.items);
function voce(base: string, cambi: { title?: string; query?: string; icon?: LucideIcon } = {}): NavItem {
  const origine = tutte.find((v) => v.url === base);
  if (!origine) throw new Error(`Voce del menu assente: ${base}`);
  return { ...origine, title: cambi.title ?? origine.title, icon: cambi.icon ?? origine.icon, url: cambi.query ? `${base}?${cambi.query}` : base, groupLabel: undefined };
}
const area = (id: string, title: string, icon: LucideIcon, items: NavItem[]): MacroArea => ({ id, title, icon, items });

/** `generale`: con la contabilità in casa i registri e la liquidazione stanno lì, altrimenti in Fatture → Fiscalità. */
export function areeCommercialista(generale: boolean): MacroArea[] {
  const doc = "/azienda/documenti", cont = "/azienda/contabilita-generale";
  return [
    area("studio_documenti", "Documenti", FileText, [
      voce(doc, { title: "Fatture emesse" }),
      voce(`${doc}/fatture-ricevute`, { title: "Fatture ricevute", icon: FileDown }),
      voce(doc, { title: "Cassetto SDI", query: "tab=sdi", icon: Archive }),
      voce(doc, { title: "Registro incassi", query: "tab=incassi", icon: Wallet }),
    ]),
    area("studio_fiscalita", "Fiscalità", ReceiptText, [
      generale ? voce(cont, { title: "Registri IVA", query: "vista=iva&iva=registri", icon: ReceiptText }) : voce(doc, { title: "Registri IVA", query: "tab=fiscalita&sezione=iva", icon: ReceiptText }),
      generale ? voce(cont, { title: "Liquidazione IVA e F24", query: "vista=iva&iva=liquidazione", icon: Calculator }) : voce(doc, { title: "Liquidazione IVA e F24", query: "tab=fiscalita&sezione=contabilita", icon: Calculator }),
      voce(doc, { title: "Ritenute di garanzia", query: "tab=fiscalita&sezione=ritenute", icon: ShieldCheck }),
      voce(doc, { title: "Archivio fiscale", query: "tab=fiscalita&sezione=archivio", icon: Archive }),
    ]),
    area("studio_contabilita", "Contabilità", BookOpenCheck, [
      voce("/azienda/prima-nota"),
      voce(cont),
      ...(generale ? [voce(cont, { title: "Bilancio", query: "vista=bilancio", icon: Scale })] : []),
    ]),
    area("studio_banca", "Banca e scadenze", Landmark, [voce("/azienda/tesoreria"), voce("/azienda/scadenzario"), voce("/azienda/previsionale")]),
    area("studio_controllo", "Controllo", PieChart, [voce("/azienda/controllo-gestione"), voce("/azienda/costi")]),
    ...macroAreas.filter((a) => a.id === "area_cantieri" || a.id === "area_persone"),
  ];
}

/** Fra tutte le voci ne resta accesa una: la più precisa per l'indirizzo aperto (scheda compresa). */
export function voceCommercialistaAccesa(aree: MacroArea[], pathname: string, search: string): { area: string; url: string } | null {
  const correnti = new URLSearchParams(search);
  let migliore: { area: string; url: string } | null = null, punti = -1;
  for (const a of aree) for (const { url } of a.items) {
    const [path, query = ""] = url.split("?", 2), chiesti = [...new URLSearchParams(query)];
    if (pathname !== path && !(chiesti.length === 0 && pathname.startsWith(`${path}/`))) continue;
    if (!chiesti.every(([k, v]) => correnti.get(k) === v)) continue;
    const p = path.length * 10 + chiesti.length;
    if (p > punti) { punti = p; migliore = { area: a.id, url }; }
  }
  return migliore;
}
