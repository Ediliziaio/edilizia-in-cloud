import {calcolaEnergyFlows} from "../../../supabase/functions/_shared/fvCalcoli";
import {stimaPdf,type StimaVoce} from "@/lib/fotovoltaico/stimaKit";
import {useQuery as useKitQuery} from "@tanstack/react-query";
import {supabase as catalogoKit} from "@/integrations/supabase/client";
import {leggiKitFv} from "../../../supabase/functions/_shared/fvKitSchede";
import type {RigaProva} from "./DistintaProva";
import {costruisciPagineSchedeTecniche,pagineDaSchede,inserisciPagineSchede} from "@/lib/fotovoltaico/schedeTecnichePreventivo";
import type {CampioneEditorFv} from "./FvPersonalizzazionePagine";
import { useGoogleMapsDocumentoFv } from "@/hooks/useGoogleMapsDocumentoFv";
// ─────────────────────────────────────────────────────────────────────────────
// FvTemplatePreviewDialog — anteprima COMPLETA del preventivo Fotovoltaico
// dentro l'editor template (parità col modulo Serramenti). Renderizza lato client
// la stessa funzione del PDF (`renderFvPdfHtml`, già pura e condivisa con la edge
// function) usando dati cliente/impianto DEMO + il template live in editing.
// Le immagini (cover, foto team, recensioni) sono percorsi nel bucket privato:
// si firmano prima di comporre l'HTML, e nell'iframe il link firmato basta
// (niente base64 per l'anteprima).
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  badgeGaranzieDalSito,
  fotoBlocchiDalSito,
  fotoPagineDalSito,
  renderFvPdfHtml,
  type FvPdfTemplateData,
} from "../../../supabase/functions/_shared/fvHtmlTemplate";
import { coloriFotovoltaico } from "../../../supabase/functions/_shared/temaColori";
import { useFileRiservato, useImmaginiModelloFirmate } from "@/hooks/useFileRiservati";
import { CAMPI_IMMAGINE_FOTOVOLTAICO } from "@/lib/storage/immaginiModelloPdf";
import { buildFvPreviewBase } from "@/lib/moduli-vendita/fvPreviewData";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Dati cliente/impianto di esempio: riempiono le pagine "dato-dipendenti"
 *  (investimento, scenario, flussi). Le pagine template-dipendenti (cover, chi
 *  siamo, recensioni, garanzie, condizioni) riflettono il template in editing. */
// Shared intervention-aware demonstration data.

