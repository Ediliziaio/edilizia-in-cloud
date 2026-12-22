import { ritardoBanca } from "@/lib/banking/diagnostica";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { usePermissions } from "@/hooks/usePermissions";
import { bankVisibilityKey, loadBankApertiVecchi, type BankMovement } from "@/lib/finance/bankWorkspace";
import { duplicateCandidates } from "@/lib/finance/treasuryChecks";
import { formatTreasuryCurrency } from "@/lib/treasury";
import { contoDaRicollegare, useConnessioniBanca } from "@/components/integrations/BankConnectionsCard";

export function TreasuryChecks({companyId,refreshKey}:{companyId:string;refreshKey:number}) {
  const perms=usePermissions();
  const [,navigate]=useSearchParams();
  const banks=useConnessioniBanca(perms.canViewTesoreria);
  const old=useQuery({
    queryKey:["bank-movimenti-workspace","aperti-vecchi",companyId,refreshKey,bankVisibilityKey(perms)],
    queryFn:()=>loadBankApertiVecchi(companyId,30), retry:false,enabled:!!companyId && perms.canViewTesoreria,
  });
  const pending=banks.data?.filter(b=>b.status==="pending").length;
  const attention=banks.data?.filter(b=>contoDaRicollegare(b)||b.error_message||ritardoBanca(b,banks.dataUpdatedAt)).length;
  const action="rounded-lg border bg-background px-3 py-2 text-left hover:border-primary";
  return <section className="space-y-2 xl:col-span-2" aria-label="Controlli aziendali">
    <h2 className="text-sm font-semibold">Da verificare in azienda</h2>
    <div className="grid gap-2 text-sm sm:grid-cols-3">
      <button className={action} onClick={()=>navigate({tab:"conti"})}>
        {banks.isError ? "Stato banche non disponibile" : banks.isPending ? "Verifica banche…" :
          <><b>{attention}</b> banche da verificare · <b>{pending}</b> tentativi in attesa</>}
      </button>
      <button className={action} onClick={()=>navigate({tab:"riconciliazione",...(old.data?.fino_al ? {apertiAl:old.data.fino_al}:{})})}>
        {old.isError ? "Apri movimenti da verificare" : <><b>{old.data?.numero ?? "…"}</b> movimenti aperti da oltre 30 giorni</>}
      </button>
      {perms.canViewForecast && perms.canViewBankBalances &&
        <button className={action+" text-primary"} onClick={()=>navigate({tab:"previsioni"})}>Simula la liquidità a 30, 60 e 90 giorni →</button>}
    </div>
  </section>;
}

export function DuplicateChecks({rows,open}:{rows:BankMovement[];open:(id:string)=>void}) {
  const groups=duplicateCandidates(rows);
  if (!groups.length) return null;
  return <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <summary className="cursor-pointer font-medium">Possibili duplicati in questa pagina · {groups.length} gruppi</summary>
    <p className="my-2 text-xs">Stesso conto, giorno, importo, valuta e causale. Controlla i riferimenti prima di riconciliare.</p>
    {groups.map(group=><div key={group[0].id} className="flex flex-wrap items-center gap-2 border-t py-2">
      {/\b(comm|commissioni?|spese|canone)\b/i.test(group[0].description ?? "") && <strong>Spese ripetute · verifica se si riferiscono a operazioni diverse</strong>}
      <span>{group[0].booking_date} · {formatTreasuryCurrency(group[0].amount,"—",group[0].currency)} · {group[0].description}</span>
      {group.map((row,i)=><button key={row.id} className="underline" onClick={()=>open(row.id)}>Apri {i+1}{row.reference ? " · "+row.reference : ""}</button>)}
    </div>)}
  </details>;
}
