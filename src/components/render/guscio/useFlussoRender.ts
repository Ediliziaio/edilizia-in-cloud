/**
 * Il motore dei render: foto, sessione, lettura della foto, avvio, attesa, errore e risultato. Prima era ricopiato in
 * ogni pagina, con differenze che nessuno aveva deciso (in tre i secondi restavano fermi a zero, in otto un errore
 * riportava indietro con un avviso che spariva). Una pagina dice solo con quale tabella, funzione e scelte lavora.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRenderHistory } from "@/components/render/ZoneFoto";
import { jsonPayload } from "@/lib/jsonPayload";
import { messaggioErrore, testoGrezzoErrore } from "@/lib/messaggioErrore";
import { prendiDaPianta, type ModuloEsterno } from "@/lib/planimetrie/render/fotoDaPianta";
import { preloadImage } from "@/lib/render/preloadImage";
import { uploadRenderOriginal } from "@/lib/render/renderStorage";
import { salvaConfigurazioneSessione, type TabellaSessione } from "@/lib/render/salvaConfigurazioneSessione";
import { getEdgeFunctionAuthHeaders, resolveEdgeFunctionErrorMessage } from "@/modules/render/lib/edgeFunctionClient";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RenderBox } from "../../../../shared/render-quality/regions";
import type { Fallimento } from "./EsitoRender";
import type { MetaFoto } from "./FotoRender";
import type { FaseRender } from "./GuscioRender";
import { useContattoSessione } from "./useContattoSessione";

export type ConZone<C> = C & { zone_foto?: RenderBox[] };

export interface ModuloRender<C extends object, A = null> {
  tabella: TabellaSessione;
  bucket: string;
  /** Dove finisce la foto dentro il contenitore: comincia sempre con l'azienda. */
  percorso: (companyId: string, estensione: string) => string;
  funzione: string;
  iniziale: C;
  /** Colonne in più della riga di sessione (i moduli tecnici ci scrivono il modulo). */
  colonne?: Record<string, unknown>;
  /** Il campo delle note libere: ci va anche la nota che arriva dalla pianta. */
  note: keyof C & string;
  /** Riceve la vista 3D lasciata dalla pianta. */
  pianta?: ModuloEsterno;
  /** Oltre questi secondi si smette di aspettare. */
  attesaMax: number;
  /** La funzione risponde tardi: lo stato si comincia a guardare prima ancora della risposta. */
  controllaSubito?: boolean;
  /** Gli elenchi da rileggere quando il render è pronto (il saldo crediti è già compreso). */
  chiavi: (companyId: string) => QueryKey[];
  /** Lettura automatica della foto: gira mentre si sceglie. */
  leggi?: (p: { sessionId: string; percorso: string; meta: MetaFoto | null }) => Promise<A | null>;
  /** Con che cosa si va avanti se la lettura non riesce. */
  ripiego?: (meta: MetaFoto | null) => A;
  /** Le scelte come le vuole il motore del render. Senza, si mandano così come sono. */
  prepara?: (config: ConZone<C>, p: { analisi: A | null; meta: MetaFoto | null; companyId: string }) => unknown;
  /** Campi in più nella richiesta. */
  corpo?: (config: unknown, p: { analisi: A | null; meta: MetaFoto | null }) => Record<string, unknown>;
}

const INTERVALLI = [3000, 5000, 8000, 12000, 15000];

/** Il gateway ha chiuso prima della fine: il render può essere ancora in lavorazione. */
const attesaInterrotta = (messaggio: string) => /idle timeout|timeout limit|150s/i.test(messaggio);

function misura(url: string): Promise<MetaFoto | null> {
  return new Promise((fatto) => {
    const img = new window.Image();
    img.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = img;
      fatto(width && height ? { width, height, orientation: width === height ? "square" : width > height ? "landscape" : "portrait" } : null);
    };
    img.onerror = () => fatto(null);
    img.src = url;
  });
}

interface RigaStato { status: string; result_urls: string[] | null; error_message?: string | null }
/** Pergole, piscine e moduli tecnici hanno tabelle che i tipi generati non descrivono per intero. */
interface TabellaLibera {
  insert: (riga: unknown) => { select: (c: string) => { single: () => Promise<{ data: { id: string } | null; error: { message?: string } | null }> } };
  select: (c: string) => { eq: (c: string, v: string) => { single: () => Promise<{ data: RigaStato | null }> } };
}
const tabella = (nome: TabellaSessione) => (supabase as unknown as { from: (n: string) => TabellaLibera }).from(nome);

