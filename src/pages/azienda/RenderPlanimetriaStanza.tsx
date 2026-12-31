import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { esitoSessione, presaInCarico } from "@/lib/planimetrie/render/esitoSessione";
import { ControlloUsoBloccato } from "@/components/planimetrie/ControlloPrimaDellUso";
import { controlloPrimaDellUso, esigiVerificaDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import { applicaMaterialiProgetto, materialiDellaStanza, descrizionePavimento, PROFILI_PROGETTO, COLORI_INFISSI_PROGETTO } from "../../../shared/planimetrie/materialiProgetto.ts";
import { preparaMaterialiStanza } from "@/lib/render/roomMaterialsBoard";
/**
 * «Fai il render di questa stanza» da una pianta (Planimetrie, fase 5b).
 *
 * 1. Da dove parti: una foto della stanza (come il render stanza di sempre) oppure una
 *    vista del 3D, scelta girando la telecamera dentro la stanza.
 * 2. Stile e materiali: lo stesso modulo del render stanza (`StanzaConfigForm`).
 * 3–4. Attesa e risultato, come gli altri render.
 *
 * La sessione è una normale `render_stanza_sessions` (crediti, galleria, rimborsi come
 * il render stanza); in `config.planimetria` porta pianta, versione, stanza, partenza e
 * aperture inquadrate. Misure, porte e finestre la funzione `generate-room-render` le
 * rilegge dalla pianta salvata: dal browser arriva solo la scelta.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Camera, CheckCircle2, Download, ImagePlus, Loader2, RefreshCw, Sofa, Wand2, Zap } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { RenderWizardHeader } from "@/components/render/RenderWizardHeader";
import { RenderCreditGate } from "@/components/render/RenderCreditGate";
import { RenderProcessingCard } from "@/components/render/RenderProcessingCard";
import { BeforeAfterSlider } from "@/components/render/BeforeAfterSlider";
import { StanzaConfigForm, DEFAULT_STANZA_CONFIG } from "@/components/render-stanza/StanzaConfigForm";
import { Vista3DPigra, type Fotogramma } from "@/components/planimetrie/Vista3DPigra";
import type { InquadraturaVista3D } from "@/components/planimetrie/Vista3D";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred";
import { configPerApertureInquadrate, riferimentiFotogramma } from "@/lib/planimetrie/render/configFotogramma";
import { leggiFotogrammaDaCycles } from "@/lib/planimetrie/render/fotogrammaDaCycles";
import { pavimentoDaCampione } from "../../../shared/planimetrie/materialiProgetto.ts";
import { usePlanimetria, useVersionePlanimetria } from "@/lib/planimetrie/archivio";
import { percorsoVariantePlanimetria, percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { chiaviRenderPianta, fraseErroreRender, pngDaSvg, tipoStanzaDaDestinazione, type PlanimetriaNelRender } from "@/lib/planimetrie/render/renderDallaPianta";
import { preloadImage } from "@/lib/render/preloadImage";
import { downloadRenderImage } from "@/lib/render/downloadRenderImage";
import { uploadRenderOriginal } from "@/lib/render/renderStorage";
import { getEdgeFunctionAuthHeaders, resolveEdgeFunctionErrorMessage } from "@/modules/render/lib/edgeFunctionClient";
import type { ConfigurazioneStanza } from "@/modules/render-stanza/lib/types";
import { metri, riepilogoStanza, vincoliDellaStanza } from "../../../shared/render-planimetria/vincoli.ts";
import { svgPiantaStanza } from "../../../shared/render-planimetria/piantaStanza.ts";
import type { PartenzaRender } from "../../../shared/render-planimetria/prompt.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { RenderNelPreventivo, useIndicazioniDalPreventivo } from "@/components/bagni/RenderDalPreventivo";
import { preventivoDelRender } from "@/lib/bagni/collegamentoBagno";

type Passo = 1 | 2 | 3 | 4;

const ATTESE = [3000, 5000, 8000, 12000, 15000];
const ATTESA_MASSIMA_S = 420;
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function dimensioniImmagine(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((ok) => {
    const img = new window.Image();
    img.onload = () => ok(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null);
    img.onerror = () => ok(null);
    img.src = url;
  });
}

export default function RenderPlanimetriaStanza() {
  const { id = "", localeId: localeParam = "" } = useParams();
  const [params] = useSearchParams();
  return <EditorRenderStanza key={`${id}:${localeParam}:${params}`}/>;
}

function EditorRenderStanza() {
  const t = useT();
  const { id = "", localeId: localeParam = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const statoNavigazione = location.state as { inquadratura3D?: InquadraturaVista3D; cycles?: string } | null;
  const vistaScelta = statoNavigazione?.inquadratura3D;
  const [daCycles] = useState(() => leggiFotogrammaDaCycles(location.pathname + location.search, statoNavigazione?.cycles));
  const inquadratura = vistaScelta?.localeId === localeParam ? vistaScelta : undefined;
  const queryClient = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const corrente = usePlanimetria(id);
  const numeroRichiesto = Number(params.get("versione"));
  const storica = !!corrente.data && Number.isSafeInteger(numeroRichiesto) && numeroRichiesto>0 && numeroRichiesto!==corrente.data.versione.numero;
  const revisione = useVersionePlanimetria(storica ? id : null,storica ? numeroRichiesto : null);
  const data = storica ? revisione.data && corrente.data ? {...corrente.data,versione:revisione.data} : undefined : corrente.data;
  const isLoading = corrente.isLoading || (storica && revisione.isLoading);
  const error = corrente.error || (storica ? revisione.error : null);
  const documento = data?.versione.documento;

  const livelloId = params.get("livello") ?? documento?.livelli[0]?.id ?? "";
  // La stanza e lo stato possono cambiare se nel 3D si sceglie un'altra stanza o
  // «com'è oggi» invece del progetto: il render segue l'inquadratura scelta.
  const [scelta, setScelta] = useState<{ ambito: string; localeId: string }>({ ambito: params.get("ambito") ?? "fatto", localeId: localeParam });
  const materialiAmbito = params.get("materiali_ambito") ?? scelta.ambito;
  const ambitoRitorno = materialiAmbito.startsWith("progetto:") ? materialiAmbito : scelta.ambito;
  const percorsoPianta = id ? percorsoVariantePlanimetria({
    planimetriaId:id,versione:data?.versione.numero ?? (numeroRichiesto>0 ? numeroRichiesto : 1),
    varianteId:ambitoRitorno.startsWith("progetto:") ? ambitoRitorno.slice(9) : "",
  },{livello:livelloId,torna:params.get("torna") ?? undefined}) : percorsiPlanimetrie.elenco;
  const tornaAllaPianta = id && inquadratura ? percorsoPianta + "&vista=3d&locale=" + encodeURIComponent(localeParam) : percorsoPianta;
  const vincoli = useMemo(
    () => (documento ? vincoliDellaStanza(documento, { livello_id: livelloId, ambito: scelta.ambito, locale_id: scelta.localeId }) : null),
    [documento, livelloId, scelta],
  );
  const propostaId = scelta.ambito.startsWith("progetto:") ? scelta.ambito.slice("progetto:".length) : undefined;
  const piante3D = useMemo(() => (documento ? pianteDaPlanimetria(documento, { livelloId, propostaId, ...(params.get("materiali_ambito") ? { materialiAmbito } : {}) }) : null), [documento, livelloId, propostaId, params, materialiAmbito]);

  const [passo, setPasso] = useState<Passo>(daCycles ? 2 : 1);
  const [partenza, setPartenza] = useState<PartenzaRender>("vista_3d");
  const [foto, setFoto] = useState<File | null>(null);
  const [fotogramma, setFotogramma] = useState<Fotogramma | null>(daCycles?.fotogramma ?? null);
  const [anteprima, setAnteprima] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [config, setConfig] = useState<ConfigurazioneStanza>(() => ({ ...structuredClone(DEFAULT_STANZA_CONFIG), qualita_render: "alta",
    ...(daCycles?.pavimento ? { pavimento: pavimentoDaCampione(daCycles.pavimento) } : {}),
  }));
  const [eccezionePavimento, setEccezionePavimento] = useState(!!daCycles?.pavimento);
  const materiali = useMemo(()=>documento ? materialiDellaStanza(documento,materialiAmbito,vincoli?.locale.finiture) : {},[documento,materialiAmbito,vincoli]);
  const configEffettiva = applicaMaterialiProgetto({ ...config, eccezioni_materiali_progetto: { pavimento: eccezionePavimento } }, materiali);
  const configIniziale = useRef(false);
  useEffect(() => {
    if (!vincoli || configIniziale.current) return;
    configIniziale.current = true;
    setConfig((c) => ({ ...c, tipo_stanza: tipoStanzaDaDestinazione(vincoli.locale.destinazione) }));
  }, [vincoli]);

  // Aperto da un preventivo bagno (?bagno=<id>): prodotti e finiture del computo entrano una
  // volta nelle note del render, dove restano correggibili; il risultato torna nel preventivo.
  const bagnoId = preventivoDelRender(params);
  const indicazioniBagno = useIndicazioniDalPreventivo(bagnoId, companyId);
  const indicazioniMesse = useRef(false);
  useEffect(() => {
    const testo = indicazioniBagno.data;
    if (!testo || indicazioniMesse.current) return;
    indicazioniMesse.current = true;
    setConfig((c) => (c.note_libere?.trim() ? c : { ...c, note_libere: testo }));
  }, [indicazioniBagno.data]);

  const [sessione, setSessione] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);
  const [preparo, setPreparo] = useState(false);
  const [trascorsi, setTrascorsi] = useState(0);
  const [puntini, setPuntini] = useState(0);
  const [risultato, setRisultato] = useState<string | null>(null);
  const [salvato, setSalvato] = useState(false);
  const ciclo = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orologio = useRef<ReturnType<typeof setInterval> | null>(null);

  const fermaAttesa = useCallback(() => {
    ciclo.current++;
    if (timer.current) clearTimeout(timer.current);
    if (orologio.current) clearInterval(orologio.current);
    timer.current = null;
    orologio.current = null;
  }, []);
  useEffect(() => fermaAttesa, [fermaAttesa, companyId, id]);
  const immagine = partenza === "foto" ? foto : fotogramma?.png;
  useEffect(() => {
    const url = immagine ? URL.createObjectURL(immagine) : null;
    const frame = requestAnimationFrame(() => setAnteprima(url));
    return () => {
      cancelAnimationFrame(frame);
      if (url) URL.revokeObjectURL(url);
    };
  }, [immagine]);

  const scegliFoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) {
      toast.error(t("Foto troppo pesante: massimo 20 MB."));
      return;
    }
    setFoto(f);
    setFotogramma(null);
    setSessione(null);
  };

  const usaVista = (f: Fotogramma) => {
    if (!documento) return;
    if (f.metadati.vista === "confronto") {
      toast.info(t("Per il render scegli «Stato di fatto» o «Progetto»: i colori di demolizioni e nuovo finirebbero nell'immagine."));
      return;
    }
    // Il 3D dice quale stanza e quale stato si stanno guardando.
    // «Progetto» e «demolizioni e nuovo» mostrano la proposta; senza proposte è il fatto.
    const proposta = propostaId ?? documento.livelli.find((l) => l.id === livelloId)?.proposte[0]?.id;
    const ambito = f.metadati.vista === "fatto" || !proposta ? "fatto" : `progetto:${proposta}`;
    if (f.metadati.locale.id !== scelta.localeId || ambito !== scelta.ambito) {
      if (!vincoliDellaStanza(documento, { livello_id: livelloId, ambito, locale_id: f.metadati.locale.id })) {
        toast.error(t("Questa stanza non si trova nella pianta: scegline un'altra nel 3D."));
        return;
      }
      setScelta({ ambito, localeId: f.metadati.locale.id });
      toast.info(t("Il render sarà di «{nome}», la stanza che hai inquadrato.", { nome: String(f.metadati.locale.nome ?? "") }));
    }
    setFotogramma(f);
    setFoto(null);
    setSessione(null);
  };

  const pronto = partenza === "foto" ? !!foto : !!fotogramma;

  const controlla = useCallback((sid: string) => {
    fermaAttesa();
    const token = ciclo.current;
    let giri = 0;
    let secondi = 0;
    orologio.current = setInterval(() => {
      secondi += 1;
      setTrascorsi(secondi);
      setPuntini((d) => (d + 1) % 4);
    }, 1000);
    const giro = async () => {
      if (secondi >= ATTESA_MASSIMA_S) {
        fermaAttesa();
        setInCorso(false);
        setPasso(2);
        toast.error(t("Esito non confermato. Controlla la galleria e il saldo prima di richiedere un altro render."));
        return;
      }
      const { data: s } = await supabase.from("render_stanza_sessions").select("status, result_urls, error_message").eq("company_id", companyId!).eq("id", sid).single();
      if (token !== ciclo.current) return;
      const r = s as { status: string; result_urls: string[] | null; error_message: string | null } | null;
      const esito = r && esitoSessione(r);
      if (esito?.stato === "pronto") {
        const visibile = await preloadImage(esito.url);
        if (token !== ciclo.current) return;
        fermaAttesa();
        if (!visibile) {
          setInCorso(false);
          setPasso(2);
          toast.warning(t("Render completato ma immagine non disponibile. Riaprila dalla galleria prima di rigenerare."));
          return;
        }
        setRisultato(esito.url);
        setInCorso(false);
        setPasso(4);
        queryClient.invalidateQueries({ queryKey: chiaviRenderPianta.dellaPianta(id) });
        queryClient.invalidateQueries({ queryKey: ["render-stanza-sessions", companyId] });
        queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
        return;
      }
      if (r && esito?.stato === "fallito") {
        fermaAttesa();
        setInCorso(false);
        setPasso(2);
        const errore = r.error_message ?? "";
        const esitoControllo = /^(?:Il render non rispetta la pianta|Il render ha un’inquadratura|Il controllo di porte, finestre)/.test(errore);
        toast.error(esitoControllo || errore.includes("insufficient_credits") ? fraseErroreRender(errore) : t(esito.errore));
        return;
      }
      timer.current = setTimeout(giro, ATTESE[Math.min(giri++, ATTESE.length - 1)]);
    };
    void giro();
  }, [companyId, fermaAttesa, id, queryClient, t]);

  const genera = useCallback(async () => {
    if (!companyId || !user || !data || !vincoli || inCorso) return;
    const sorgente = partenza === "foto" ? foto : fotogramma ? new File([fotogramma.png], "vista-3d.png", { type: "image/png" }) : null;
    if (!sorgente) return;
    setInCorso(true);
    setPreparo(true);
    setRisultato(null);
    setSalvato(false);
    try {
      esigiVerificaDocumento(data.versione.documento, "render");
      const scelteInquadrate = partenza === "vista_3d" && fotogramma ? configPerApertureInquadrate(config, fotogramma.metadati) : config;
      const configRender = await preparaMaterialiStanza(applicaMaterialiProgetto({ ...scelteInquadrate, eccezioni_materiali_progetto: { pavimento: eccezionePavimento } }, materiali), companyId);
      // Una rigenerazione conserva i risultati della sessione precedente.
      const rif: PlanimetriaNelRender = {
        planimetria_id: id,
        versione: data.versione.numero,
        livello_id: livelloId,
        ambito: scelta.ambito,
        ...(materialiAmbito !== scelta.ambito ? { materiali_ambito: materialiAmbito } : {}),
        locale_id: scelta.localeId,
        locale_nome: vincoli.locale.nome,
        partenza,
        ...(partenza === "vista_3d" && fotogramma ? riferimentiFotogramma(fotogramma.metadati) : {}),
        pianta_path: null,
      };
      const ora = Date.now();
      const estensione = sorgente.name.split(".").pop() || "jpg";
      const { storagePath } = await uploadRenderOriginal({ bucket: "stanza-originals", path: `${companyId}/${ora}_original.${estensione}`, file: sorgente });
      // La pianta della stanza, coi nomi in inglese che il prompt usa. Se non si carica,
      // il render parte lo stesso con misure e aperture scritte.
      try {
        const png = await pngDaSvg(svgPiantaStanza(vincoli, { lingua: "en" }));
        const percorso = `${companyId}/${ora}_pianta.png`;
        const { error: errPianta } = await supabase.storage.from("stanza-originals").upload(percorso, png, { contentType: "image/png", upsert: true });
        if (!errPianta) rif.pianta_path = percorso;
      } catch { /* si va avanti senza disegno */ }
      const { data: nuova, error: errSessione } = await supabase
        .from("render_stanza_sessions")
        .insert({
          company_id: companyId,
          created_by: user.id,
          status: "pending",
          original_photo_url: storagePath,
          config: { ...configRender, planimetria: rif } as never,
        })
        .select("id")
        .single();
      if (errSessione || !nuova) throw new Error(t("Render non avviato: riprova."));
      const sid = (nuova as { id: string }).id;
      setSessione(sid);

      const dim = anteprima ? await dimensioniImmagine(anteprima) : null;
      setPreparo(false);
      setPasso(3);
      setTrascorsi(0);
      controlla(sid);
      const tokenInvio = ciclo.current;
      const headers = await getEdgeFunctionAuthHeaders();
      const { data: risposta, error: errFn } = await supabase.functions.invoke("generate-room-render", {
        body: { session_id: sid, config: { ...configRender, planimetria: rif }, ...(dim ? { target_width: dim.w, target_height: dim.h } : {}) },
        headers,
      });
      if (tokenInvio !== ciclo.current) return;
      if (errFn || !presaInCarico(risposta, sid)) {
        const msg = await resolveEdgeFunctionErrorMessage({ error: errFn, data: risposta, fallback: t("Render non avviato") });
        if (/idle timeout|timeout limit|150s/i.test(msg)) return; // il render va avanti: si continua a controllare
        fermaAttesa();
        setInCorso(false);
        setPasso(2);
        toast.error(msg.includes("insufficient_credits") ? t("Crediti render finiti: ricaricali per continuare.") : msg);
      }
    } catch (e) {
      fermaAttesa();
      setInCorso(false);
      setPreparo(false);
      setPasso(2);
      toast.error(fraseErroreRender(e instanceof Error ? e.message : ""));
    }
  }, [anteprima, companyId, config, eccezionePavimento, controlla, data, fermaAttesa, foto, fotogramma, id, inCorso, livelloId, materiali, materialiAmbito, partenza, scelta, sessione, user, vincoli, t]);

  const salvaInGalleria = async () => {
    if (!sessione || !companyId || !risultato) return;
    const { data: salvata, error: e } = await supabase
      .from("render_stanza_sessions")
      .update({ saved_to_gallery: true, config_summary: { tipo_stanza: config.tipo_stanza, stile_target: config.stile_target, intensita: config.intensita, stanza: vincoli?.locale.nome } })
      .eq("company_id", companyId).eq("id", sessione).eq("status", "completed").select("id").maybeSingle();
    if (e || !salvata) {
      toast.error(t("Non salvato: riprova."));
      return;
    }
    setSalvato(true);
    void queryClient.invalidateQueries({ queryKey: chiaviRenderPianta.dellaPianta(id) });
    toast.success(t("Salvato nella galleria di «{nome}»", { nome: vincoli?.locale.nome ?? t("questa stanza") }), {
      action: { label: t("Apri"), onClick: () => navigate(`${tornaAllaPianta}&galleria=${encodeURIComponent(scelta.localeId)}`) },
    });
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (error || !data || !documento || !vincoli || !piante3D) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Card>
          <CardContent className="space-y-3 p-6 text-sm">
            <p>{error instanceof Error ? error.message : t("Questa stanza non si trova nella pianta: forse è stata cambiata.")}</p>
            <Button asChild variant="outline" size="sm">
              <Link to={tornaAllaPianta}>{t("Torna alla pianta")}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const renderDaVerificare = !controlloPrimaDellUso(documento, "render").ok;
  if (renderDaVerificare && !inquadratura) return <div className="mx-auto max-w-3xl space-y-4"><ControlloUsoBloccato documento={documento} uso="render" modifica={percorsiPlanimetrie.modifica(id,livelloId)} /><Button asChild variant="outline"><Link to={tornaAllaPianta}>{t("Torna alla pianta")}</Link></Button></div>;

  const misureStimate = vincoli.locale.stimata || vincoli.aperture.some((a) => a.stimata);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12 max-md:space-y-3">
      <RenderWizardHeader
        onBack={() => {
          if (passo === 2 && !inCorso) setPasso(1);
          else if (passo !== 3) navigate(tornaAllaPianta);
        }}
        eyebrow={t("{titolo} · Versione {numero}", { titolo: String(data.riga.titolo ?? ""), numero: String(data.versione.numero ?? "") })}
        title={t("Render: {nome}", { nome: String(vincoli.locale.nome ?? "") })}
        mobileTitle={vincoli.locale.nome}
        description={t("Il render rispetta le misure della stanza e tiene porte e finestre dove sono nella pianta.")}
        badgeLabel={t("Render AI — Planimetrie")}
        stepLabels={[t("Da dove parti"), t("Stile"), t("Elaborazione"), t("Risultato")]}
        currentStep={passo}
        accent="blue"
      />
      {renderDaVerificare && <p className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-950">
        {t("L’inquadratura è pronta da esplorare. Verifica la tavola prima di generare il render.")}{" "}
        <Link to={percorsoPianta + "&sezione=verifica"} className="font-semibold underline underline-offset-2">{t("Apri le verifiche")}</Link>
      </p>}

      {/* La stanza come la vede il render: misure e aperture con i loro nomi. */}
      {passo <= 2 && (
        <Card>
          <CardContent className="flex gap-4 p-4 max-md:gap-3 max-md:p-3">
            <img src={svgUrl(svgPiantaStanza(vincoli, { lato: 360 }))} alt={t("Pianta di {nome}", { nome: String(vincoli.locale.nome ?? "") })} className="h-40 w-40 shrink-0 rounded border bg-white object-contain max-md:h-20 max-md:w-20" />
            <div className="min-w-0 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{vincoli.locale.nome}</p>
                {misureStimate && <Badge variant="outline" className="border-primary/40 text-primary">{t("Misure stimate")}</Badge>}
              </div>
              <p className="text-muted-foreground">{riepilogoStanza(vincoli)}</p>
              {vincoli.aperture.length > 0 && (
                <ul className="space-y-0.5 text-xs text-muted-foreground max-md:hidden">
                  {vincoli.aperture.map((a) => (
                    <li key={a.id}>
                      <span className="font-medium text-foreground">{a.etichetta}</span> {t("sulla parete")} {a.parete}: {metri(a.larghezza_cm)} × {metri(a.altezza_cm)}
                      {a.davanzale_cm > 0 ? t(", da terra {davanzale_cm}", { davanzale_cm: String(metri(a.davanzale_cm) ?? "") }) : ""}
                      {a.stimata ? ` ${t("(stimata)")}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              {misureStimate && (
                <p className="text-xs text-primary">
                  {t("Alcune quote della stanza e delle aperture sono indicative. Confrontale con la tavola originale o il rilievo prima di confermarle nell’editor.")}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {passo === 1 && (
        <div className="space-y-4 max-md:space-y-3">
          <ToggleGroup type="single" value={partenza} onValueChange={(v) => v && setPartenza(v as PartenzaRender)} variant="outline" className="justify-start" aria-label={t("Da dove parti")}>
            <ToggleGroupItem value="vista_3d">
              <Box className="mr-1.5 h-4 w-4" />
              {t("Dalla vista 3D")}
            </ToggleGroupItem>
            <ToggleGroupItem value="foto">
              <Camera className="mr-1.5 h-4 w-4" />
              {t("Da una foto")}
            </ToggleGroupItem>
          </ToggleGroup>

          {partenza === "vista_3d" ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("Scegli l'inquadratura")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("Sei dentro la stanza: trascina per guardarti intorno, frecce o rotella per camminare. Quando ti piace, premi «Usa questa vista per il render».")}</p>
              </CardHeader>
              <CardContent>
                <Vista3DPigra
                  piante={piante3D}
                  nomeFile={data.riga.titolo}
                  modoIniziale="dentro"
                  vistaIniziale={scelta.ambito === "fatto" ? "fatto" : "progetto"}
                  localeIniziale={scelta.localeId}
                  telecameraIniziale={inquadratura?.telecamera}
                  proporzioniIniziali={inquadratura?.proporzioni}
                  aspettoIniziale={inquadratura?.aspetto}
                  archivioInquadrature={{ planimetriaId: id, livelloId }}
                  onFotogramma={usaVista}
                />
                {fotogramma && anteprima && (
                  <div className="mt-3 flex items-center gap-3 rounded-lg border bg-muted/30 p-2">
                    <img src={anteprima} alt={t("Vista scelta")} className="h-16 w-24 rounded object-cover" />
                    <p className="text-sm">
                      {t("Vista scelta")}
                      {fotogramma.metadati.aperture_visibili.length > 0
                        ? ` ${fotogramma.metadati.aperture_visibili.length === 1 ? t("· si vedono 1 apertura") : t("· si vedono {n} aperture", { n: fotogramma.metadati.aperture_visibili.length })}`
                        : ` ${t("· nessuna porta o finestra inquadrata")}`}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-4">
                {anteprima && foto ? (
                  <div className="relative overflow-hidden rounded-lg">
                    <img src={anteprima} alt={t("Foto della stanza")} className="max-h-80 w-full object-cover" />
                    <Button variant="secondary" size="sm" className="absolute right-3 top-3 gap-1.5" onClick={() => fileRef.current?.click()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t("Cambia foto")}
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={areaCaricamento(false, "flex w-full flex-col items-center gap-3 p-10")}
                    onClick={() => fileRef.current?.click()}
                  >
                    <FogliCaricamento />
                    <span className="font-semibold">{t("Carica una foto di questa stanza")}</span>
                    <span className="text-sm text-muted-foreground">{t("JPG, PNG o WEBP fino a 20 MB. Meglio frontale e luminosa.")}</span>
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={scegliFoto} />
              </CardContent>
            </Card>
          )}

          <Button className="w-full gap-2 bg-primary hover:bg-primary/90" size="lg" disabled={!pronto} onClick={() => setPasso(2)}>
            <Wand2 className="h-4 w-4" />
            {t("Avanti: scegli lo stile")}
          </Button>
        </div>
      )}

      {passo === 2 && (
        <div className="space-y-4 max-md:space-y-3">
          {anteprima && (
            <div className="relative h-40 overflow-hidden rounded-xl">
              <img src={anteprima} alt={t("Partenza")} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
              <div className="absolute bottom-2 left-3 text-xs font-medium text-white">{partenza === "foto" ? t("Foto caricata") : daCycles?.fotogramma === fotogramma ? t("Render fotorealistico della pianta") : t("Vista del 3D")}</div>
              {partenza === "vista_3d" && daCycles?.fotogramma === fotogramma && (
                <Button asChild variant="secondary" size="sm" className="absolute right-2 top-2 gap-1.5">
                  <a href={anteprima} download={`cycles-${vincoli.locale.id.replace(/[^a-z0-9_-]+/gi, "-")}.png`}>
                    <Download className="size-4" aria-hidden="true" />{t("Scarica il render")}
                  </a>
                </Button>
              )}
            </div>
          )}
          <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
            <CardHeader className="max-md:hidden">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sofa className="h-4 w-4" />
                {t("Stile e materiali")}
              </CardTitle>
            </CardHeader>
            <CardContent className="max-md:p-0">
              {(materiali.pavimento || materiali.infissi) && <div className="mb-4 space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950"><p className="font-semibold">{t("Materiali dalla planimetria")}</p>{materiali.pavimento && <><p>{descrizionePavimento(materiali.pavimento)}</p><label className="flex items-center gap-2"><input type="checkbox" checked={eccezionePavimento} onChange={(e) => setEccezionePavimento(e.target.checked)} />{t("Usa un pavimento diverso solo per questo render")}</label></>}{materiali.infissi && <p>{t("Infissi {valore} · {nome}", { valore: String(PROFILI_PROGETTO[materiali.infissi.profilo] ?? ""), nome: String(COLORI_INFISSI_PROGETTO[materiali.infissi.colore].nome ?? "") })}</p>}<Link className="inline-block underline" to={tornaAllaPianta}>{t("Apri la planimetria")}</Link></div>}
              {bagnoId && indicazioniBagno.data && <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{t("Prodotti e finiture del preventivo bagno sono già nelle note del render: correggile lì prima di generare.")}</p>}
              <StanzaConfigForm value={configEffettiva} onChange={setConfig} pavimentoBloccato={!!materiali.pavimento && !eccezionePavimento} companyId={companyId} />
              {partenza === "vista_3d" && fotogramma && config.tende.attivo && !fotogramma.metadati.aperture_visibili.some((a) => a.tipo === "finestra" || a.tipo === "portafinestra") && <p className="mt-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t("Le finestre sono fuori campo: le tende non saranno applicate a questa inquadratura. Porte e finestre restano quelle della pianta.")}</p>}
            </CardContent>
          </Card>
          {/* Senza crediti avvisa e blocca, come negli altri render. */}
          <RenderCreditGate hardBlock>
            <Button className="w-full gap-2 bg-primary hover:bg-primary/90" size="lg" disabled={inCorso || renderDaVerificare} onClick={genera}>
              {preparo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {preparo ? t("Preparo il render…") : t("Genera il render")}
            </Button>
          </RenderCreditGate>
        </div>
      )}

      {passo === 3 && (
        <RenderProcessingCard photoPreview={anteprima} elapsedSec={trascorsi} dots={puntini} accent="blue" subjectLabel={t("L'AI sta facendo il render di «{nome}»", { nome: String(vincoli.locale.nome ?? "") })} />
      )}

      {passo === 4 && risultato && (
        <div className="space-y-4 max-md:space-y-3">
          <div className="flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-4 max-md:hidden">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" />
            <p className="text-sm font-semibold text-green-800">{t("Render pronto. Salvalo nella galleria della stanza per ritrovarlo nella scheda della pianta.")}</p>
          </div>
          {bagnoId && sessione && companyId && <RenderNelPreventivo progettoId={bagnoId} companyId={companyId} sessioneId={sessione} url={risultato} />}
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {anteprima ? <BeforeAfterSlider beforeUrl={anteprima} afterUrl={risultato} /> : <img src={risultato} alt={t("Render")} className="w-full" />}
            </CardContent>
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" className="gap-2" onClick={() => downloadRenderImage(risultato, `render-${vincoli.locale.nome.replace(/\W+/g, "-").toLowerCase()}.png`).catch(() => toast.error(t("Download non riuscito: tieni premuto sull'immagine per salvarla.")))}>
              <Download className="h-4 w-4" />
              {t("Scarica")}
            </Button>
            <Button variant={salvato ? "secondary" : "default"} className="gap-2" disabled={salvato} onClick={salvaInGalleria}>
              <CheckCircle2 className="h-4 w-4" />
              {salvato ? t("Salvato nella galleria") : t("Salva nella galleria di {nome}", { nome: String(vincoli.locale.nome ?? "") })}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" className="gap-2" onClick={() => setPasso(2)}>
              <ImagePlus className="h-4 w-4" />
              {t("Un'altra variante")}
            </Button>
            <Button asChild variant="outline">
              <Link to={salvato ? `${tornaAllaPianta}&galleria=${encodeURIComponent(scelta.localeId)}` : tornaAllaPianta}>{salvato ? t("Apri la galleria della stanza") : t("Torna alla pianta")}</Link>
            </Button>
          </div>
          <Button asChild className="w-full gap-2"><Link to={`${tornaAllaPianta}&esporta=fascicolo`}><Download className="h-4 w-4" />{t("Prepara il fascicolo completo della casa")}</Link></Button>
        </div>
      )}
    </div>
  );
}
