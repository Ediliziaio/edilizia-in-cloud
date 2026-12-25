import { ConfrontoImpiantiStudio } from "./ConfrontoImpiantiStudio";
import { CompletaVoceStudioDialog } from "./CompletaVoceStudioDialog";
import { aggiornaVoceStudio } from "@/lib/planimetrie/completaVoceStudio";
import { FabbisognoMateriali } from "./FabbisognoMateriali";
import { PrevisioneLavori } from "./PrevisioneLavori";
import { previsioneLavori } from "@/lib/planimetrie/previsioneLavori";
import { CorreggiPrezzoLavorazione } from "./CorreggiPrezzoLavorazione";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, Bath, Calculator, ChevronRight, CookingPot, Files, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiComputoCloud } from "@/lib/computo/cloudComputo";
import { PavimentiStudio } from "./PavimentiStudio";
import { differenzeLavorazioni, idComputoStudio, importiLavorazioni, vociNelTotale, percorsoMisuraSullaPianta, studioDaFonte, studioVariante, type AmbitoComputoImpianti, type FonteStudio, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { apriComputoDaVariante } from "@/lib/planimetrie/computoDaVariante";
import { useFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import { conPrezziProposti, fonteDaConfermare, tipiDaCercare } from "@/lib/planimetrie/prezziProposti";
import { dataItaliana, dataPrezziVariante, prezziDaAggiornare, testoDataPrezzi } from "@/lib/planimetrie/dataPrezzi";
import { accessiDellaVariante } from "@/lib/planimetrie/accessiPlanimetria";
import { useSalvaVersionePlanimetria, useVersionePlanimetria, useVersioniPlanimetria } from "@/lib/planimetrie/archivio";
import { percorsoVariantePlanimetria, percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { ambitiDi, eAmbienteInterno, type Planimetria } from "../../../shared/planimetrie/modello.ts";
import { areaPoligono } from "../../../shared/planimetrie/geometria.ts";
import { verificaUrbanisticaAperta } from "../../../shared/planimetrie/urbanistica.ts";
import { ComputoStudioInCommessa } from "./ComputoStudioInCommessa";
import { TavolaInterattiva } from "./TavolaInterattiva";
import { AccessiProposta } from "./AccessiProposta";
import { SpostaBagnoDialog } from "./SpostaBagnoDialog";
import { localiPerSpostamento } from "@/lib/planimetrie/spostamentoBagno";
import { localiPerSpostareCucina } from "@/lib/planimetrie/spostamentoCucina";
import { SpostaCucinaDialog } from "./SpostaCucinaDialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const num = (n: number) => n.toLocaleString(intlCampo(), {maximumFractionDigits:2});
const sup = (n: number) => `${num(n)} m²`;
const euro = () => new Intl.NumberFormat(intlCampo(), {style:"currency",currency:"EUR"});

/** Le righe per capitolo (nuova costruzione: «01 Opere provvisionali»…) o per fase, con l'importo. */
function capitoliStudio(righe: readonly RigaStudio[]) {
  const per = new Map<string, RigaStudio[]>();
  for (const r of righe) {
    const nome = /^\d\d /.test(r.gruppo) ? r.gruppo : r.fase;
    per.set(nome, [...(per.get(nome) ?? []), r]);
  }
  return [...per].sort(([a], [b]) => (/^\d\d /.test(a) && /^\d\d /.test(b) ? a.localeCompare(b) : 0))
    .map(([nome, righe]) => ({ nome, righe, importo: righe.reduce((s, r) => s + (r.quantita !== null && r.prezzo ? r.quantita * r.prezzo.importo : 0), 0) }));
}

export function StudioImmobiliare({ documento, companyId, planimetriaId, versione, livelloId, orderId, varianteIniziale, onApriSilvio, onFascicolo, onVarianteSalvata }: {
  documento: Planimetria; companyId: string; planimetriaId: string; versione: number; livelloId: string; orderId: string | null;
  varianteIniziale?: string; onApriSilvio?: (ambito: string) => void; onFascicolo?: (ambito: string) => void;
  onVarianteSalvata?: (ambito: string, livelloId: string, versione: number) => void;
}) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const varianti = ambitiDi(documento).filter(v => v.propostaId !== null);
  const [variante, setVariante] = useState(varianteIniziale && varianti.some(v => v.propostaId === varianteIniziale) ? varianteIniziale : varianti[0]?.propostaId ?? "");
  const [confronto, setConfronto] = useState(() => {
    const base = documento.livelli.flatMap(l => l.proposte).find(p => p.id === variante)?.alternativaDi;
    return base && varianti.some(v => v.propostaId === base) ? base : "fatto";
  });
  const [modoImpianti, setModoImpianti] = useState<AmbitoComputoImpianti>("integrazione");
  const chiaveComputo = `${versione}:${variante}:${modoImpianti}`;
  const studioGrezzo = useMemo(() => variante ? studioVariante(documento,variante,modoImpianti) : null,[documento,variante,modoImpianti]);
  const bilocali = documento.livelli.some(l => l.proposte.some(p => p.id === variante && p.distribuzioneBilocali));
  const altroGrezzo = useMemo(() => confronto !== variante ? studioVariante(documento,confronto === "fatto" ? null : confronto,modoImpianti) : null,[documento,confronto,variante,modoImpianti]);
  // Le voci senza prezzo nascono quotate (listino dell'azienda, prezzario di zona, prezzo indicativo): solo per chi vede gli importi.
  const tipiPrezzi = useMemo(() => tipiDaCercare([...(studioGrezzo?.righe ?? []), ...(altroGrezzo?.righe ?? [])]),[studioGrezzo,altroGrezzo]);
  const { fonti: fontiPrezzi, pronte: fontiPronte } = useFontiPrezzi(companyId, tipiPrezzi, permessi.canViewPreventivi && effectiveCompany?.id === companyId);
  const puoLeggerePrezzi = !!permessi.canViewPreventivi && effectiveCompany?.id === companyId;
  const studio = studioGrezzo;
  const altro = altroGrezzo;
  // Le stesse righe e gli stessi prezzi dell'editor, del computo e del fascicolo. Senza permesso restano le sole quantità.
  const [quotate, quotateAltro] = useMemo(() => [studio, altro].map(s => !s ? [] : puoLeggerePrezzi ? conPrezziProposti(s.righe, fontiPrezzi) : s.righe), [studio, altro, puoLeggerePrezzi, fontiPrezzi]);
  const [voceAttiva, setVoceAttiva] = useState<RigaStudio | null>(null);
  const accessi = useMemo(()=>accessiDellaVariante(documento,variante),[documento,variante]);
  const [computi, setComputi] = useState<Record<string,string>>({});
  const [occupato, setOccupato] = useState(false);
  const [spostaBagno, setSpostaBagno] = useState(false);
  const [spostaCucina, setSpostaCucina] = useState(false);
  const salvaVersione = useSalvaVersionePlanimetria();
  const [errore,setErrore] = useState("");
  const [mostraRevisioni,setMostraRevisioni] = useState(false);
  const [revisioneConfronto,setRevisioneConfronto] = useState<number>();
  const [versioniRiprese,setVersioniRiprese] = useState<Record<string,number>>({});
  const inCorso = useRef(false);
  const titolo = varianti.find(v => v.propostaId === variante)?.nome ?? "Variante";
  const abilitata = effectiveCompany?.id === companyId && !!user?.id && !permessi.solaLettura;
  const puoComputo = abilitata && permessi.canEditPreventivi;
  // Il prezzo corretto a mano va nel listino dell'azienda: vale anche per le altre piante.
  const puoCorreggerePrezzi = puoComputo && permessi.canViewPreventivi;
  const puoSimulare = abilitata && (permessi.isAdmin || permessi.canViewMargins);
  const fonte = { planimetriaId, versione, varianteId:variante, modoImpianti };
  const bozzaEsistente = useQuery({
    queryKey:["computo-studio",companyId,planimetriaId,versione,variante,modoImpianti],
    enabled:abilitata && (permessi.canViewPreventivi || puoComputo) && !!variante,
    queryFn:async()=>{
      const id = await idComputoStudio(fonte);
      return await leggiComputoCloud(companyId,id) ? id : null;
    },
  });
  const idBozza = computi[chiaveComputo] || bozzaEsistente.data;
  // Il computo generato tiene i prezzi del giorno in cui è nato: si confrontano con quelli di oggi.
  const prezziComputo = useQuery({
    queryKey:["computo-studio-prezzi",companyId,idBozza],
    enabled:!!idBozza && permessi.canViewPreventivi && abilitata,
    queryFn:async()=>(await leggiComputoCloud(companyId,idBozza!,{includiCosti:false}))?.bozza ?? null,
  });
  const aperte = verificaUrbanisticaAperta(documento.urbanistica,variante,versione);
  const revisioni = useVersioniPlanimetria(mostraRevisioni ? planimetriaId : null);
  const precedenti = revisioni.data?.filter(r=>r.numero<versione) ?? [];
  const versioneConfronto = revisioneConfronto ?? precedenti[0]?.numero;
  const precedente = useVersionePlanimetria(mostraRevisioni ? planimetriaId : null,versioneConfronto);
  const differenze = useMemo(()=>{
    const d = precedente.data?.documento;
    if (!mostraRevisioni || !studio || !d?.livelli.some(l=>l.proposte.some(p=>p.id===variante))) return null;
    return differenzeLavorazioni(studioVariante(d,variante,modoImpianti).righe,studio.righe);
  },[precedente.data,mostraRevisioni,studio,variante,modoImpianti]);
  const scaricaComputo = async (formato: "pdf" | "xlsx") => {
    if (inCorso.current || !variante) return;
    inCorso.current = true;
    setOccupato(true);
    setErrore("");
    try {
      const { scaricaComputoPlanimetria } = await import("@/lib/planimetrie/computoPlanimetriaExport");
      await scaricaComputoPlanimetria(documento, { varianteId: variante, versione, modoImpianti, includiPrezzi: puoLeggerePrezzi, fontiPrezzi: puoLeggerePrezzi ? fontiPrezzi : undefined }, formato);
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Computo non disponibile.")); }
    finally { inCorso.current = false; setOccupato(false); }
  };
  const salva = async () => {
    if (!studio?.righe.length || !puoComputo || !user || inCorso.current) return;
    inCorso.current = true;
    setOccupato(true);
    setErrore("");
    try {
      const { id, precedente } = await apriComputoDaVariante(companyId,user.id,fonte, permessi);
      if (precedente) setVersioniRiprese(p=>({...p,[chiaveComputo]:precedente}));
      setComputi(p => ({ ...p, [chiaveComputo]:id }));
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Computo non disponibile.")); }
    finally { inCorso.current = false; setOccupato(false); }
  };
  const fonteFatto: FonteStudio = { planimetriaId, versione, varianteId: "fatto", lavoroFatto: "pavimenti" };
  const haPavimenti = useMemo(() => studioDaFonte(documento, { planimetriaId, versione, varianteId: "fatto", lavoroFatto: "pavimenti" }).righe.length > 0,
    [documento, planimetriaId, versione]);
  const bozzaFatto = useQuery({
    queryKey: ["computo-studio-fatto", companyId, planimetriaId, versione, "pavimenti"],
    enabled: abilitata && (permessi.canViewPreventivi || puoComputo) && haPavimenti,
    queryFn: async () => {
      const id = await idComputoStudio(fonteFatto);
      return await leggiComputoCloud(companyId, id) ? id : null;
    },
  });
  const idBozzaFatto = computi[`fatto:pavimenti:${versione}`] || bozzaFatto.data;
  const salvaPavimentiFatto = async () => {
    if (!puoComputo || !user || inCorso.current) return;
    inCorso.current = true;
    setOccupato(true);
    setErrore("");
    try {
      const { id } = await apriComputoDaVariante(companyId, user.id, fonteFatto, permessi);
      setComputi(p => ({ ...p, [`fatto:pavimenti:${versione}`]: id }));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : t("Computo non disponibile."));
    } finally {
      inCorso.current = false;
      setOccupato(false);
    }
  };
  const percorsoSimulatore = (modello: "sviluppo" | "compravendita") => `/azienda/ordini/simulatore?${new URLSearchParams({ planimetria:planimetriaId, versione:String(versione), variante, modello })}`;
  const piano = documento.livelli.find(l=>l.id===livelloId) ?? documento.livelli[0];
  const opzioniBagno = localiPerSpostamento(piano);
  const puoSpostareBagno = !!onVarianteSalvata && opzioniBagno.destinazioni.some(d => opzioniBagno.origini.some(o => o.id !== d.id));
  const opzioniCucina = localiPerSpostareCucina(piano,variante || undefined);
  const puoSpostareCucina = !!onVarianteSalvata && opzioniCucina.origini.length > 0 && opzioniCucina.destinazioni.length > 0;
  const localiDaRivedere = [...new Set([...(studio?.bagniDaRivedere ?? []), ...(studio?.cucineDaRivedere ?? [])])];
  const badgeQuantita = studio?.righe.filter(r => r.quantita === null).length ?? 0;
  const riscontriDwgAperti = documento.livelli.flatMap(livello => (livello.controlloDwg ?? []).flatMap(r =>
    r.stato === "da_rivedere" && r.modifica && studio?.righe.some(voce =>
      voce.livelloId === livello.id && voce.riferimento?.tipo === "locale" && voce.riferimento.id === r.modifica.localeId)
      ? [{ livello, riscontro: r }] : []));
  const primoRiscontroDwg = riscontriDwgAperti[0];
  const nome = (id: string) => id==="fatto" ? t("Stato di fatto") : varianti.find(v=>v.propostaId===id)?.nome ?? t("Variante");
  const metriche = useMemo(()=>{
    return [variante,confronto].map(id=>{
      const locali = documento.livelli.flatMap(l=>l.proposte.find(p=>p.id===id)?.locali ?? l.fatto.locali).filter(eAmbienteInterno);
      return {superficie:locali.reduce((m,l)=>m+areaPoligono(l.contorno)/10_000,0),ambienti:locali.length};
    });
  },[documento,variante,confronto]);
  const colonne: Array<{etichetta:string; formatta?:(n:number)=>string; valori:[number|null,number|null]; parziale?:boolean}> = [
    {etichetta:t("Superficie interna netta"),formatta:sup,valori:[metriche[0].superficie,metriche[1].superficie]},
    {etichetta:t("Ambienti"),valori:[metriche[0].ambienti,metriche[1].ambienti]},
    {etichetta:t("Lavorazioni"),valori:[studio?.righe.length ?? 0,altro?.righe.length ?? 0]},
  ];
  if (studio?.muriMq || altro?.muriMq) colonne.push({etichetta:t("Ingombro dei nuovi tramezzi"),formatta:sup,valori:[studio?.muriMq??0,altro?.muriMq??0]});
  if (studio?.unita.length || altro?.unita.length) {
    colonne.push({etichetta:t("Unità assegnate"),valori:[studio?.unita.length??0,altro?.unita.length??0]});
    colonne.push({etichetta:t("Parti comuni interne"),formatta:sup,valori:[studio?.comuni??0,altro?.comuni??0]});
    if (studio?.esterniComuni || altro?.esterniComuni) colonne.push({etichetta:t("Spazi comuni esterni e cavedi"),formatta:sup,valori:[studio?.esterniComuni??0,altro?.esterniComuni??0]});
    if (studio?.senzaUnita || altro?.senzaUnita) colonne.push({etichetta:t("Superficie da assegnare"),formatta:sup,valori:[studio?.senzaUnita??0,altro?.senzaUnita??0]});
  }
  // Costo completo e durata delle due soluzioni a confronto: solo a chi vede i prezzi.
  const previsioni = useMemo(() => [quotate, quotateAltro].map(righe => puoLeggerePrezzi && righe.length ? previsioneLavori(righe) : null), [quotate, quotateAltro, puoLeggerePrezzi]);
  const importoVariante = importiLavorazioni(vociNelTotale(quotate));
  const importoConfronto = importiLavorazioni(vociNelTotale(quotateAltro));
  const costiParziali = [importoVariante, importoConfronto].some(i => i.daQuotare || i.daMisurare);
  if (studio?.righe.length || altro?.righe.length) {
    if (puoLeggerePrezzi) colonne.push({etichetta:t("Importo delle voci valorizzate"),formatta:(n:number)=>euro().format(n),
      valori:[studio?.righe.length ? importoVariante.importo : null,altro?.righe.length ? importoConfronto.importo : null],parziale:costiParziali});
    if (puoLeggerePrezzi) colonne.push({etichetta:t("Voci da quotare"),valori:[importoVariante.daQuotare,importoConfronto.daQuotare]});
    const daConfermare = [quotate, quotateAltro].map(righe => righe.filter(r => fonteDaConfermare(r.prezzo?.fonte)).length) as [number, number];
    if (puoLeggerePrezzi && daConfermare.some(Boolean)) colonne.push({etichetta:t("Prezzi da confermare"),valori:daConfermare});
    colonne.push({etichetta:t("Quantità da completare"),valori:[importoVariante.daMisurare,importoConfronto.daMisurare]});
    const indicative = (s: typeof studio) => s?.righe.filter(r => r.quantita !== null && r.stimata).length ?? 0;
    const valoriIndicativi: [number,number] = [indicative(studio),indicative(altro)];
    if (valoriIndicativi.some(Boolean)) colonne.push({etichetta:t("Quantità indicative"),valori:valoriIndicativi});
    // Confronto fra due soluzioni: non basta l'importo dei lavori, servono il costo con gli
    // extra (cantiere, pratica, sicurezza, imprevisti) e i giorni. Stesse regole del pannello.
    if (previsioni.some(p => p && p.lavori > 0)) {
      colonne.push({etichetta:t("Costo previsto, con i costi in più"),formatta:(n:number)=>euro().format(n),
        valori:[previsioni[0]?.totale ?? null,previsioni[1]?.totale ?? null],parziale:costiParziali});
      colonne.push({etichetta:t("Durata prevista in giorni"),valori:[previsioni[0]?.giorniCalendario ?? null,previsioni[1]?.giorniCalendario ?? null]});
    }
  }
  // A che giorno sono i prezzi di ciascuna soluzione, e quali il listino ha cambiato da allora.
  const datePrezzi = [studio, altro].map((s, i) => s && puoLeggerePrezzi
    ? dataPrezziVariante(documento, [variante, confronto][i] === "fatto" ? null : [variante, confronto][i], s.righe) : null);
  const daAggiornare = [studio, altro].map(s => s && puoLeggerePrezzi && fontiPronte ? prezziDaAggiornare(s.righe, fontiPrezzi) : []);
  const computoDaAggiornare = useMemo(() => {
    const bozza = prezziComputo.data;
    if (!bozza || !studioGrezzo || !fontiPronte) return [];
    const righe = new Map(studioGrezzo.righe.map(r => [r.id, r]));
    return prezziDaAggiornare(bozza.voci.flatMap(v => {
      const r = righe.get(v.id), importo = Number(v.prezzo.replace(",", "."));
      return r && v.prezzo.trim() && Number.isFinite(importo) ? [{ ...r, prezzo: { importo, fonte: v.fonte } }] : [];
    }), fontiPrezzi);
  }, [prezziComputo.data, studioGrezzo, fontiPronte, fontiPrezzi]);
  const statoVerifica = (id: string) => id === "fatto" ? "—"
    : verificaUrbanisticaAperta(documento.urbanistica,id,versione) ? t("Da completare") : t("Verificate sulla fonte");

  const selezionaVariante = (valore: string) => {
    setErrore("");
    if (valore===confronto) setConfronto(variante || "fatto");
    setVariante(valore);
  };
  const tavola = (id: string, intestazione: ReactNode) => {
    const muri=piano.proposte.find(p=>p.id===id)?.muri;
    const muriNuovi=muri?.filter(m=>m.stato==="nuovo").map(m=>m.id);
    const demolizioni=muri?.filter(m=>m.stato==="da_demolire");
    const esito = id === "fatto" || id === variante ? studio : altro;
    const localiInEvidenza = [...(esito?.bagni ?? []), ...(esito?.cucine ?? [])].filter(b => b.livelloId === piano.id)
      .map(b => id === "fatto" ? b.origine.id : b.nuovo.id);
    const fonteTavola = {planimetriaId,versione,varianteId:id === "fatto" ? "" : id};
    return (
    <figure className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm">
      <figcaption className="flex min-h-[66px] flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        {intestazione}
        <div className="space-y-1 text-right text-xs text-muted-foreground">
          <p>{piano.nome}</p>
          {!!muriNuovi?.length && <p className="flex items-center gap-1.5 font-medium text-teal-800 dark:text-teal-200"><span className="h-0.5 w-3 rounded bg-teal-700" aria-hidden="true"/>{t("Nuove pareti")}</p>}
          {!!demolizioni?.length && <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-200"><span className="w-3 border-t-2 border-dashed border-amber-700" aria-hidden="true"/>{t("Da demolire")}</p>}
        </div>
      </figcaption>
      <TavolaInterattiva key={livelloId+":"+id} documento={documento} ambito={id==="fatto" ? "fatto" : "progetto:"+id} livelloId={piano.id} comandi
        className="h-[clamp(245px,39vh,475px)]" evidenzaMuri={muriNuovi} evidenzaDemolizioni={demolizioni} evidenzaLocali={localiInEvidenza}/>
      <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2">
        <Button asChild variant="outline" size="sm"><Link to={percorsoVariantePlanimetria(fonteTavola,{livello:piano.id})}>{t("Tavola e 3D")}</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link to={percorsoVariantePlanimetria(fonteTavola,{livello:piano.id,esporta:"pdf"})}>{t("Esporta PDF")}</Link></Button>
        <span className="ml-auto text-xs text-muted-foreground">v{versione}</span>
      </div>
    </figure>
    );
  };

  return <section aria-label={t("Studio immobiliare")} className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{t("Studio immobiliare")}</h2>
        <p className="text-sm text-muted-foreground">{t("Confronta il disegno, le superfici e le lavorazioni.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {puoSpostareBagno && <Button variant="outline" size="sm" onClick={() => setSpostaBagno(true)}><Bath className="h-4 w-4" />{t("Sposta bagno")}</Button>}
        {puoSpostareCucina && <Button variant="outline" size="sm" onClick={() => setSpostaCucina(true)}><CookingPot className="h-4 w-4" />{t("Sposta cucina")}</Button>}
        {onApriSilvio && <Button variant="outline" size="sm" className="gap-2" onClick={()=>onApriSilvio(variante ? "progetto:"+variante : "fatto")}>
          <Sparkles className="h-4 w-4 text-blue-700"/>{studio ? t("Rivedi con Silvio") : t("Proponi una variante con Silvio")}
        </Button>}
      </div>
    </div>
    {studio && puoCorreggerePrezzi && onVarianteSalvata && <PavimentiStudio key={chiaveComputo} documento={documento} variante={variante} righe={studio.righe} quotate={quotate}
      salva={async (aggiornato, r) => {
        const numero = await salvaVersione.mutateAsync({ planimetriaId, documento: aggiornato, versioneAttesa: versione, nota: "Pavimenti · " + r.descrizione });
        onVarianteSalvata("progetto:" + variante, r.livelloId, numero);
      }} />}
    {voceAttiva && puoComputo && onVarianteSalvata && <CompletaVoceStudioDialog riga={voceAttiva} puoPrezzo={puoCorreggerePrezzi}
      editor={percorsiPlanimetrie.modifica(planimetriaId, voceAttiva.livelloId, "progetto:" + variante, voceAttiva.riferimento?.tipo === "muro" ? voceAttiva.riferimento.id : undefined)}
      onClose={() => setVoceAttiva(null)} onVerifica={onFascicolo ? () => { setVoceAttiva(null); onFascicolo("progetto:" + variante); } : undefined}
      onSalva={async scelte => {
        if (scelte.prezzo !== undefined && !puoCorreggerePrezzi) throw new Error("Permesso sui prezzi richiesto.");
        const origine = studioVariante(documento, variante, modoImpianti, false).righe.find(r => r.id === voceAttiva.id && r.livelloId === voceAttiva.livelloId);
        if (!origine) throw new Error("La lavorazione è cambiata. Riapri il computo.");
        const aggiornato = aggiornaVoceStudio(documento, variante, modoImpianti, origine, scelte);
        const numero = await salvaVersione.mutateAsync({ planimetriaId, documento: aggiornato, versioneAttesa: versione, nota: "Computo · " + origine.descrizione });
        onVarianteSalvata("progetto:" + variante, origine.livelloId, numero);
      }} />}
    {spostaBagno && onVarianteSalvata && <SpostaBagnoDialog key={piano.id} documento={documento} piano={piano} daVariante={piano.proposte.some(p => p.id === variante) ? variante : undefined}
      onChiudi={() => setSpostaBagno(false)} onSalva={async ({ documento:progetto, id }) => {
        const numero = await salvaVersione.mutateAsync({ planimetriaId, documento:progetto, versioneAttesa:versione, nota:"Spostamento bagno" });
        setSpostaBagno(false);
        onVarianteSalvata(`progetto:${id}`, piano.id, numero);
      }} />}
    {spostaCucina && onVarianteSalvata && <SpostaCucinaDialog key={piano.id} documento={documento} piano={piano} varianteId={variante || undefined}
      onChiudi={() => setSpostaCucina(false)} onSalva={async ({documento:progetto,id}) => {
        const numero = await salvaVersione.mutateAsync({ planimetriaId, documento:progetto, versioneAttesa:versione, nota:"Spostamento cucina" });
        setSpostaCucina(false);
        onVarianteSalvata(`progetto:${id}`,piano.id,numero);
      }} />}
    {haPavimenti && (permessi.canViewPreventivi || puoComputo) && <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3" aria-label={t("Computo dello stato di fatto")}>
      <div>
        <h3 className="text-sm font-semibold">{t("Pavimenti dello stato di fatto")}</h3>
        <p className="text-xs text-muted-foreground">{t("Computa la posa del nuovo pavimento negli ambienti interni rilevati.")}</p>
      </div>
      {idBozzaFatto && permessi.canViewPreventivi ? <Button asChild size="sm" variant="outline">
        <Link to={`/azienda/marketing/preventivi/computo?bozza=${idBozzaFatto}&esistente=1&fase=3`}>{t("Apri il computo pavimenti")}</Link>
      </Button> : puoComputo && <Button size="sm" variant="outline" disabled={occupato || bozzaFatto.isPending} onClick={() => void salvaPavimentiFatto()}>
        {t("Crea il computo pavimenti")}
      </Button>}
      {!studio && errore && <p role="alert" className="w-full text-xs text-destructive">{errore}</p>}
    </section>}
    {!studio ? <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      {tavola("fatto",<p className="text-sm font-semibold">{t("Stato di fatto")}</p>)}
      <div className="self-start rounded-2xl border bg-card p-4 shadow-sm">
        <span className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-muted"><Plus className="h-4 w-4"/></span>
        <h3 className="font-semibold">{t("Prima variante")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{onApriSilvio ? t("Disegna una modifica nell’editor o seleziona una stanza e chiedi una proposta a Silvio.") : t("Disegna una modifica nell’editor.")}</p>
        <Button size="sm" variant="outline" asChild className="mt-3"><Link to={percorsiPlanimetrie.modifica(planimetriaId)}>{t("Apri l’editor")} <ChevronRight className="ml-1 h-4 w-4"/></Link></Button>
      </div>
    </div> : <>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {tavola(variante,<div className="min-w-[10rem]">
          <Label className="text-xs text-muted-foreground" htmlFor="studio-variante">{t("Variante di progetto")}</Label>
          <UniformSelect id="studio-variante" value={variante} onChange={e=>selezionaVariante(e.target.value)} className="mt-1 h-8">
            {varianti.map(v=><option key={v.chiave} value={v.propostaId!}>{v.nome}</option>)}
          </UniformSelect>
        </div>)}
        {tavola(confronto,<div className="min-w-[10rem]">
          <Label className="text-xs text-muted-foreground" htmlFor="studio-confronto">{t("Confronta con")}</Label>
          <UniformSelect id="studio-confronto" value={confronto} onChange={e=>setConfronto(e.target.value)} className="mt-1 h-8">
            <option value="fatto">{t("Stato di fatto")}</option>
            {varianti.filter(v=>v.propostaId!==variante).map(v=><option key={v.chiave} value={v.propostaId!}>{v.nome}</option>)}
          </UniformSelect>
        </div>)}
      </div>
      {studio.cucine.map(c => <section key={c.id} aria-label={t("Spostamento cucina")} className="rounded-xl border bg-card px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><CookingPot className="h-4 w-4 text-primary" />{t("Cucina spostata ·")} {c.piano}</h3>
        <div className="mt-2 flex flex-wrap items-start gap-2.5 text-sm">
          <span><strong>{c.origine.nome}</strong> <span className="text-muted-foreground">{t("({nome} nel progetto)", { nome: c.ex.nome.toLowerCase() })}</span></span>
          <ArrowRight className="mt-0.5 h-4 w-4 text-primary" aria-hidden="true" />
          <span><strong>{c.nuovo.nome}</strong> · {sup(areaPoligono(c.nuovo.contorno)/10_000)}
            {c.prima && <span className="ml-1 text-muted-foreground">{t("(prima {nome})", { nome: String(c.prima.nome ?? "") })}</span>}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{c.lunghezza ? t("{lunghezza} m di cucina lineare nella tavola", { lunghezza: String(num(c.lunghezza) ?? "") }) : t("Composizione della cucina da posizionare")}</p>
      </section>)}
      {studio.bagni.map(b => <section key={b.id} aria-label={t("Spostamento bagno")} className="rounded-xl border bg-card px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Bath className="h-4 w-4 text-primary" />{t("Bagno spostato ·")} {b.piano}</h3>
        <div className="mt-2 flex flex-wrap items-start gap-2.5 text-sm">
          <span><strong>{b.origine.nome}</strong> · {sup(areaPoligono(b.origine.contorno) / 10_000)}<span className="ml-1 text-muted-foreground">{t("({nome} nel progetto)", { nome: b.ex.nome.toLowerCase() })}</span></span>
          <ArrowRight className="mt-0.5 h-4 w-4 text-primary" aria-hidden="true" />
          <span><strong>{b.nuovo.nome}</strong> · {sup(areaPoligono(b.nuovo.contorno) / 10_000)}{b.prima && <span className="ml-1 text-muted-foreground">{t("(prima {nome})", { nome: String(b.prima.nome ?? "") })}</span>}</span>
        </div>
        {!!b.daPosizionare.length && <p className="mt-2 text-xs text-orange-800 dark:text-orange-200">{t("Da posizionare sulla pianta · {daPosizionare}", { daPosizionare: b.daPosizionare.join(", ") })}</p>}
      </section>)}
      {!!localiDaRivedere.length && <p role="status" className="rounded-lg border border-orange-200 p-3 text-sm text-orange-800 dark:text-orange-200">{t("Spostamento da rivedere su {localiDaRivedere}. Controlla i locali della variante prima di portare i costi nel computo.", { localiDaRivedere: localiDaRivedere.join(", ") })}</p>}
      {!!studio.paretiDaRiscontrare.length && <p role="status" className="rounded-lg border border-orange-200 p-3 text-sm text-orange-800 dark:text-orange-200">
        {t(studio.paretiDaRiscontrare.length===1 ? "{n} parete portante da riscontrare." : "{n} pareti portanti da riscontrare.", { n: studio.paretiDaRiscontrare.length })}{" "}
        {onFascicolo && <button type="button" onClick={()=>onFascicolo("progetto:"+variante)} className="font-medium underline underline-offset-2">{t("Apri il fascicolo")}</button>}
      </p>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="flex items-center gap-2 border-b px-4 py-3"><Files className="h-4 w-4 text-primary"/><h3 className="text-sm font-semibold">{t("Differenze sull’intero immobile")}</h3></div>
          <div className="overflow-x-auto">
            <table aria-label={t("Confronto delle superfici e delle lavorazioni")} className="w-full min-w-[370px] text-sm">
              <thead><tr className="border-b bg-muted/25 text-left text-xs font-medium text-muted-foreground"><th scope="col" className="px-4 py-2.5">{t("Misura")}</th><th scope="col" className="px-3 py-2.5">{nome(variante)}</th><th scope="col" className="px-3 py-2.5">{nome(confronto)}</th><th scope="col" className="px-3 py-2.5">{t("Differenza")}</th></tr></thead>
              <tbody className="divide-y">{colonne.map(({etichetta,formatta=num,valori,parziale})=>{
                const diff=valori[0] !== null && valori[1] !== null && !parziale ? Math.round((valori[0]-valori[1])*100)/100 : null;
                return <tr key={etichetta}><th scope="row" className="px-4 py-3 text-left font-medium">{etichetta}</th>
                  {valori.map((n,i)=><td key={i} className="whitespace-nowrap px-3 py-3 text-sm tabular-nums">{n === null ? "—" : formatta(n)}</td>)}
                  <td className="whitespace-nowrap px-3 py-3 text-sm font-medium tabular-nums text-muted-foreground">{diff ? (diff>0 ? "+" : "")+formatta(diff) : "—"}</td></tr>;
              })}
                <tr><th scope="row" className="px-4 py-3 text-left font-medium">{t("Verifiche urbanistiche")}</th>
                  {[variante,confronto].map(id => <td key={id} className="px-3 py-3">{statoVerifica(id)}</td>)}
                  <td className="px-3 py-3 text-muted-foreground">—</td>
                </tr>
                {datePrezzi.some(Boolean) && <tr><th scope="row" className="px-4 py-3 text-left font-medium">{t("Data dei prezzi")}</th>
                  {datePrezzi.map((d,i) => <td key={i} className="px-3 py-3 text-sm">{d ? testoDataPrezzi(d) : "—"}
                    {!!daAggiornare[i].length && <span className="block text-xs font-medium text-orange-800 dark:text-orange-200">{daAggiornare[i].length === 1 ? t("Prezzi da aggiornare · 1 voce") : t("Prezzi da aggiornare · {n} voci", { n: daAggiornare[i].length })}</span>}</td>)}
                  <td className="px-3 py-3 text-muted-foreground">—</td>
                </tr>}
              </tbody>
            </table>
          </div>
          {altro && confronto !== "fatto" && <ConfrontoImpiantiStudio prima={quotate} dopo={quotateAltro} nomePrima={nome(variante)} nomeDopo={nome(confronto)} prezzi={puoLeggerePrezzi} />}
          {puoLeggerePrezzi && costiParziali && <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("La differenza economica si calcola quando entrambe le soluzioni hanno quantità e prezzi completi.")}</p>}
          {daAggiornare.some(d => d.length) && <div role="status" className="border-t px-4 py-2 text-xs text-orange-900 dark:text-orange-200">
            <p className="font-medium">{t("Il listino è cambiato dopo la data dei prezzi: riguarda queste voci.")}</p>
            <ul className="mt-1 space-y-0.5">{[...new Map(daAggiornare.flat().map(d => [d.id, d])).values()].slice(0, 6).map(d =>
              <li key={d.id}>{d.descrizione}: {euro().format(d.prima)} → {euro().format(d.oggi)} · {d.fonte}</li>)}</ul>
          </div>}
          {!!studio.unita.length && <ul className="flex flex-wrap gap-2 border-t p-3" aria-label={t("Unità della variante")}>
            {studio.unita.map(u=><li key={u.sigla} className="rounded-md bg-blue-50 px-2.5 py-1.5 text-xs text-blue-950">{t("Unità {sigla} · {mqNetti} netti · {mqCommerciali} commerciali", { sigla: String(u.sigla ?? ""), mqNetti: String(sup(u.mqNetti) ?? ""), mqCommerciali: String(sup(u.mqCommerciali) ?? "") })}</li>)}
          </ul>}
          {bilocali && !!studio.unita.length && <details className="border-t px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Ambienti di ciascuna unità")}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {studio.unita.map(u=><div key={u.sigla}>
                <h4 className="font-medium">{t("Unità {sigla}", { sigla: String(u.sigla ?? "") })}</h4>
                <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                  {u.locali.map(l=><li key={`${l.livelloId}:${l.id}`}>{l.nome} · {sup(l.mq)}</li>)}
                </ul>
              </div>)}
            </div>
          </details>}
          {(studio.scalaIncerta || studio.sovrapposti.length>0) && <div role="status" className="border-t border-orange-200 bg-orange-50 p-3 text-xs text-orange-950">
            {studio.scalaIncerta && <p>{t("Scala o perimetri da verificare. Le superfici sono indicative.")}</p>}
            {studio.sovrapposti.map(s=><p key={s}>{t("Perimetri sovrapposti · {s}", { s: String(s ?? "") })}</p>)}
          </div>}
        </div>
        <div className="space-y-3 self-start rounded-2xl border bg-card p-4 shadow-sm">
          <h3 id="computo-variante" className="flex scroll-mt-20 items-center gap-2 text-sm font-semibold"><Calculator className="h-4 w-4 text-primary" />{t("Computo della variante")}</h3>
          <label className="block space-y-1 text-xs font-medium">
            <span>{t("Ambito del computo impianti")}</span>
            <UniformSelect value={modoImpianti} onChange={e => setModoImpianti(e.target.value === "rifacimento" ? "rifacimento" : "integrazione")}>
              <option value="integrazione">{t("Solo integrazione delle reti")}</option>
              <option value="rifacimento">{t("Rifacimento delle reti rappresentate")}</option>
            </UniformSelect>
          </label>
          {primoRiscontroDwg && <p className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-2 text-xs text-orange-950" role="status">
            {riscontriDwgAperti.length === 1 ? t("Un locale del computo ha un riscontro DWG aperto.") : t("{n} riscontri DWG aperti sui locali del computo.", { n: riscontriDwgAperti.length })}{" "}
            <Link className="font-medium underline underline-offset-2" to={`/azienda/planimetrie/${planimetriaId}?${new URLSearchParams({
              versione: String(versione), sezione: "verifica", livello: primoRiscontroDwg.livello.id, riscontroDwg: primoRiscontroDwg.riscontro.id,
            })}`}>{t("Controlla sulla tavola")}</Link>
          </p>}
          <div className="flex flex-wrap gap-2">
            {permessi.canViewPreventivi && idBozza ? <Button asChild size="sm"><Link to={"/azienda/marketing/preventivi/computo?bozza="+idBozza+"&esistente=1&fase=3"}>{t("Apri il computo modificabile")}</Link></Button> :
              puoComputo && !!studio.righe.length && (
              <Button size="sm" disabled={occupato || bozzaEsistente.isPending || !!localiDaRivedere.length} onClick={() => void salva()}>{occupato ? t("Salvataggio…") : t("Crea il computo metrico")}</Button>)}
            {(["pdf", "xlsx"] as const).map(formato => <Button key={formato} size="sm" variant="outline" disabled={occupato}
              onClick={() => void scaricaComputo(formato)}>{t(formato === "pdf" ? "Scarica computo PDF" : "Scarica computo Excel")}</Button>)}
            {orderId && idBozza && permessi.canViewOrders && <ComputoStudioInCommessa companyId={companyId} orderId={orderId}
              bozzaId={idBozza} puoSalvare={abilitata && permessi.canEditOrders && !permessi.solaLettura} />}
          </div>
          {studio.righe.length ? <>
            {!!badgeQuantita && <p className="text-xs text-muted-foreground">{t("{n} lavorazioni · {quantita} quantità da completare", { n: studio.righe.length, quantita: badgeQuantita })}</p>}
            <div className="max-h-[28rem] overflow-auto" tabIndex={0} aria-label={t("Lavorazioni e quantità")}>
              {/* Un capitolo per gruppo, con il totale: centinaia di voci in fila non si leggono. */}
              {capitoliStudio(quotate).map(({ nome, righe, importo }, _i, capitoli) => <details key={nome} className="border-b last:border-b-0" open={capitoli.length === 1}>
                <summary className="flex cursor-pointer items-baseline justify-between gap-3 py-2 text-sm font-medium">
                  <span className="min-w-0">{nome} <span className="font-normal text-muted-foreground">· {righe.length === 1 ? t("1 voce") : t("{n} voci", { n: righe.length })}</span></span>
                  {puoLeggerePrezzi && importo > 0 && <span className="whitespace-nowrap tabular-nums">{euro().format(importo)}</span>}
                </summary>
                <ul className="divide-y pl-2">
              {righe.map(r=>{
                const percorso = percorsoMisuraSullaPianta(fonte,r);
                return <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2 text-sm">
                <div>{puoComputo && onVarianteSalvata
                  ? <button type="button" className="text-left font-medium text-primary hover:underline" aria-label={t("Completa voce") + " · " + r.descrizione} onClick={() => setVoceAttiva(r)}>{r.descrizione}</button>
                  : <p className="font-medium">{r.descrizione}</p>}<p className="text-xs text-muted-foreground">{/* senza unità assegnate (un appartamento solo) «Parti comuni» confonde: si omette */}{studio.unita.length && !/^\d\d /.test(r.gruppo) ? `${r.gruppo} · ` : ""}{r.piano} · {r.criterio}</p>
                  {puoLeggerePrezzi && r.prezzo && <p className="text-xs text-muted-foreground">{euro().format(r.prezzo.importo)}/{r.unita} · {r.prezzo.fonte}{r.prezzo.tariffa && !r.prezzo.fonte.includes(r.prezzo.tariffa) && ` · ${r.prezzo.tariffa}`}</p>}
                  {puoCorreggerePrezzi && <CorreggiPrezzoLavorazione companyId={companyId} riga={r} />}
                  {percorso && <Link to={percorso} className="text-xs font-medium text-primary underline-offset-2 hover:underline">{t("Vedi sulla pianta")}</Link>}</div>
                <p className="whitespace-nowrap text-right text-xs tabular-nums">
                  {r.quantita === null ? (puoComputo && onVarianteSalvata ? <button type="button" className="segno-avviso text-orange-800 underline dark:text-orange-200" onClick={() => setVoceAttiva(r)}>{t("Da completare · {unita}", { unita: r.unita })}</button> : <span className="text-orange-800 dark:text-orange-200">{t("Da completare · {unita}", { unita: r.unita })}</span>) : <>{r.stimata && "≈ "}{num(r.quantita)} {r.unita}</>}
                </p>
              </li>;})}
                </ul>
              </details>)}
            </div>
          </> : <p className="text-sm text-muted-foreground">{t("La variante non contiene ancora lavorazioni misurabili.")}</p>}
          {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
          {aperte && <p className="text-xs text-orange-800 dark:text-orange-200">{t("Computo preliminare ·")} {onFascicolo ? <button type="button" onClick={()=>onFascicolo("progetto:"+variante)} className="underline underline-offset-2">{t("verifiche aperte nel fascicolo")}</button> : t("verifiche urbanistiche aperte")}</p>}
          {versioniRiprese[chiaveComputo] && <p className="text-xs text-muted-foreground">{t("Prezzi e correzioni ripresi dal computo della planimetria v{valore}.", { valore: String(versioniRiprese[chiaveComputo] ?? "") })}</p>}
          {prezziComputo.data && <p role="status" className="text-xs text-muted-foreground">
            {prezziComputo.data.fontePlanimetria?.prezziAl ? t("Computo con prezzi al {data}", { data: dataItaliana(prezziComputo.data.fontePlanimetria.prezziAl) }) : t("Computo con prezzi senza data")}
            {!!computoDaAggiornare.length && <span className="font-medium text-orange-800 dark:text-orange-200"> · {computoDaAggiornare.length === 1 ? t("prezzi da aggiornare: 1 voce oggi ha un altro prezzo nel listino") : t("prezzi da aggiornare: {n} voci oggi hanno un altro prezzo nel listino", { n: computoDaAggiornare.length })}</span>}
          </p>}
          {versione>1 && <details className="rounded-lg border p-2 text-xs" onToggle={e=>setMostraRevisioni(e.currentTarget.open)}>
            <summary className="cursor-pointer font-medium">{t("Variazioni delle quantità tra revisioni")}</summary>
            <div className="mt-2 space-y-2">
              {!!precedenti.length && <Label className="flex flex-wrap items-center gap-2 text-xs">{t("Confronta con")}
                <UniformSelect value={versioneConfronto} onChange={e=>setRevisioneConfronto(Number(e.target.value))} className="h-8">
                  {precedenti.map(p=><option value={p.numero} key={p.numero}>{t("Versione {numero}", { numero: String(p.numero ?? "") })}</option>)}
                </UniformSelect></Label>}
              {mostraRevisioni && (revisioni.isLoading || precedente.isLoading) && <p role="status">{t("Carico la revisione…")}</p>}
              {mostraRevisioni && (revisioni.isError || precedente.isError) && <p role="alert" className="text-destructive">{t("Revisione non disponibile.")}</p>}
              {precedente.data && !differenze && <p>{t("La variante non era ancora presente in questa revisione.")}</p>}
              {differenze?.length===0 && <p>{t("Nessuna differenza nelle quantità generate.")}</p>}
              {!!differenze?.length && <ul className="max-h-44 divide-y overflow-auto" aria-label={t("Quantità cambiate")}>
                {differenze.map(({prima,dopo,delta})=>{
                  const r = dopo ?? prima!;
                  const mostra = (voce: typeof prima) => !voce ? t("Assente") : voce.quantita===null ? t("Da completare") : `${num(voce.quantita)} ${voce.unita}`;
                  return <li key={r.livelloId+":"+r.id} className="py-1.5">
                    <strong>{r.descrizione} · {r.piano}</strong>
                    <p className="tabular-nums">{mostra(prima)} → {mostra(dopo)}{delta===null ? "" : ` · ${delta>0 ? "+" : ""}${num(delta)} ${r.unita}`}</p>
                  </li>;
                })}
              </ul>}
            </div>
          </details>}
        </div>
      </div>
      {/* Cambia con la variante: frazionare o spostare un tramezzo aggiorna i materiali. */}
      {puoLeggerePrezzi && studio && <PrevisioneLavori key={variante} righe={quotate}
        fonte={orderId && variante ? { companyId, orderId, planimetriaId, versione, varianteId:variante, varianteNome:titolo } : null} />}
      <FabbisognoMateriali key={variante} documento={documento} ambito={`progetto:${variante}`} titolo={`Materiali da comprare · ${varianti.find(v=>v.propostaId===variante)?.nome ?? "variante"}`} />
      <AccessiProposta accessi={accessi}/>
      {puoSimulare && !!studio.unita.length && !studio.sovrapposti.length && !localiDaRivedere.length && <div className="flex flex-wrap items-center gap-2">
        <p className="mr-1 text-sm font-medium">{t("Business plan")}</p>
        <Button variant="outline" size="sm" asChild><Link to={percorsoSimulatore("sviluppo")}>{t("Sviluppo immobiliare")}</Link></Button>
        <Button variant="outline" size="sm" asChild><Link to={percorsoSimulatore("compravendita")}>{t("Compra, ristruttura, vendi")}</Link></Button>
      </div>}
    </>}
  </section>;
}
