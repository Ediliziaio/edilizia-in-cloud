import { VerificaAppalto } from "./VerificaAppalto";
import { Link } from "react-router-dom";
import { ArrowUpRight, FileCheck2, Wallet, HardHat } from "lucide-react";
import { useFattureGenerale } from "@/hooks/useGeneraleFatture";
import { useSubappaltiGenerale } from "@/hooks/useGeneraleSubappalti";
import { salEmesso, type DatiContratto, type SalContratto } from "@/lib/orders/generali/contratto";
import { quotaSubappaltata, salPassivi } from "@/lib/orders/generali/subappalti";
import type { PropsScheda } from "@/components/orders/generali/tipiScheda";
import { euro } from "./formato";

type Props = Pick<PropsScheda,"riepilogo"|"totali"> & {
  contratto:DatiContratto; sal: SalContratto[]; valore: number; aSal: number;
};

export function ControlloAppalto({riepilogo,totali,sal,valore,aSal,contratto}: Props) {
  const id = riepilogo.generale.id;
  const fatture = useFattureGenerale(id);
  const sub = useSubappaltiGenerale(id, riepilogo.permessi.costi);
  const dati = riepilogo.permessi.costi && !sub.isError && sub.data?.permessi.vede ? sub.data : null;
  const quota = dati && quotaSubappaltata(dati.subappalti, valore, dati.sogliaPct);
  const passivi = dati && salPassivi(dati.subappalti);
  const base = `/azienda/ordini/${id}?scheda=contratto&sezione=`;
  const collegati = new Set(fatture.data?.fatture.map(f => f.salId));
  const scoperti = sal.filter(s => s.diContratto && salEmesso(s) && !collegati.has(s.id));
  const netto = fatture.data && !fatture.isError
    ? scoperti.reduce((t,s) => t + Math.round(s.netto*100),0)/100 : null;
  const scarto = totali.eseguito == null ? null : Math.round((totali.eseguito-aSal)*100)/100;
  const schede = [
    { nome: "Eseguito fuori SAL", valore: scarto === null ? null : Math.abs(scarto),
      titolo: scarto !== null && scarto < 0 ? "SAL oltre l’eseguito" : null,
      nota: scarto === 0 ? "Eseguito e SAL coincidono" : "Confronta le misure e le voci generali", icona: HardHat, sezione: "misure" },
    { nome: "SAL senza fattura collegata", valore: netto, titolo: null, icona: FileCheck2, sezione: "sal",
      nota: netto === null ? "Collegamenti da verificare" : scoperti.length ? "Netto di " + scoperti.length + " SAL · verifica prima di fatturare" : "Nessun SAL privo di collegamento" },
    { nome: "Crediti su fatture", valore: totali.daIncassare ?? null, titolo: null, icona: Wallet, sezione: "sal",
      nota: "Contratto e lavori collegati" },
  ];
  return <div className="generale-contratto-controlli space-y-2 px-4 pb-3 text-sm">
    <div className="grid gap-2 sm:grid-cols-3">
      {schede.map(({nome,titolo,valore,nota,icona:Icona,sezione}) =>
        <Link key={nome} to={base+sezione} className="group rounded-xl border bg-card p-3 transition-colors hover:border-primary focus-visible:ring-2">
          <span className="flex items-center gap-2 text-xs font-medium"><Icona className="size-4 shrink-0 text-primary"/>{titolo ?? nome}<ArrowUpRight className="ml-auto size-4 shrink-0 text-muted-foreground"/></span>
          <strong className={titolo || (sezione === "sal" && nome.startsWith("SAL") && valore) ? "my-1 block text-lg tabular-nums text-orange-700 dark:text-orange-300" : "my-1 block text-lg tabular-nums"}>{euro(valore)}</strong>
          <span className="text-xs text-muted-foreground">{nota}</span>
        </Link>)}
    </div>
    {dati && quota && passivi && dati.subappalti.length > 0 &&
      <Link to={base+"subappalti"} className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs tabular-nums hover:underline">
        <strong>Subappalti · {euro(quota.importo)}</strong><span>SAL passivi lordi {euro(passivi.lordo)}</span>
        <span>Pagato {euro(passivi.pagato)}</span><span>Da pagare {euro(passivi.daPagare)}</span>
        {passivi.contestati > 0 && <span>Contestati {passivi.contestati}</span>}
        {quota.stato === "oltre" && <strong>Soglia superata</strong>}
      </Link>}
    <VerificaAppalto riepilogo={riepilogo} contratto={contratto} sub={dati?.subappalti ?? null}/>
    {sub.isError && riepilogo.permessi.costi && <button type="button" onClick={()=>void sub.refetch()}>Subappalti non disponibili · Riprova</button>}
  </div>;
}