export default function FvTemplatePreviewDialog({
  open,
  onOpenChange,
  form: formSalvato,
  companyId, phone, email, companyName, coloriAzienda,
  logoUrl: logoSalvato,
  renderCampione, affiancato,kitDemo,manuale,layoutTetto,
}: {
  layoutTetto?: unknown;
  affiancato?:boolean;
  manuale?:RigaProva[];
  kitDemo?:{stima?:StimaVoce[];servizi?:Array<{tipo:string;descrizione:string;quantita:number;prezzo_vendita:number;note_operative:string|null}>;id:string;nome:string;kwp:number;kwh:number;iva:number;totale:number;extra?:Array<{unita_misura?:string;descrizione:string;quantita:number}>};
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Lo stato corrente del template in editing (FvTemplate). */
  form: Record<string, unknown>;
  companyId?: string | null;
  /** I due colori di «Personalizzazione»: valgono finché il modello non ne sceglie di suoi, come nel PDF. */
  coloriAzienda?: { brand_primary_color?: string | null; brand_secondary_color?: string | null } | null;
  phone?: string | null;
  email?: string | null;
  companyName?: string | null;
  logoUrl?: string | null;
  renderCampione?:(form:Record<string,unknown>)=>CampioneEditorFv;
}) {
  const t = useT();
  // Immagini del modello: percorsi nel bucket privato, firmati solo mentre il
  // dialogo è aperto (vedi supabase/functions/_shared/immaginiModelloPdf.ts).
  const form = useImmaginiModelloFirmate(open ? formSalvato : null, CAMPI_IMMAGINE_FOTOVOLTAICO);
  const logoUrl = useFileRiservato(open ? logoSalvato : null) || null;
  const {data:voci}=useKitQuery({queryKey:["fv-kit-prodotti",companyId,kitDemo?.id],enabled:!!(companyId&&kitDemo&&affiancato),queryFn:()=>leggiKitFv(catalogoKit,companyId!,kitDemo?.id)});
  const marchio = coloriAzienda?.brand_primary_color ?? null;
  const secondoColore = coloriAzienda?.brand_secondary_color ?? null;
  const html = useMemo(() => {
    if (!open) return "";
    if(renderCampione)return renderCampione(form??{}).html;
    const base = buildFvPreviewBase(form as FvPdfTemplateData["template"]);
    const f = form ?? {};
    const str = (k: string) => {
      const v = f[k];
      return typeof v === "string" && v.trim() ? v : undefined;
    };
    const data: FvPdfTemplateData = {
      ...base,
      ...(affiancato?{cliente:{...base.cliente,indirizzo:"Piazza Duca d’Aosta 1",cap:"20124"}}:{}),
      azienda: {
        ...base.azienda, company_id: companyId,
        name: str("ragione_sociale") || companyName || base.azienda.name,
        phone: str("contatto_telefono") || phone || base.azienda.phone,
        email: str("contatto_email") || email || base.azienda.email,
        website: str("url_sito") || base.azienda.website,
      },
      // Tutti i campi configurabili (cover, chi siamo, recensioni, garanzie,
      // FAQ, condizioni, ordine pagine…) vivono nella form con gli stessi nomi.
      template: {
        ...(f as FvPdfTemplateData["template"]),
        ...coloriFotovoltaico(f, { brand_primary_color: marchio, brand_secondary_color: secondoColore }),
        logo_url: (str("logo_url") ?? logoUrl ?? null) as string | null,
      },
      // Le foto dei blocchi accesi, dal sito o già firmate: come le vedrà il cliente.
      blocchi_foto: typeof window !== "undefined" ? fotoBlocchiDalSito(window.location.origin, f as FvPdfTemplateData["template"]) : null,
      badge_garanzie: typeof window !== "undefined" ? badgeGaranzieDalSito(window.location.origin) : null,
      foto_pagine: typeof window !== "undefined" ? fotoPagineDalSito(window.location.origin, f as FvPdfTemplateData["template"]) : null,
    };
    try {
      if(kitDemo&&voci&&affiancato){
        const {nome,kwp,kwh,iva,totale}=kitDemo;
        data.bundle={nome,fv_kwp:kwp,fv_accumulo_kwh:kwh,voci:[...(!voci.length?stimaPdf(kitDemo.stima??[]):[]),...voci.map(v=>({descrizione:v.nome,dettaglio:v.descrizione,unita:v.unita,quantita:v.quantita,foto:v.foto})),...(kitDemo.extra??[]).map(e=>({descrizione:"Extra · "+e.descrizione,unita:e.unita_misura,quantita:e.quantita}))]};
        data.componenti=[];
        if(manuale?.length){
          data.bundle=null;
          if(kitDemo.servizi)data.servizi=kitDemo.servizi;
          data.componenti=manuale.flatMap((v,i)=>v.quantita?[{categoria:v.categoria??["pannello","inverter","accumulo"][i]??"extra",descrizione:v.nome+(v.stimato?" (stima)":"")+" · "+(v.prezzo*v.quantita).toLocaleString("it-IT")+" € + IVA",quantita:v.quantita,unita:v.unita,articolo_descrizione_estesa:v.dettaglio,image_url:v.foto}]:[]);
        }
        data.progetto={...data.progetto,layout_overlay:layoutTetto,numero:kitDemo.stima?.length?"STIMA · DA VERIFICARE":"FV-DEMO · SIMULAZIONE",creato_il:new Date().toISOString(),potenza_kwp:kwp,numero_pannelli:manuale?.[0]?.quantita??kitDemo.stima?.[0]?.quantita??voci.find(v=>/pannell|modulo|titan/i.test(v.nome))?.quantita??0,has_accumulo:kwh>0,capacita_accumulo_kwh:kwh};
        data.costi={prezzo_vendita_iva_inclusa:totale,iva_perc:iva,detrazione_eur:0,detrazione_perc:0,costo_netto_dopo_detrazione:totale};
        data.finanziamento=null;
        const input={potenza_kwp:kwp,has_accumulo:kwh>0,capacita_accumulo_kwh:kwh,consumo_annuo_kwh:data.progetto.consumo_annuo_kwh,ore_sole_annue:data.progetto.ore_sole_annue,profilo_consumo:data.progetto.profilo_consumo??"misto"};
        data.flows=calcolaEnergyFlows(input);
        data.flows_senza_accumulo=kwh>0?calcolaEnergyFlows({...input,has_accumulo:false,capacita_accumulo_kwh:0}):null;
        const risparmio=data.flows.autoconsumo_kwh*data.progetto.costo_kwh_attuale;
        data.scenario={risparmio_mensile_eur:risparmio/12,risparmio_anno1_eur:risparmio,risparmio_25_anni_eur:risparmio*25,payback_anni:risparmio>0?totale/risparmio:null,npv_25_anni:0,cassa_anno_per_anno:Array.from({length:26},(_,anno)=>({anno,cumulato:anno*risparmio-totale}))};
        data.azienda.phone=phone||str("contatto_telefono")||"";
        data.azienda.email=email||str("contatto_email")||"";
        data.azienda.website=str("url_sito")||"";
        data.azienda.vat_number="";
      }
      return renderFvPdfHtml(data);
    } catch (e) {
      return `<div style="padding:40px;font-family:sans-serif;color:#b91c1c">Anteprima non disponibile: ${String(
        e,
      )}</div>`;
    }
  }, [open, form, companyId, phone, email, companyName, logoUrl,renderCampione,affiancato,kitDemo,voci,manuale,layoutTetto,marchio,secondoColore]);
  const mappe = useGoogleMapsDocumentoFv(html);

  const famiglie=manuale?.flatMap(r=>r.id&&r.quantita?[r.id]:[])??[];
  if(!voci?.length&&kitDemo?.stima)famiglie.push(...kitDemo.stima.flatMap(r=>r.id?[r.id]:[]));
  const allegati=useKitQuery({
    queryKey:["fv-kit-pagine",companyId,kitDemo?.id,famiglie],
    enabled:!!(open&&affiancato&&companyId&&kitDemo),
    retry:false,gcTime:0,staleTime:60000,
    queryFn:async()=>{
     if(!famiglie.length)return costruisciPagineSchedeTecniche([],companyId!,kitDemo?.id);
     const {data,error}=await catalogoKit.from("article_family_documents").select("url,nome,family_id").eq("company_id",companyId!).in("family_id",famiglie).eq("tipo","scheda_tecnica").is("axis_value_id",null).order("created_at");
     if(error)throw error;
     return pagineDaSchede([...new Map(famiglie.flatMap(id=>data.filter(s=>s.family_id===id)).map(s=>[s.url,s])).values()]);
    }
  });
  const completo=useMemo(()=>affiancato&&kitDemo&&voci&&allegati.data?inserisciPagineSchede(html,allegati.data):html,[html,allegati.data,affiancato,kitDemo,voci,manuale,layoutTetto]);
  if(affiancato)return <div className="flex h-[60dvh] min-h-[440px] flex-col">
    <p className="p-2 text-xs">Simulazione con dati di esempio · {kitDemo?(allegati.error?"Schede non disponibili":allegati.isPending?"Preparazione schede…":(completo.match(/class="page"/g)?.length??0)+" pagine, allegati inclusi"):"Modello aziendale"}</p>
    <iframe title="Modello aziendale fotovoltaico" className="min-h-0 w-full flex-1 border-0" srcDoc={completo.replace("</head>","<style>.pdf-action-bar{display:none!important}body{padding:0!important;zoom:.43}.page{margin:0 auto 12px!important}</style></head>")}/></div>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] p-0 overflow-hidden gap-0">
        <DialogHeader className="px-4 py-3 border-b">
          <DialogTitle className="text-base">{t("Anteprima fotovoltaico · dati di esempio")}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            {t("Dati cliente e impianto di esempio. Cover, Chi siamo, recensioni, garanzie, FAQ e condizioni riflettono il tuo template in tempo reale. Il PDF finale può variare leggermente.")}
          </p>
        </DialogHeader>
        {mappe.errore && <p role="alert" className="bg-orange-50 px-4 py-2 text-xs">{mappe.errore}</p>}
        <iframe
          srcDoc={html.replace("</head>", "<style>@media screen{.pdf-action-bar{display:none!important}body{padding:0!important}.page{box-shadow:none}}</style></head>")}
          onLoad={e => mappe.carica(e.currentTarget.contentDocument)}
          title={t("Anteprima preventivo Fotovoltaico")}
          className="w-full h-[80vh] border-0 bg-white"
        />
      </DialogContent>
    </Dialog>
  );
}
