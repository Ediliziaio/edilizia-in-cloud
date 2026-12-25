import { useState } from "react";
import { format, parseISO } from "date-fns";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { isSalesAppointment } from "@/lib/reporting/commercialPerformanceReport";
import { possibiliRiunioniComuni, riepilogoVendite } from "@/lib/marketing/agendaCommerciale";
import { getMarketingAppointmentStatusMeta } from "@/lib/marketingAppointmentStatus";
import { BarraElenco } from "@/components/orders/BarraElenco";
import type { MarketingAppointment } from "@/types/marketingCalendar";

/** Arancione solo dove c'è qualcosa da fare; lo zero resta blu. */
const DA_FARE = new Set(["Da seguire", "Senza cliente"]);

interface Props {
  giorno: string;
  statistiche: boolean;
  onGiorno: (giorno:string) => void;
  utenti: {id:string;first_name:string;last_name:string}[];
  eventi: MarketingAppointment[];
  apri: (evento:MarketingAppointment) => void;
  conflitti: Set<string>;
  report?: boolean;
}

export default function AgendaCommerciale({ giorno, statistiche, onGiorno, utenti, eventi, apri, conflitti, report }: Props) {
  const t = useT();
  const [filtro, setFiltro] = useState("");
  const gruppi = new Map<string, {nome:string; righe:MarketingAppointment[]}>();
  for (const u of utenti) gruppi.set(u.id, {nome: [u.first_name,u.last_name].join(" ").trim() || t("Commerciale"), righe:[]});
  for (const a of eventi) {
    if (statistiche ? !isSalesAppointment(a) : a.appointment_date !== giorno || a.status === "annullato") continue;
    const id = a.assigned_to || "libero";
    if (!gruppi.has(id)) gruppi.set(id,{nome:a.assigned_name || (a.assigned_to ? t("Commerciale") : t("Da assegnare")),righe:[]});
    gruppi.get(id)!.righe.push(a);
  }
  const elenco = Array.from(gruppi);
  const visibili = elenco.filter(([id]) => !gruppi.has(filtro) || filtro === id);
  const righe = visibili.flatMap(([,g]) => g.righe);
  const dati = riepilogoVendite(righe);
  const comuni = possibiliRiunioniComuni(righe);
  const metriche = [
    ["Appuntamenti",dati.totale],["Da seguire",dati.followUp],["Senza cliente",dati.senzaCliente],
    ["Preventivo inviato",dati.offerte],["Venduto",dati.venduti],["Assenti",dati.assenti],["Annullati",dati.annullati],
    ["Venduto sui chiusi",dati.conversione === null ? "—" : dati.conversione.toLocaleString("it-IT")+"%"],
  ] as const;
  return <section className="min-w-0 space-y-3">
    <BarraElenco label={t("Filtri")}>
      <input className="h-8 rounded-md border bg-background px-2 text-xs" aria-label={t("Periodo")} type={statistiche ? "month":"date"}
        value={statistiche ? giorno.slice(0,7) : giorno} onChange={e=>{
          const v = e.currentTarget.value;
          if (v && e.currentTarget.validity.valid) onGiorno(statistiche ? v+"-01" : v);
        }}/>
      <select aria-label={t("Commerciale")} className="h-8 min-w-0 max-w-full rounded-md border bg-background px-2 text-xs"
        value={gruppi.has(filtro)?filtro:""} onChange={e=>setFiltro(e.target.value)}>
        <option value="">{t("Tutti i commerciali")}</option>
        {elenco.map(([id,g])=><option key={id} value={id}>{g.nome}</option>)}
      </select>
    </BarraElenco>
    {statistiche ? <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {metriche.map(([nome,n])=><div key={nome} className="rounded-lg border bg-card p-3">
          <div className="text-sm text-muted-foreground">{t(nome)}</div><strong className={`text-xl tabular-nums ${DA_FARE.has(nome) && Number(n) > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]"}`}>{n}</strong>
        </div>)}
      </div>
      <p className="text-xs text-muted-foreground">{t("Stato attuale degli appuntamenti del mese. Venduto sui chiusi considera solo Venduto e Perso. Gli stati non attestano contratti o fatturato.")}</p>
      {report && <a className="inline-block text-sm text-primary hover:underline" href="/azienda/marketing/reportistica?tab=crm-vendite">
        {t("Apri report CRM e vendite · offerte, ordini e margini con i filtri del report")} ↗
      </a>}
      {visibili.map(([id,g])=>{
        const r = riepilogoVendite(g.righe);
        return <details key={id} className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer"><strong>{g.nome}</strong> · {r.totale} {t("appuntamenti")} · {r.followUp} {t("da seguire")} · {t("Venduto")} {r.venduti}</summary>
          {g.righe.map(a=><button type="button" className="mt-1 flex w-full flex-wrap justify-between gap-2 rounded p-2 text-left hover:bg-muted" key={a.id} onClick={()=>apri(a)}>
            <span>{format(parseISO(a.appointment_date),"dd/MM")} {a.appointment_time?.slice(0,5)} · {a.title}</span>
            <span>{t(getMarketingAppointmentStatusMeta(a.status).label)}</span>
          </button>)}
        </details>;
      })}
    </> : <>
      <p className="text-xs text-muted-foreground">{t("Appuntamenti e blocchi del gestionale. Verifica le disponibilità esterne nella vista Giorno.")}</p>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {visibili.map(([id,g])=><section className="min-w-60 flex-1 rounded-xl border bg-muted/30 p-2" key={id}>
          <h3 className="flex justify-between gap-1 p-2 text-sm font-semibold">{g.nome}<span>{g.righe.length}</span></h3>
          {!g.righe.length && <p className="p-2 text-xs text-muted-foreground">{t("Nessun evento visibile")}</p>}
          {g.righe.sort((a,b)=>(a.appointment_time||"24").localeCompare(b.appointment_time||"24")).map(a=>
            <button type="button" key={a.id} className="mb-2 block w-full rounded-lg border bg-card p-3 text-left text-sm hover:border-primary" onClick={()=>apri(a)}>
              <strong className="tabular-nums">{a.appointment_time?.slice(0,5) || "—"}{a.appointment_end_time && "–"+a.appointment_end_time.slice(0,5)}</strong>
              {conflitti.has(a.id) && <span className="ml-2 text-xs text-destructive">{t("Conflitto")}</span>}
              {comuni.has(a.id) && <span className="ml-2 text-xs text-primary">{t("Possibile riunione condivisa")}</span>}
              <span className="block break-words">{a.is_blocked_slot ? t("Occupato") : a.title}</span>
              <span className="text-xs text-muted-foreground">{a.contact_name || a.calendar_name}</span>
            </button>)}
        </section>)}
      </div>
    </>}
  </section>;
}
