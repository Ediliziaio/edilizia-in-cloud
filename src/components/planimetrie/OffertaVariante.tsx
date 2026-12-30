import { FabbisognoMateriali } from "./FabbisognoMateriali";
import { ConfrontoVisteVarianti } from "./ConfrontoVisteVarianti";
import { BudgetOfferta } from "./BudgetOfferta";
import { importoRigaPianta, leggiPrezzoEuro } from "@/lib/planimetrie/preventivoDaPianta";
import { useCallback, useMemo, useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { studioVariante, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { useFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import { conPrezziProposti, tipiDaCercare } from "@/lib/planimetrie/prezziProposti";
import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { offertaVariante } from "@/lib/planimetrie/offertaVariante";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { PreventivoDaPiantaDialog } from "./PreventivoDaPiantaDialog";

type Props = {
  documento: Planimetria;
  variante: string;
  livello: string;
  locale?: string;
  titolo: string;
  versione: number;
  pianta: string;
  cliente?: string | null;
  modifica: boolean;
  leggiScorte?:boolean;
  commessaAcquisti?: string|null;
  mostraMargini?: boolean;
  /** L'azienda della pianta: con questa le voci senza prezzo nascono quotate dal listino o dal prezzario, come nell'editor. */
  companyId?: string;
  verificato: boolean;
  verifica: () => void;
  scegli: (id:string) => void;
};

const euro = (n:number) => n.toLocaleString(intlCampo(), {style:"currency",currency:"EUR"});

export function OffertaVariante(p:Props) {
  const t = useT();
  const [dialogo, apri] = useState(false);
  const [confronto, confronta] = useState(false);
  const [ambito, cambia] = useState(p.locale ? "locale" : "tutto");
  const [limiti, imposta] = useState<Record<string,string>>({});
  const testoBudget = limiti[ambito] ?? "";
  const limite = leggiPrezzoEuro(testoBudget);
  const grezzo = useMemo(()=>studioVariante(p.documento,p.variante),[p.documento,p.variante]);
  const tipi = useMemo(()=>tipiDaCercare(grezzo.righe),[grezzo]);
  const { fonti,pronte } = useFontiPrezzi(p.companyId, tipi, !!p.companyId);
  const quota = useCallback((righe:RigaStudio[])=>p.companyId ? conPrezziProposti(righe,fonti) : righe,[p.companyId,fonti]);
  const studio = useMemo(()=>({...grezzo,righe:quota(grezzo.righe)}),[grezzo,quota]);
  const dati = useMemo(()=>{
    const nomi = new Map<string,string>();
    const varianti = new Map<string,string>();
    for (const l of p.documento.livelli) {
      for (const v of l.proposte) {
        varianti.set(v.id,v.nome);
        if (v.id!==p.variante) continue;
        for (const [id,nome] of nomiAmbienti(v.locali)) nomi.set(JSON.stringify([l.id,id]),nome);
      }
    }
    const piano = p.documento.livelli.find(l=>l.id===p.livello);
    const stanza = p.locale && nomi.get(JSON.stringify([p.livello,p.locale]));
    const opzioni = [
      {id:"tutto", nome:t("Intera variante"), filtro:{}},
      {id:"piano", nome:piano?.nome ?? t("Piano"), filtro:{livelloId:p.livello}},
      ...(stanza ? [{id:"locale",nome:stanza,filtro:{livelloId:p.livello,localeId:p.locale}}] : []),
    ];
    return { varianti, nomi, piano, opzioni };
  },[p.documento,p.variante,p.livello,p.locale,t]);
  const scelta = dati.opzioni.find(o=>o.id===ambito);
  const offerta = useMemo(()=>offertaVariante(studio.righe, scelta?.filtro ?? {}, dati.nomi),[studio,scelta,dati]);
  const alternative = useMemo(()=>confronto ? [...dati.varianti].map(([id,nome])=>{
    const v = id===p.variante ? studio : studioVariante(p.documento,id);
    const proposta = dati.piano?.proposte.find(pr=>pr.id===id);
    const presente = ambito==="tutto" || (ambito==="piano" ? !!proposta : proposta?.locali.some(l=>l.id===p.locale));
    return {id,nome,presente,...offertaVariante(quota(v.righe),scelta?.filtro ?? {},dati.nomi)};
  }) : [],[confronto,dati,studio,quota,p.documento,p.variante,ambito,p.locale,scelta]);
  if (!scelta) return <p role="alert">{t("Seleziona un ambiente presente nella variante.")}</p>;
  const {righe,totale,mancanti,daConfermare,escluse,fuori} = offerta;
  const blocco = !!p.companyId && pronte===false || !p.verificato || !!studio.bagniDaRivedere.length || !!studio.cucineDaRivedere.length;
  const parziale = mancanti + escluse.length > 0;
  const acquisti = p.commessaAcquisti ? {aziendaScorte:p.leggiScorte?p.companyId:undefined,pianta:p.pianta,versione:p.versione,variante:p.variante,commessa:p.commessaAcquisti,verificata:!blocco}:undefined;
  const titolo = [p.titolo,dati.varianti.get(p.variante),ambito==="locale" && dati.piano?.nome,scelta.nome,"v"+p.versione].filter(Boolean).join(" · ");
  return <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm" aria-label={t("Offerta dalla variante")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold">{t("Quali lavori vuoi preventivare?")}</h3>
      <div className="flex min-w-0 flex-wrap gap-1">
        {dati.opzioni.map(o=><Button key={o.id} size="sm" className="max-w-full" variant={ambito===o.id?"scelta":"outline"}
          aria-pressed={ambito===o.id} disabled={dialogo} onClick={()=>cambia(o.id)}><span className="truncate">{o.nome}</span></Button>)}
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3" aria-live="polite">
      <div>
        <p className="text-xs text-muted-foreground">{parziale?t("Imponibile parziale"):t("Imponibile della selezione")}</p>
        <strong className="text-xl tabular-nums">{righe.length>mancanti ? euro(totale) : t("Da definire")}</strong>
      </div>
      <p>{t("Con prezzo")} <b>{righe.length-mancanti}</b> · {t("Da quotare")} <b>{mancanti}</b>{!!daConfermare && <> · {t("Prezzi da confermare")} <b>{daConfermare}</b></>} · {t("Escluse")} <b>{escluse.length}</b> · {t("Fuori selezione")} <b>{fuori}</b></p>
      {!!p.companyId && pronte===false ? <Button disabled>Caricamento…</Button> : blocco ? <Button variant="outline" onClick={p.verifica}>{t("Verifica il progetto")}</Button> :
        p.modifica && <Button disabled={!righe.length} onClick={()=>apri(true)}>{t("Controlla e crea offerta")}</Button>}
    </div>
    <div className="grid gap-3 sm:grid-cols-2 sm:items-center">
      <label className="text-xs">{t("Budget della selezione senza IVA (€) · simulazione")}
        <input value={testoBudget} onChange={e=>imposta({...limiti,[ambito]:e.target.value})} inputMode="decimal"
          className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" placeholder={t("Facoltativo")}/>
      </label>
      {testoBudget && !limite && <p role="alert">{t("Inserisci un budget positivo con al massimo due decimali.")}</p>}
      {righe.length>mancanti && <BudgetOfferta limite={limite} importo={totale} incompleto={parziale}/>}
    </div>
    <p className="text-xs text-muted-foreground">{t("Quantità e prezzi della variante salvata. Le modifiche fatte solo nel computo cloud restano separate.")}
      {ambito==="locale" && " "+t("Solo voci collegate direttamente a questo ambiente. Per muri, aperture e reti comuni controlla il piano.")}</p>
    {offerta.arrotondamento !== 0 && <p role="status">{t("Scarto dovuto a quantità e prezzi arrotondati a due decimali")} {euro(offerta.arrotondamento)}</p>}
    {!righe.length && <p role="status">{t("Nessuna quantità disponibile per questa selezione.")}</p>}
    {!!(righe.length+escluse.length) && <details>
      <summary className="cursor-pointer font-medium">{t("Verifica quantità ed esclusioni")}</summary>
      <ul className="mt-2 max-h-64 divide-y overflow-auto text-xs">
        {righe.map(r=><li className="flex flex-wrap justify-between gap-2 py-2" key={r.chiave}>
          <span>{r.stanza} · {r.nome}{r.stimata && " · "+t("Quantità stimata")}{r.fonte && <span className="block text-muted-foreground">{r.fonte}</span>}</span>
          <span className="tabular-nums">{r.quantita.toLocaleString(intlCampo())} {r.unita} · {r.inclusa ? euro(r.prezzo)+" = "+euro(importoRigaPianta(r)) : t("Da quotare")}</span>
        </li>)}
        {escluse.map(({voce,motivo},i)=><li className="py-2 text-orange-700" key={i}>{voce.piano} · {voce.descrizione} — {t(motivo)}</li>)}
      </ul>
    </details>}
    {p.companyId && <div role="status" className="text-xs text-muted-foreground">
      {!!p.companyId && pronte===false?"Caricamento dei prezzi…":<>Fonti per le righe della selezione · {fonti.prezzarioNome??"Nessuna edizione regionale abbinata"}
        <p>Listino aziendale {righe.filter(r=>r.fonte==="Listino aziendale").length} · Prezzario {righe.filter(r=>r.fonte?.startsWith("Prezzario ")).length} · Indicative {righe.filter(r=>r.fonte?.startsWith("Prezzo indicativo")).length} · Senza prezzo {mancanti}</p></>}
    </div>}
    {dati.varianti.size>1 && <details onToggle={e=>confronta(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">{t("Confronta le varianti")} · {scelta.nome}</summary>
      {confronto && <ConfrontoVisteVarianti key={JSON.stringify([p.variante,p.versione,ambito,p.livello,p.locale])}
        documento={p.documento} livello={p.livello} variante={p.variante} locale={ambito==="locale"?p.locale:undefined}/>}
      {alternative.map(a=>!a.presente ? <p key={a.id} className="py-2">{a.nome} · {t("Selezione assente nella variante")}</p> : <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
        <b>{a.nome}</b><span>{a.righe.length>a.mancanti ? euro(a.totale) : t("Da definire")} · {t("Da quotare")} {a.mancanti} · {t("Escluse")} {a.escluse.length}</span>
        {a.righe.length>a.mancanti && !!limite && <div className="min-w-40 grow"><BudgetOfferta limite={limite} importo={a.totale} incompleto={!!(a.escluse.length+a.mancanti)}/></div>}
        <Button size="sm" variant="outline" disabled={dialogo||a.id===p.variante} onClick={()=>p.scegli(a.id)}>{a.id===p.variante?t("Attuale"):t("Apri variante")}</Button>
      </div>)}
    </details>}
    {p.modifica && !blocco && <PreventivoDaPiantaDialog versione={p.versione} key={JSON.stringify([p.variante,ambito])} aperto={dialogo} onChiudi={()=>apri(false)}
      acquisti={acquisti} varianteId={p.variante}
      fabbisogno={dialogo && acquisti && ambito==="tutto" && <FabbisognoMateriali rimani
        documento={p.documento} ambito={"progetto:"+p.variante} fonte={acquisti} titolo="Stima materiali della variante"/>}
      mostraMargini={p.mostraMargini} limite={limite} parziale={!!escluse.length} daVariante={righe} titolo={titolo} planimetriaId={p.pianta} contactId={p.cliente}/>}
  </section>;
}
