import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroEditor } from "@/lib/computo/editorNativo";
import { formatCurrency } from "@/lib/formatters";
import { contractSommaVoci, type ContractExtract, type ContractExtractItem } from "@/lib/orders/contractExtract";
import { aggiornaComputo, modificaRiga } from "@/lib/orders/revisioneComputo";

function Numero({ valore, nome, cambia }: { valore: number | null; nome: string; cambia: (n: number | null) => void }) {
  const [testo, setTesto] = useState<string | null>(null);
  return <Input aria-label={nome} aria-invalid={valore == null} inputMode="decimal"
    className="h-8 px-1 text-right text-xs tabular-nums aria-invalid:border-amber-500"
    value={testo ?? (valore == null ? "" : String(valore).replace(".", ","))}
    onBlur={() => { if (valore != null) setTesto(null); }}
    onChange={e => {
      const raw = e.target.value;
      setTesto(raw);
      cambia(numeroEditor(raw.includes(",") && /^-?\d{1,3}(\.\d{3})+,\d+$/.test(raw) ? raw.replaceAll(".", "") : raw));
    }} />;
}

export function RevisioneComputo({ extract, onModifica }: { extract: ContractExtract; onModifica: (e: ContractExtract) => void }) {
  const t = useT();
  const { voci } = extract;
  const fasi = [...new Set(voci.map(v => v.capitolo).filter((c): c is string => !!c))];
  const aggiorna = (righe: ContractExtractItem[]) => onModifica(aggiornaComputo(extract, righe));
  const incompleto = voci.findIndex(v => v.quantita_da_confermare || v.prezzo_da_confermare || !v.descrizione.trim() || (v.indice_computo === -1 && (!v.unita?.trim() || (!v.capitolo && fasi.length))));
  return <div className="space-y-2 text-xs">
    <p className="text-muted-foreground">{t("Modifica le voci prima di applicarle alla commessa. Il documento originale resta invariato.")}</p>
    <div className="max-h-[45vh] overflow-auto rounded-md border">
      <table className="w-full min-w-[790px] text-left [&_td]:p-1 [&_th]:p-2">
        <thead className="sticky top-0 z-10 bg-muted"><tr>
          {["#", "Codice", "Descrizione", "Fase", "U.M.", "Quantità", "Prezzo unitario", "Importo", ""].map(h => <th key={h}>{h && t(h)}</th>)}
        </tr></thead>
        <tbody>{voci.map((v, i) => {
          const modifica = (patch: Partial<ContractExtractItem>) => aggiorna(voci.map((x,j) => i === j ? modificaRiga(x, patch) : x));
          const label = (nome: string) => t(nome) + " " + (i + 1);
          return <tr key={v.indice_computo != null && v.indice_computo >= 0 ? v.indice_computo : "extra-" + i + "-" + voci.length} className="border-t hover:bg-muted/40">
            <td>{i+1}</td>
            <td className="w-24"><Input className="h-8 px-1 text-xs" aria-label={label("Codice")} title={v.codice ?? ""} value={v.codice ?? ""} onChange={e => modifica({ codice: e.target.value })} /></td>
            <td><textarea className="block w-full min-w-40 rounded-md border bg-background p-1 focus:min-h-24" rows={2} aria-label={label("Descrizione")} aria-invalid={!v.descrizione.trim()} value={v.descrizione} onChange={e => modifica({ descrizione: e.target.value })} /></td>
            <td className="w-32"><select className="h-8 w-32 rounded-md border bg-background" aria-invalid={v.indice_computo === -1 && !v.capitolo && !!fasi.length} aria-label={label("Fase")} value={v.capitolo ?? ""} onChange={e => modifica({ capitolo: e.target.value })}>
              {!v.capitolo && <option value="">{t("Senza capitolo")}</option>}
              {fasi.map(f => <option key={f}>{f}</option>)}
            </select></td>
            <td className="w-16"><Input className="h-8 px-1 text-xs" aria-invalid={v.indice_computo === -1 && !v.unita?.trim()} aria-label={label("Unità di misura")} value={v.unita ?? ""} onChange={e => modifica({ unita: e.target.value })} /></td>
            <td className="w-24"><Numero nome={label("Quantità")} valore={v.quantita_da_confermare ? null : v.quantita} cambia={n => modifica({ quantita: n ?? 0, quantita_da_confermare: n == null })} /></td>
            <td className="w-24"><Numero nome={label("Prezzo unitario")} valore={v.prezzo_da_confermare ? null : v.prezzo_unitario_eur} cambia={n => modifica({ prezzo_unitario_eur: n ?? 0, prezzo_da_confermare: n == null })} /></td>
            <td className="whitespace-nowrap text-right tabular-nums">{v.quantita_da_confermare || v.prezzo_da_confermare ? "—" : formatCurrency(v.importo_eur ?? v.quantita * v.prezzo_unitario_eur)}</td>
            <td><Button type="button" size="icon" variant="ghost" aria-label={label("Rimuovi voce")} onClick={() => aggiorna(voci.filter((_,j) => j !== i))}><Trash2 className="size-4" /></Button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {incompleto >= 0 && <button type="button" className="text-left text-amber-800 underline" onClick={e =>
      e.currentTarget.parentElement?.querySelector<HTMLElement>('tbody [aria-invalid="true"]')?.focus()
    }>{t("Completa i campi mancanti della voce.")} · #{incompleto + 1}</button>}
    <div className="flex items-center justify-between">
      <Button type="button" variant="outline" size="sm" onClick={e => {
        const area = e.currentTarget.parentElement?.parentElement;
        aggiorna([...voci, { indice_computo: -1, capitolo: fasi.length === 1 ? fasi[0] : null, descrizione: "", quantita: 1, prezzo_unitario_eur: 0, prezzo_da_confermare: true }]);
        requestAnimationFrame(() => area?.querySelector<HTMLTextAreaElement>("tbody tr:last-child textarea")?.focus());
      }}><Plus className="mr-1 size-4" />{t("Aggiungi voce")}</Button>
      <strong>{t("Totale")} · {formatCurrency(contractSommaVoci(extract))}</strong>
    </div>
  </div>;
}
