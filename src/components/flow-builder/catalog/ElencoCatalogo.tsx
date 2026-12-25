import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CatalogItem } from "@/lib/flow-node-catalog";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { CatalogItemRow } from "./CatalogItemRow";
import { matchesCatalog } from "./catalogSearch";
import { PAROLE_SIMILI, nomeVoce } from "./nomiPassi";

export type Gruppo = { nome: string; voci: CatalogItem[] };
const PAROLE_VUOTE = new Set(["a", "di", "da", "in", "un", "una", "uno", "il", "lo", "la", "i", "gli", "le", "del", "della", "per", "con", "e"]);

/** L'elenco delle voci: i più usati davanti, poi per scopo. Cercando, prima chi ha la parola nel nome. */
export function ElencoCatalogo({ gruppi, piuUsati, memoria, search, onSelect, onDragStart }: {
  gruppi: Gruppo[];
  /** Id proposti in cima; quelli scelti di recente su questo computer passano davanti. */
  piuUsati: string[];
  memoria: string;
  search: string;
  onSelect: (item: CatalogItem) => void;
  onDragStart: (item: CatalogItem) => void;
}) {
  const t = useT();
  const [aperti, setAperti] = useState<Set<string>>(new Set());
  const [recenti] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(memoria) || "[]").slice(0, 3); } catch { return []; }
  });
  const tutte = useMemo(() => gruppi.flatMap((g) => g.voci), [gruppi]);
  const davanti = useMemo(() => [...new Set([...recenti, ...piuUsati])].map((id) => tutte.find((v) => v.id === id)).filter((v): v is CatalogItem => !!v).slice(0, 6), [recenti, piuUsati, tutte]);
  const cerca = search.trim().split(/\s+/).filter((p) => !PAROLE_VUOTE.has(p.toLowerCase())).join(" ") || search.trim();

  const trovate = useMemo(() => {
    if (!cerca) return [];
    const peso = (v: CatalogItem) => (matchesCatalog(cerca, t(nomeVoce(v.id))) ? 0 : 100) + (piuUsati.includes(v.id) ? piuUsati.indexOf(v.id) : 50);
    return gruppi.flatMap((g) => g.voci.filter((v) =>
      matchesCatalog(cerca, v.id, v.label, v.description ?? "", t(nomeVoce(v.id)), t(v.label), t(v.description ?? ""), t(g.nome), PAROLE_SIMILI[v.id] ?? "")))
      .sort((a, b) => peso(a) - peso(b));
  }, [cerca, gruppi, piuUsati, t]);

  const scegli = (item: CatalogItem) => {
    try {
      const prima: string[] = JSON.parse(localStorage.getItem(memoria) || "[]");
      localStorage.setItem(memoria, JSON.stringify([item.id, ...prima.filter((id) => id !== item.id)].slice(0, 5)));
    } catch { /* memoria del browser spenta: l'elenco resta quello di tutti */ }
    onSelect(item);
  };
  const riga = (item: CatalogItem) => <CatalogItemRow key={item.id} item={item} onSelect={scegli} onDragStart={onDragStart} />;

  if (cerca) return trovate.length ? <div className="py-1">{trovate.map(riga)}</div>
    : <p className="px-4 py-8 text-center text-xs text-muted-foreground">{t("Nessun risultato. Prova con una parola più semplice: «messaggio», «attesa», «preventivo».")}</p>;

  return (
    <div className="py-1">
      <h3 className="px-4 py-1.5 text-xs font-semibold text-muted-foreground">{t("I più usati")}</h3>
      {davanti.map(riga)}
      <div className="mt-1 border-t" />
      {gruppi.filter((g) => g.voci.length).map((g) => {
        const aperto = aperti.has(g.nome);
        return (
          <div key={g.nome} className="border-b last:border-b-0">
            <button
              type="button"
              aria-expanded={aperto}
              onClick={() => setAperti((s) => { const n = new Set(s); if (!n.delete(g.nome)) n.add(g.nome); return n; })}
              className="flex min-h-11 w-full items-center gap-2 px-4 text-left hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="flex-1 text-sm font-medium">{t(g.nome)}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{g.voci.length}</span>
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", aperto && "rotate-180")} />
            </button>
            {aperto && <div className="pb-1">{g.voci.map(riga)}</div>}
          </div>
        );
      })}
    </div>
  );
}
