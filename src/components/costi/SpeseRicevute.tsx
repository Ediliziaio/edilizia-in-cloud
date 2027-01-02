import { useState } from "react";
import { Link } from "react-router-dom";
import { addMonths, format, startOfMonth } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CarFront, HardHat, Plus, ReceiptText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { puoModificareCosti } from "@/lib/permessi/modificaSegueVisibilita";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "@/lib/campo/spese";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { ambitoSpesa, centesimiSpesa, type VoceArchivio } from "@/lib/costi/speseRicevute";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { SpeseCantiereUfficio } from "@/components/personale/SpeseCantiereUfficio";
import { MonthPicker } from "./MonthPicker";
import { NuovaSpesaRapida, type EsitoSpesa } from "./NuovaSpesaRapida";
import "./speseRicevute.css";

const filtri = [
  ["tutte", "Tutte", ReceiptText], ["generale", "Spese generali", Building2],
  ["commessa", "Commesse", HardHat], ["mezzo", "Automezzi", CarFront],
] as const;
type Filtro = typeof filtri[number][0];

export default function SpeseRicevute({company, month, onMonth}: {
  company: string; month: Date; onMonth: (d: Date) => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const p = usePermissions();
  const {user, profile} = useAuth();
  const modifica = !p.isLoading && !p.solaLettura && puoModificareCosti(p);
  const proprio = profile?.company_id === company && !p.studioDelegato;
  const approva = modifica && p.isAdmin && p.canViewPersone;
  const [vista, apri] = useState<"elenco"|"nuova"|"verifica">("elenco");
  const [filtro, filtra] = useState<Filtro>("tutte");
  const [cerca, cercaPer] = useState("");
  const [limite, mostra] = useState(30);
  const [aperto, espandi] = useState<string>();
  const [esito, conferma] = useState<EsitoSpesa>();
  const dal = format(startOfMonth(month), "yyyy-MM-dd");
  const al = format(addMonths(startOfMonth(month),1), "yyyy-MM-dd");
  const elenco = useQuery({
    queryKey: ["spese-ricevute",company,dal,user?.id],
    queryFn: () => tutteLePagine<VoceArchivio>((da,a) => supabase.from("company_costs")
      .select("id,name,amount,vat_rate,order_id,mezzo_id,allocations,category,due_date,documento_data,is_paid,payment_method")
      .eq("company_id",company).eq("senza_fattura",true).is("annullato_il",null)
      .or(`and(documento_data.gte.${dal},documento_data.lt.${al}),and(documento_data.is.null,due_date.gte.${dal},due_date.lt.${al})`)
      .order("documento_data",{ascending:false,nullsFirst:false}).order("id").range(da,a)),
  });
  const ordini = useQuery({
    queryKey: ["spese-commesse",company,user?.id], enabled: p.canViewOrders,
    queryFn: async () => (await tutteLePagine<{id:string;order_code:string|null;description:string|null}>((da,a) =>
      supabase.from("orders").select("id,order_code,description").eq("company_id",company).is("deleted_at",null)
        .order("created_at",{ascending:false}).order("id").range(da,a)))
      .map(o=>({id:o.id,nome:[o.order_code,o.description].filter(Boolean).join(" · ") || o.id.slice(0,8)})),
  });
  const flotta = useQuery({
    queryKey: ["spese-mezzi",company,user?.id], enabled: p.canViewMezzi,
    queryFn: async () => (await tutteLePagine<{id:string;nome:string;targa:string|null}>((da,a) =>
      supabase.from("mezzi").select("id,nome,targa").eq("company_id",company).is("deleted_at",null).order("nome").order("id").range(da,a)))
      .map(m=>({id:m.id,nome:[m.nome,m.targa].filter(Boolean).join(" · ")})),
  });
  const commesse = p.canViewOrders ? ordini.data ?? [] : [];
  const mezzi = p.canViewMezzi ? flotta.data ?? [] : [];
  const nomi = new Map([...commesse,...mezzi].map(x=>[x.id,x.nome]));
  const dove = (r:VoceArchivio) => {
    if (r.order_id) return nomi.get(r.order_id) || t("Commessa");
    if (Array.isArray(r.allocations) && r.allocations.length) return r.allocations.map(q=>nomi.get(q?.order_id) || t("Commessa")).join(" · ");
    return r.mezzo_id ? nomi.get(r.mezzo_id) || t("Automezzo") : t("Spese generali");
  };
  const righe = elenco.data ?? [];
  const trovate = righe.filter(r => (filtro === "tutte" || ambitoSpesa(r) === filtro)
    && [r.name,r.category,dove(r)].join(" ").toLowerCase().includes(cerca.trim().toLowerCase()));
  function salvata(s: EsitoSpesa) {
    conferma(s); apri("elenco"); filtra("tutte"); cercaPer(""); mostra(30);
    onMonth(startOfMonth(new Date(s.data+"T12:00:00")));
    espandi(s.allegatoMancante ? s.id : undefined);
    for(const k of ["ufficio-spese-cantiere","campo-mie-spese","fattura-allegati","fattura-allegati-conteggi"])
      void client.invalidateQueries({queryKey:[k]});
    refreshFinancialQueries(client);
  }
  const ricevutaPersonale = useQuery({
    queryKey: ["ricevuta-personale-costo",company,aperto,user?.id],
    enabled: approva && !!aperto && righe.some(r=>r.id===aperto && r.category==="spese_cantiere"),
    queryFn: async () => {
      const risultato = await supabase.from("campo_spese").select("foto_path")
        .eq("company_id",company).eq("company_cost_id",aperto!).maybeSingle();
      if (risultato.error) throw risultato.error;
      if (!risultato.data?.foto_path) return null;
      const {data,error} = await supabase.storage.from("campo-spese").createSignedUrl(risultato.data.foto_path,300);
      if (error) throw error;
      return data.signedUrl;
    },
    staleTime: 0, gcTime: 0, refetchInterval: 240_000,
  });
  const erroreScelte = (p.canViewOrders && ordini.isError) || (p.canViewMezzi && flotta.isError);
  const documenti = (id:string) => p.canViewBilling && <AllegatiFattura companyId={company} madre={{costoId:id}} sola_lettura={!modifica} scegliTipo={false}/>;
  return <section className="spese-ricevute">
    {erroreScelte && <button className="sr-btn" onClick={()=>{if(ordini.isError) void ordini.refetch(); if(flotta.isError) void flotta.refetch();}}>{t("Commesse o mezzi non disponibili. Riprova")}</button>}
    {vista==="nuova" && modifica && user ? <NuovaSpesaRapida company={company} user={user.id} personale={proprio}
      allegati={p.canViewBilling} commesse={commesse} mezzi={mezzi} salvata={salvata} chiudi={()=>apri("elenco")}/> :
    <>
      <div className="sr-testa">
        <div><h2>{t("Spese e ricevute")}</h2><p>{t("Uscite senza fattura e anticipi da verificare")}</p></div>
        <div className="sr-gruppo">
          {approva && <button className="sr-btn" aria-pressed={vista==="verifica"} onClick={()=>apri(vista==="verifica"?"elenco":"verifica")}>{t(vista==="verifica"?"Torna all’archivio":"Da verificare")}</button>}
          {modifica && user && <button className="sr-btn sr-primario" onClick={()=>{conferma(undefined);apri("nuova");}}><Plus size={18}/>{t("Nuova spesa")}</button>}
        </div>
      </div>
      {esito && <div role="status" className="sr-avviso">{t(esito.personale ? "Anticipo inviato per la verifica. Il costo sarà registrato dopo l’approvazione." : esito.allegatoMancante ? "Costo salvato. Carica di nuovo solo la ricevuta qui sotto." : "Spesa registrata nei costi.")}
        {esito.allegatoMancante && documenti(esito.id)}
      </div>}
      {vista==="verifica" && approva ? <SpeseCantiereUfficio/> :
      <>
        <div className="sr-testa"><MonthPicker month={month} onChange={d=>{onMonth(d);mostra(30);conferma(undefined);}}/>
          <input type="search" className="sr-cerca" aria-label={t("Cerca spesa")} placeholder={t("Cerca spesa, categoria o commessa")} value={cerca} onChange={e=>{cercaPer(e.target.value);mostra(30);}}/>
        </div>
        {elenco.isError ? <button className="sr-btn" onClick={()=>void elenco.refetch()}>{t("Archivio non disponibile. Riprova")}</button> :
        elenco.isLoading ? <p role="status">{t("Caricamento spese…")}</p> : <>
          <div className="sr-totali">
            {filtri.map(([id,nome,Icona])=><button key={id} aria-pressed={id===filtro} onClick={()=>{filtra(id);mostra(30);}}>
              <span><Icona size={16}/>{t(nome)}</span><strong>{euro(righe.reduce((n,r)=>id==="tutte"||ambitoSpesa(r)===id?n+centesimiSpesa(r):n,0)/100)}</strong>
            </button>)}
          </div>
          <div className="sr-scheda">
            <h3>{t("Archivio del mese")} · {trovate.length}</h3>
            {!trovate.length && <p>{t("Nessuna spesa per questa selezione.")}</p>}
            {trovate.slice(0,limite).map(r=><div key={r.id} className="sr-riga">
              <button aria-expanded={aperto===r.id} onClick={()=>espandi(aperto===r.id?undefined:r.id)}>
                <span><b>{r.name}</b><small>{(r.documento_data||r.due_date).split("-").reverse().join("/")} · {r.category==="spese_cantiere"?t("Dal personale"):r.category || t("Altro")}</small></span>
                <span className="sr-dove">{dove(r)}</span>
                <span className="sr-somma"><b>{euro(centesimiSpesa(r)/100)}</b><small>{t(r.is_paid?"Pagata":"Da pagare")}</small></span>
              </button>
              {aperto===r.id && <div className="sr-dettaglio">
                <Link className="underline" to={`/azienda/costi?tab=spese-variabili&costo=${r.id}`}>{t("Apri costo")}</Link>
                {r.category==="spese_cantiere" && approva && (ricevutaPersonale.isError ?
                  <button className="underline" onClick={()=>void ricevutaPersonale.refetch()}>{t("Ricevuta non disponibile. Riprova")}</button> :
                  ricevutaPersonale.data && <a className="underline" href={ricevutaPersonale.data} target="_blank" rel="noopener noreferrer">{t("Apri scontrino del dipendente")}</a>)}
                {esito?.allegatoMancante && esito.id===r.id ? null : documenti(r.id)}
              </div>}
            </div>)}
            {limite<trovate.length && <button className="sr-btn" onClick={()=>mostra(limite+30)}>{t("Carica altre spese")}</button>}
          </div>
        </>}
      </>}
    </>}
  </section>;
}
