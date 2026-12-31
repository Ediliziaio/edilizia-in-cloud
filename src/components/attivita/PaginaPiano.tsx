import { useState, type ReactNode } from "react";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Impagina solo le righe disegnate. Il motore del piano usa sempre tutti i legami. */
export function PaginaPiano<T>({ righe, titolo, children, limite = 30 }: {
  righe: T[];
  titolo: string;
  children: (visibili: T[]) => ReactNode;
  limite?: number;
}) {
  const t = useT();
  const [indice, vai] = useState(0);
  const ultima = Math.max(0, Math.ceil(righe.length / limite) - 1);
  const pagina = Math.min(indice, ultima);
  const da = pagina * limite;
  return <>
    {ultima > 0 && <nav aria-label={titolo} className="flex flex-wrap items-center justify-end gap-3 border-t px-3 text-xs">
      <span className="me-auto tabular-nums" aria-live="polite">{da+1}–{Math.min(da+limite,righe.length)} / {righe.length}</span>
      <button type="button" className="min-h-10 text-primary disabled:text-muted-foreground" disabled={!pagina} onClick={()=>vai(pagina-1)}>{t("Precedenti")}</button>
      <button type="button" className="min-h-10 text-primary disabled:text-muted-foreground" disabled={pagina===ultima} onClick={()=>vai(pagina+1)}>{t("Successive")}</button>
    </nav>}
    <div key={pagina}>{children(righe.slice(da,da+limite))}</div>
  </>;
}

export function DatiDaCompletare({ rows, open, project }: {
  rows:DashboardTask[]; open:(r:DashboardTask)=>void; project:(r:DashboardTask)=>string;
}) {
  const t = useT();
  const [mostra, setMostra] = useState(false);
  const [filtro, scegli] = useState("tutti");
  const campi = [
    {id:"inizio",nome:t("Inizio"),manca:(r:DashboardTask)=>!r.planned_start},
    {id:"fine",nome:t("Scadenza"),manca:(r:DashboardTask)=>!r.due_date},
    {id:"ore",nome:t("Ore previste"),manca:(r:DashboardTask)=>r.estimated_hours==null},
  ];
  const incomplete = rows.filter(r=>campi.some(c=>c.manca(r)));
  if (!incomplete.length) return null;
  const campo = campi.find(c=>c.id===filtro);
  return <section className="border-t px-3 text-xs">
    <button type="button" className="flex min-h-10 w-full items-center justify-between gap-2 text-start font-medium" aria-expanded={mostra} onClick={()=>setMostra(!mostra)}>
      <span>{t("Dati da completare")} · {incomplete.length} / {rows.length}</span>
      <span className="text-primary">{t(mostra?"Nascondi":"Verifica")}</span>
    </button>
    {mostra && <>
      <p className="mb-1 text-muted-foreground">{t("Senza entrambe le date il percorso critico considera un giorno. Le ore mancanti rendono parziale il carico della squadra.")}</p>
      <div className="flex flex-wrap gap-1 pb-2">{[{id:"tutti",nome:t("Tutti"),manca:()=>true},...campi].map(c=>
        <button key={c.id} type="button" className="min-h-9 rounded-md border px-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed={filtro===c.id} onClick={()=>scegli(c.id)}>
          {c.nome} · {incomplete.filter(c.manca).length}
        </button>)}</div>
      <PaginaPiano key={filtro} titolo={t("Schede da completare")} righe={campo?incomplete.filter(campo.manca):incomplete}>
        {visibili=><div className="max-h-60 overflow-auto">{visibili.length ? visibili.map(r=>
          <button key={r.id} type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 border-t py-2 text-start hover:bg-muted" onClick={()=>open(r)}>
            <span className="min-w-0 break-words">{project(r)} · {r.title}</span>
            <span className="text-muted-foreground">{t("Manca")} · {campi.filter(c=>c.manca(r)).map(c=>c.nome).join(", ")}</span>
          </button>):<p className="py-2">{t("Nessuna scheda da completare")}</p>}</div>}
      </PaginaPiano>
    </>}
  </section>;
}
