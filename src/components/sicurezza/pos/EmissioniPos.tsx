import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { ChevronDown, FileCheck2, FileDown, Package, ShieldCheck } from "lucide-react";
import { TestataRigaPos } from "./TestataRigaPos";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { apriEmissionePos, useContenutiPerEmissione, useEmissioniPos, usePreparaEmissione } from "@/hooks/useEmissioniPos";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function EmissioniPos({companyId,posId,approvato}:{companyId:string;posId:string;approvato:boolean}) {
  const t = useT();
  const p=usePermissions();
  const autorizzato=p.canViewSicurezzaCantiere||p.isAdmin;
  const [aperto,setAperto]=useState(approvato);
  const [snapshot,setSnapshot]=useState("");
  const [scaricando,setScaricando]=useState("");
  const q=useEmissioniPos(companyId,posId,aperto&&autorizzato);
  const fonti=useContenutiPerEmissione(companyId,posId,aperto&&autorizzato);
  const prepara=usePreparaEmissione(companyId,posId);
  if(!autorizzato) return null;
  const daPreparare=(fonti.data||[]).filter(s=>!(q.data||[]).some(e=>e.stato==="completa"&&e.snapshot_id===s.id));
  const selezionato=daPreparare.some(s=>s.id===snapshot)?snapshot:daPreparare.length===1?daPreparare[0].id:"";
  async function scarica(id:string,tipo:"pdf"|"zip") {
    setScaricando(`${id}-${tipo}`);
    try{await apriEmissionePos(companyId,id,tipo);}catch(e){toast.error(e instanceof Error?e.message:t("Download non riuscito"));}finally{setScaricando("");}
  }
  return <details open={aperto} onToggle={e=>setAperto(e.currentTarget.open)} className="group/riga">
    <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      <TestataRigaPos icona={FileCheck2} titolo={t("PDF approvati e allegati")} sotto={t("Il PDF è quello da stampare e firmare. L’archivio completo contiene anche i dati interni: controllalo prima di mandarlo fuori dall’azienda.")} />
      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/riga:rotate-180" aria-hidden />
    </summary>
    {aperto&&<div className="space-y-3 px-4 pb-4 sm:pl-16">
      {q.isError||fonti.isError?<p role="alert" className="text-sm text-destructive">{t("Emissioni o contenuti storici non disponibili.")} <Button variant="link" onClick={()=>{void q.refetch();void fonti.refetch();}}>{t("Riprova")}</Button></p>:q.isLoading||fonti.isLoading?<p className="text-sm">{t("Caricamento emissioni…")}</p>:<>
        {!q.data?.length&&<p className="text-sm text-muted-foreground">{t("Nessuna emissione conservata. Il PDF si prepara quando approvi il POS.")}</p>}
        {!!q.data?.length&&<ul className="divide-y rounded-xl border px-3">{q.data.map(e=><li key={e.id} className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-medium">{t("Revisione {revisione}", { revisione: String(e.revisione ?? "") })} · {e.stato==="completa"?t("PDF pronto"):e.stato==="errore"?t("Da completare"):t("Preparazione in corso")}</p><p className="text-xs text-muted-foreground">{new Date(e.stato==="completa"?e.updated_at:e.emesso_il).toLocaleString(intlCampo())}{e.origine==="ricostruzione_da_contenuto_archiviato"?` ${t("· copia preparata dal contenuto storico")}`:` ${t("· approvazione interna")}`}</p></div>
            {e.stato==="completa"&&<div className="flex gap-2"><Button variant="outline" size="sm" disabled={!!scaricando} onClick={()=>void scarica(e.id,"pdf")}><FileDown className="mr-1 h-4 w-4"/>{t("Scarica PDF")}</Button><Button variant="outline" size="sm" disabled={!!scaricando} onClick={()=>void scarica(e.id,"zip")}><Package className="mr-1 h-4 w-4"/>{t("Archivio completo (ZIP)")}</Button></div>}
          </div>
          {e.errore&&<p role="alert" className="mt-2 text-xs text-orange-800 dark:text-orange-300">{t("{errore} La preparazione non equivale a un’approvazione completata.", { errore: String(e.errore ?? "") })}</p>}
          {/* Le impronte di controllo restano nell'archivio ZIP e le verifica il server a ogni scaricamento: qui solo i file. */}
          {e.stato==="completa"&&!!e.manifest?.file.length&&<details className="mt-2 text-xs"><summary className="cursor-pointer text-muted-foreground">{t("File conservati ({n})", { n: e.manifest.file.length })}</summary><ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">{e.manifest.file.map(f=><li key={f.nome}>{f.nomeOriginale||(f.nome==="modello.html"?t("Testo del documento"):f.nome==="fonti.json"?t("Dati usati per compilarlo"):f.nome)} · {Math.ceil(f.dimensione/1024)} KB</li>)}</ul></details>}
        </li>)}</ul>}
        {!!daPreparare.length&&!p.solaLettura&&<div className="space-y-2 rounded-lg border border-orange-200 dark:border-orange-500/30 bg-orange-50/40 dark:bg-orange-500/10 p-3">
          <p className="text-sm font-medium">{t("Conserva una copia del contenuto storico")}</p>
          <p className="text-xs text-muted-foreground">{t("La copia viene preparata oggi. Non ricostruisce i byte dei vecchi PDF o allegati non conservati all’epoca e non attesta firme precedenti. Gli allegati mancanti bloccano il pacchetto.")}</p>
          <div className="flex flex-wrap gap-2"><UniformSelect aria-label={t("Contenuto approvato da conservare")} className="min-w-0 max-w-full rounded-md border bg-background p-2 text-sm" value={selezionato} onChange={e=>setSnapshot(e.target.value)} disabled={prepara.isPending}><option value="">{t("Scegli la revisione")}</option>{daPreparare.map(s=><option key={s.id} value={s.id}>{t("Revisione {revisione}", { revisione: String(s.revisione ?? "") })}</option>)}</UniformSelect><Button size="sm" disabled={!selezionato||prepara.isPending} onClick={()=>prepara.mutate(selezionato)}><ShieldCheck className="mr-1 h-4 w-4"/>{prepara.isPending?t("Preparazione…"):t("Prepara copia")}</Button></div>
        </div>}
      </>}
    </div>}
  </details>;
}
