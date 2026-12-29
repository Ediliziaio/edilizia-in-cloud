import { useState } from "react";
import type { Node } from "@xyflow/react";
import { Input } from "@/components/ui/input";
import { getCatalogItem } from "@/lib/flow-node-catalog";
import { nomeScelto, nomeVoce } from "../catalog/nomiPassi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function WorkflowNodeSearch({ nodes, onFocusNode }: { nodes: Node[]; onFocusNode: (id: string) => void }) {
  const t = useT();
  const [search, setSearch] = useState("");
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it").trim();
  const query = normalize(search);
  const matches = nodes.filter(n => n.type !== "end" && !n.data?.isEmpty).flatMap(n => {
    const id = String(n.data?.itemId ?? "");
    const item = getCatalogItem(id);
    const tipo = n.type === "note" ? t("Nota") : item ? t(nomeVoce(id)) : t("Passo importato");
    const testo = [n.data?.label, item?.label, item?.description, n.id, tipo].filter(Boolean).join(" ");
    if (query && !normalize(testo).includes(query)) return [];
    return [{ n, tipo, suo: nomeScelto(id, n.data?.label) }];
  });
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="p-3"><Input autoFocus aria-label={t("Cerca un passo nel flusso")} placeholder={t("Nome o tipo del passo…")} value={search} onChange={e => setSearch(e.target.value)} />
      <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">{t("{n} passi trovati", { n: matches.length })}</p></div>
    <div className="flex-1 overflow-y-auto p-2 space-y-1">
      {matches.map(({ n, tipo, suo }) => {
        return (
          <button type="button" key={n.id} className="w-full rounded-lg px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onFocusNode(n.id)}>
            <span className="block break-words text-sm font-medium">{suo ?? tipo}</span>
            {suo && <span className="block text-xs text-muted-foreground">{tipo}</span>}
          </button>
        );
      })}
      {!matches.length && <p className="p-3 text-xs text-muted-foreground">{t("Nessun passo corrisponde alla ricerca.")}</p>}
    </div>
  </div>;
}
