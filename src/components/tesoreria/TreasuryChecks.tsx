import { ritardoBanca } from "@/lib/banking/diagnostica";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { usePermissions } from "@/hooks/usePermissions";
import { bankVisibilityKey, loadBankApertiVecchi, type BankMovement } from "@/lib/finance/bankWorkspace";
import { duplicateCandidates } from "@/lib/finance/treasuryChecks";
import { Dato } from "@/components/shared/FasciaNumeri";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { formatDateIt } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatTreasuryCurrency } from "@/lib/treasury";
import { contoDaRicollegare, useConnessioniBanca } from "@/components/integrations/BankConnectionsCard";

/** Cosa c'è da controllare, dentro la fascia della panoramica: ogni voce porta dove si sistema. */
export function RiquadriControllo({companyId,refreshKey}:{companyId:string;refreshKey:number}) {
  const t=useT();
  const perms=usePermissions();
  const [,navigate]=useSearchParams();
  const banks=useConnessioniBanca(perms.canViewTesoreria);
  const old=useQuery({
    queryKey:["bank-movimenti-workspace","aperti-vecchi",companyId,refreshKey,bankVisibilityKey(perms)],
    queryFn:()=>loadBankApertiVecchi(companyId,30), retry:false,enabled:!!companyId && perms.canViewTesoreria,
  });
  const pending=banks.data?.filter(b=>b.status==="pending").length ?? 0;
  const attention=banks.data?.filter(b=>contoDaRicollegare(b)||b.error_message||ritardoBanca(b,banks.dataUpdatedAt)).length ?? 0;
  return <>
    <Dato nome={t("Da abbinare da oltre 30 giorni")} valore={old.isError ? "—" : old.data?.numero ?? 0} inAttesa={old.isPending && old.fetchStatus!=="idle"} tono="fare"
      dettaglio={old.data?.numero ? formatEuroRiquadro(old.data.importo) : undefined}
      spiega={old.isError ? t("Conteggio non letto: apri i movimenti da verificare") : old.data?.numero ? formatTreasuryCurrency(old.data.importo,"—","EUR") : undefined}
      onClick={()=>navigate({tab:"riconciliazione",...(old.data?.fino_al ? {apertiAl:old.data.fino_al}:{})})} />
    {/* Le banche si nominano solo quando c'è da fare qualcosa. */}
    {(banks.isError || attention>0 || pending>0) && <Dato nome={t("Banche da verificare")} valore={banks.isError ? "—" : attention+pending} tono="fare"
      spiega={banks.isError ? t("Stato delle banche non letto") : t("{n} da ricollegare o in ritardo, {m} tentativi in attesa",{n:attention,m:pending})}
      onClick={()=>navigate({tab:"conti"})} />}
  </>;
}

export function DuplicateChecks({rows,open}:{rows:BankMovement[];open:(id:string)=>void}) {
  const t=useT();
  const groups=duplicateCandidates(rows);
  if (!groups.length) return null;
  return <details className="px-1 text-xs text-muted-foreground [&[open]]:rounded-xl [&[open]]:border [&[open]]:bg-card [&[open]]:p-3">
    <summary className="cursor-pointer"><strong className="font-semibold text-orange-800 dark:text-orange-300">{t("Possibili duplicati in questa pagina")}</strong> · {groups.length}</summary>
    <p className="my-2">{t("Stesso conto, giorno, importo, valuta e causale. Controlla i riferimenti prima di riconciliare.")}</p>
    {groups.map(group=><div key={group[0].id} className="flex flex-wrap items-center gap-2 border-t py-2 text-foreground">
      {/\b(comm|commissioni?|spese|canone)\b/i.test(group[0].description ?? "") && <strong>{t("Spese ripetute · verifica se si riferiscono a operazioni diverse")}</strong>}
      <span>{formatDateIt(group[0].booking_date)} · {formatTreasuryCurrency(group[0].amount,"—",group[0].currency)} · {group[0].description}</span>
      {group.map((row,i)=><button key={row.id} className="underline" onClick={()=>open(row.id)}>{t("Apri")} {i+1}{row.reference ? " · "+row.reference : ""}</button>)}
    </div>)}
  </details>;
}