export function useFlussoRender<C extends object, A = null>(modulo: ModuloRender<C, A>) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [fase, setFase] = useState<FaseRender>("foto");
  const [foto, setFoto] = useState<File | null>(null);
  const [anteprima, setAnteprima] = useState<string | null>(null);
  const [meta, setMeta] = useState<MetaFoto | null>(null);
  const [percorso, setPercorso] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [caricando, setCaricando] = useState(false);
  const [erroreCarico, setErroreCarico] = useState<string | null>(null);

  const [analisi, setAnalisi] = useState<A | null>(null);
  const [leggendo, setLeggendo] = useState(false);
  const [erroreLettura, setErroreLettura] = useState<string | null>(null);

  const [contactId, setContactId] = useState<string | null>(null);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);
  const [config, setConfig, resetConfig, storia] = useRenderHistory<ConZone<C>>(modulo.iniziale);

  const [generando, setGenerando] = useState(false);
  const [secondi, setSecondi] = useState(0);
  const [risultato, setRisultato] = useState<string | null>(null);
  const [fallito, setFallito] = useState<Fallimento | null>(null);

  const controllo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orologio = useRef<ReturnType<typeof setInterval> | null>(null);
  // Una risposta vale solo per la foto e per il render che l'hanno chiesta.
  const lettura = useRef(0);
  const giro = useRef(0);

  const fermaAttesa = useCallback(() => {
    if (controllo.current) clearTimeout(controllo.current);
    if (orologio.current) clearInterval(orologio.current);
    controllo.current = null;
    orologio.current = null;
  }, []);
  useEffect(() => () => { giro.current += 1; lettura.current += 1; fermaAttesa(); }, [fermaAttesa]);
  useEffect(() => () => { if (anteprima?.startsWith("blob:")) URL.revokeObjectURL(anteprima); }, [anteprima]);

  // Arrivati dalla pianta («Render esterni»): la vista 3D è già la foto di partenza.
  const { pianta, note } = modulo;
  useEffect(() => {
    const d = pianta && prendiDaPianta(pianta);
    if (!d) return;
    const url = URL.createObjectURL(d.file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- La foto è una consegna esterna, presa una volta sola.
    setFoto(d.file);
    setAnteprima(url);
    void misura(url).then(setMeta);
    if (d.nota) setConfig((c) => ({ ...c, [note]: [(c as Record<string, unknown>)[note], d.nota].filter(Boolean).join("\n") }));
  }, [pianta, note, setConfig]);

  const azzeraFoto = () => {
    giro.current += 1;
    lettura.current += 1;
    fermaAttesa();
    setPercorso(null);
    setSessionId(null);
    setAnalisi(null);
    setLeggendo(false);
    setErroreLettura(null);
    setErroreCarico(null);
    setRisultato(null);
    setFallito(null);
  };

  /** Le scelte già fatte restano; le zone segnate no, erano di un'altra foto. */
  const nuovaFoto = (file: File, m: MetaFoto) => {
    azzeraFoto();
    resetConfig((c): ConZone<C> => ({ ...c, zone_foto: undefined }));
    setFoto(file);
    setAnteprima(URL.createObjectURL(file));
    setMeta(m);
  };

  const nuovoRender = () => {
    azzeraFoto();
    setFase("foto");
    setFoto(null);
    setAnteprima(null);
    setMeta(null);
    resetConfig(modulo.iniziale);
  };

  const leggiFoto = async (sid: string, dove: string, m: MetaFoto | null) => {
    if (!modulo.leggi) return;
    const mia = ++lettura.current;
    setLeggendo(true);
    setErroreLettura(null);
    try {
      const letta = await modulo.leggi({ sessionId: sid, percorso: dove, meta: m });
      if (mia === lettura.current) setAnalisi(letta);
    } catch (e) {
      if (mia !== lettura.current) return;
      setErroreLettura(testoGrezzoErrore(e) || t("Errore"));
      if (modulo.ripiego) setAnalisi(modulo.ripiego(m));
    } finally {
      if (mia === lettura.current) setLeggendo(false);
    }
  };

  /** Dalla foto alle scelte: la prima volta carica la foto e apre la sessione. */
  const vaiAlleScelte = async () => {
    if (sessionId) return setFase("scelte");
    if (!foto || !companyId || !user || caricando) return;
    setCaricando(true);
    setErroreCarico(null);
    try {
      const est = foto.name.split(".").pop()?.toLowerCase() ?? "";
      const { storagePath } = await uploadRenderOriginal({
        bucket: modulo.bucket,
        path: modulo.percorso(companyId, ["jpg", "jpeg", "png", "webp"].includes(est) ? est : "jpg"),
        file: foto,
      });
      const m = meta ?? (anteprima ? await misura(anteprima) : null);
      const { data, error } = await tabella(modulo.tabella)
        .insert({
          company_id: companyId,
          created_by: user.id,
          status: "pending",
          original_photo_url: storagePath,
          config: jsonPayload(config),
          contact_id: contactId,
          opportunity_id: opportunityId,
          ...modulo.colonne,
        })
        .select("id")
        .single();
      if (error || !data) throw error ?? new Error(t("Creazione sessione fallita"));
      setMeta(m);
      setPercorso(storagePath);
      setSessionId(data.id);
      // Si comincia a scegliere subito: la lettura della foto gira intanto.
      setFase("scelte");
      void leggiFoto(data.id, storagePath, m);
    } catch (e) {
      setErroreCarico(messaggioErrore(e));
    } finally {
      setCaricando(false);
    }
  };

  const chiudi = (esito: { url: string } | { fallito: Fallimento }) => {
    fermaAttesa();
    setGenerando(false);
    if ("fallito" in esito) return setFallito(esito.fallito);
    setFallito(null);
    setRisultato(esito.url);
    if (!companyId) return;
    for (const queryKey of [...modulo.chiavi(companyId), ["render-credits", companyId]]) void queryClient.invalidateQueries({ queryKey });
  };

  const aspetta = (sid: string, mio: number) => {
    const inizio = Date.now();
    let volte = 0;
    const guarda = async () => {
      if (Date.now() - inizio >= modulo.attesaMax * 1000) {
        return chiudi({ fallito: { messaggio: t("Il render sta impiegando più del previsto."), scaduto: true } });
      }
      let riga: RigaStato | null = null;
      try {
        ({ data: riga } = await tabella(modulo.tabella).select("status, result_urls, error_message").eq("id", sid).single());
      } catch { /* rete caduta per un momento: si riprova al prossimo giro */ }
      if (mio !== giro.current) return;
      const url = riga?.result_urls?.[0];
      if (riga?.status === "completed" && url) {
        await preloadImage(url);
        if (mio === giro.current) chiudi({ url });
        return;
      }
      if (riga?.status === "failed") return chiudi({ fallito: { messaggio: riga.error_message || t("Render fallito. Riprova.") } });
      controllo.current = setTimeout(() => void guarda(), INTERVALLI[Math.min(volte++, INTERVALLI.length - 1)]);
    };
    void guarda();
  };

  const genera = async () => {
    if (!sessionId || !companyId || generando) return;
    const sid = sessionId;
    const mio = ++giro.current;
    fermaAttesa();
    setGenerando(true);
    setFallito(null);
    setSecondi(0);
    setFase("render");
    const inizio = Date.now();
    orologio.current = setInterval(() => setSecondi(Math.round((Date.now() - inizio) / 1000)), 1000);
    let guardando = false;
    const guarda = () => { if (!guardando) { guardando = true; aspetta(sid, mio); } };

    try {
      const pronta = modulo.prepara ? await modulo.prepara(config, { analisi, meta, companyId }) : config;
      const salvataggio = await salvaConfigurazioneSessione({
        tabella: modulo.tabella, sessionId: sid, companyId, config: pronta,
        ...(modulo.tabella === "render_pavimento_sessions" ? { analisiPavimento: analisi } : {}),
      });
      if (mio !== giro.current) return;
      if (salvataggio.ok === false) return chiudi({ fallito: { messaggio: t(salvataggio.messaggio) } });

      const headers = await getEdgeFunctionAuthHeaders();
      if (modulo.controllaSubito) guarda();
      const { data, error } = await supabase.functions.invoke(modulo.funzione, {
        body: {
          session_id: sid,
          config: jsonPayload(pronta),
          ...(meta ? { target_width: meta.width, target_height: meta.height } : {}),
          ...modulo.corpo?.(pronta, { analisi, meta }),
        },
        headers,
      });
      if (mio !== giro.current) return;
      if (error || data?.error) {
        throw new Error(await resolveEdgeFunctionErrorMessage({ error, data, fallback: t("Generazione fallita") }));
      }
      const url: string | undefined = data?.result_urls?.[0] ?? data?.result_url;
      if (!url) return guarda();
      await preloadImage(url);
      if (mio === giro.current) chiudi({ url });
    } catch (e) {
      if (mio !== giro.current) return;
      const messaggio = testoGrezzoErrore(e) || t("Render fallito");
      if (attesaInterrotta(messaggio)) return guarda();
      chiudi({ fallito: { messaggio: messaggio.includes("insufficient_credits") ? t("Crediti render insufficienti. Acquista nuovi crediti.") : messaggio } });
    }
  };

  useContattoSessione(modulo.tabella, sessionId, contactId, opportunityId);

  const raggiungibili: FaseRender[] = generando
    ? []
    : ["foto", ...(sessionId ? ["scelte" as const] : []), ...(risultato || fallito ? ["render" as const] : [])];

  return {
    fase, setFase, raggiungibili,
    anteprima, meta, nuovaFoto, caricando, erroreCarico, vaiAlleScelte,
    analisi, leggendo, erroreLettura,
    rileggi: () => { if (sessionId && percorso) void leggiFoto(sessionId, percorso, meta); },
    /** Senza la lettura (o il suo ripiego) non si sa a quali aperture applicare le scelte. */
    attendeLettura: !!modulo.ripiego && !analisi,
    config, setConfig, storia,
    contatto: { contactId, opportunityId, onContactChange: setContactId, onOpportunityChange: setOpportunityId },
    companyId, sessionId, generando, secondi, risultato, fallito, genera, nuovoRender,
  };
}

export type FlussoRender<C extends object, A = null> = ReturnType<typeof useFlussoRender<C, A>>;
