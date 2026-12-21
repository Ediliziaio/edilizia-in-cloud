import { useState } from "react";
import type { UnifiedCost } from "@/lib/costsUtils";
import type { BankTxLite, CostBankMatch } from "@/lib/costiBankMatch";
import { formatCurrency as eur } from "@/lib/formatters";
import { Button } from "@/components/ui/button";

export function SimulaAbbinamenti({ costs, debits, balances, matches }: {
  costs: UnifiedCost[];
  debits: BankTxLite[];
  balances: Map<string, number>;
  matches: CostBankMatch[];
}) {
  const [query, search] = useState("");
  const [selected, set] = useState<Record<string, string>>({});
  const rows = costs.filter(c => (balances.get(c.id) ?? 0) > 0);
  const visible = rows.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const transactions = new Map(debits.map(t => [t.id, t]));
  const used = new Set<string>();
  const applied = new Map<string, number>();
  for (const cost of rows) {
    const tx = transactions.get(selected[cost.id]);
    if (!tx || used.has(tx.id)) continue;
    const cents = Math.round(-Number(tx.amount) * 100);
    if (cents > 0 && cents <= balances.get(cost.id)!) {
      applied.set(cost.id, cents);
      used.add(tx.id);
    }
  }
  const due = visible.reduce((n,c) => n + balances.get(c.id)!, 0);
  const paid = visible.reduce((n,c) => n + (applied.get(c.id) ?? 0), 0);
  return <section className="space-y-3">
    <p className="text-sm text-muted-foreground">Prova un saldo o un acconto sui costi con residuo verificato. Nessuna registrazione in banca o prima nota. Uscendo dalla simulazione le scelte si azzerano.</p>
    <div className="flex flex-wrap gap-2">
      <input className="min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" aria-label="Filtra costi da simulare" placeholder="Cerca costo" value={query} onChange={e=>search(e.target.value)}/>
      <Button variant="outline" onClick={()=>set(old => {
        const next = {...old};
        for (const m of matches) {
          if (visible.some(c=>c.id === m.cost.id) && !next[m.cost.id] && !Object.values(next).includes(m.tx.id)) next[m.cost.id]=m.tx.id;
        }
        return next;
      })}>Prova le proposte</Button>
      <Button variant="ghost" onClick={()=>set({})}>Azzera</Button>
    </div>
    <div className="rounded-lg bg-primary p-3 text-sm text-primary-foreground" aria-live="polite">
      {visible.length} costi visibili · Dovuto {eur(due/100)} · Abbinato {eur(paid/100)} · <b>Residuo {eur((due-paid)/100)}</b>
    </div>
    {visible.slice(0,40).map(c=>{
      const balance=balances.get(c.id)!;
      const amount=applied.get(c.id) ?? 0;
      return <div key={c.id} className="space-y-1 rounded-lg border p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><strong>{c.name}</strong><span>{eur(balance/100)}</span></div>
        <select className="w-full rounded-md border bg-background p-2" aria-label={"Movimento per "+c.name}
          value={amount ? selected[c.id] : ""} onChange={e=>set({...selected,[c.id]:e.target.value})}>
          <option value="">Nessun abbinamento</option>
          {debits.filter(t=>(!used.has(t.id)||selected[c.id]===t.id) && Number(t.amount)<0 && Math.round(-Number(t.amount)*100)<=balance)
            .map(t=><option key={t.id} value={t.id}>{t.booking_date.split("-").reverse().join("/")} · {eur(-Number(t.amount))} · {t.description || t.creditor_name || "Addebito"}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">{amount===balance?"Saldo simulato":amount?"Acconto simulato":"Aperto"} · Residuo {eur((balance-amount)/100)}</p>
      </div>
    })}
    {visible.length>40 && <p>Prime 40 righe. Restringi la ricerca per vedere le altre voci. I totali comprendono tutti i risultati.</p>}
  </section>;
}
