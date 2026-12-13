import { cacheSerie, riusaVista } from "./cacheSerie";
import { esitoSessione, presaInCarico } from "./esitoSessione";
import { esigiVerificaDocumento } from "../../../../shared/planimetrie/verificaDocumento.ts";
import { applicaMaterialiProgetto, materialiDellaStanza } from "../../../../shared/planimetrie/materialiProgetto.ts";
import { preparaMaterialiStanza } from "@/lib/render/roomMaterialsBoard";
/**
 * Render in serie dalla pianta: più stanze, o più stili per la stessa stanza, con un clic.
 *
 * Ogni render è una normale `render_stanza_sessions` come quella della pagina della stanza
 * (`RenderPlanimetriaStanza`): stessa partenza dalla vista 3D dentro la stanza, stessa pianta
 * della stanza allegata, stessi crediti (uno per render) e rimborsi se fallisce. Qui si sceglie
 * da soli l'inquadratura (`vistaDentroLocale`) e la configurazione nasce da un'idea pronta.
 */
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_STANZA_CONFIG } from "@/components/render-stanza/StanzaConfigForm";
import { caricaFotogramma } from "@/components/planimetrie/Vista3DPigra";
import { vistaInternaArredata } from "@/lib/planimetrie/tred";
import { configPerApertureInquadrate, riferimentiFotogramma } from "./configFotogramma";
import { uploadRenderOriginal } from "@/lib/render/renderStorage";
import { getEdgeFunctionAuthHeaders, resolveEdgeFunctionErrorMessage } from "@/modules/render/lib/edgeFunctionClient";
import { applicaIdea, type IdeaPronta } from "@/modules/render-stanza/lib/ideePronte";
import type { ConfigurazioneStanza } from "@/modules/render-stanza/lib/types";
import type { Planimetria } from "../../../../shared/planimetrie/modello.ts";
import { svgPiantaStanza } from "../../../../shared/render-planimetria/piantaStanza.ts";
import { vincoliDellaStanza } from "../../../../shared/render-planimetria/vincoli.ts";
import { fraseErroreRender, pngDaSvg, tipoStanzaDaDestinazione, type PlanimetriaNelRender } from "./renderDallaPianta";

export interface LavoroRender {
  confronto?: PlanimetriaNelRender["confronto"];
  chiave: string;
  localeId: string;
  localeNome: string;
  idea: IdeaPronta;
  /** Il piano della stanza, se non è quello del contesto (render di tutto l'edificio). */
  livelloId?: string;
}

/** Stanze × idee, nell'ordine: prima tutte le stanze con la prima idea, poi la seconda… */
export function lavoriDaFare(stanze: Array<{ id: string; nome: string; livelloId?: string; piano?:string }>, idee: IdeaPronta[]): LavoroRender[] {
  return idee.flatMap((idea) => stanze.map((s) => ({ chiave: JSON.stringify([s.livelloId,s.id,idea.id]), localeId: s.id, localeNome: s.piano ? s.nome+" · "+s.piano : s.nome, idea, ...(s.livelloId ? { livelloId: s.livelloId } : {}) })));
}

/** La configurazione del render: quella predefinita, il tipo di stanza dalla destinazione, poi l'idea. */
export function configPerStanza(destinazione: string, idea: IdeaPronta, nota?: string): ConfigurazioneStanza {
  const base: ConfigurazioneStanza = { ...structuredClone(DEFAULT_STANZA_CONFIG), tipo_stanza: tipoStanzaDaDestinazione(destinazione) };
  const c = applicaIdea(base, idea);
  const extra = nota?.trim();
  return extra ? { ...c, note_libere: `${c.note_libere}\n${extra}` } : c;
}

type Fotogramma = Awaited<ReturnType<Awaited<ReturnType<typeof caricaFotogramma>>>>;
export interface ContestoSerie {
  companyId: string;
  userId: string;
  planimetriaId: string;
  versione: number;
  documento: Planimetria;
  livelloId: string;
  /** «fatto» oppure «progetto:<id proposta>». */
  ambito: string;
  nota?: string;
  qualita_render?: "standard" | "alta";
}

// Il dialogo crea un contesto per lancio. Nessun riuso fra serie o aziende.
const serie = new WeakMap<ContestoSerie, {
  piano: ReturnType<typeof cacheSerie>;
  vista: ReturnType<typeof riusaVista<Fotogramma>>;
}>();

/**
 * Avvia un render e ritorna l'id della sessione appena la funzione l'ha preso in carico (o ha
 * superato il tempo del gateway: allora il render va avanti e si controlla dalla sessione).
 */
export async function avviaRenderStanza(contesto: ContestoSerie, lavoro: LavoroRender): Promise<string> {
  esigiVerificaDocumento(contesto.documento, "render");
  // un'altra stanza dell'edificio: il suo piano; se lì la proposta non c'è, com'è oggi
  const livelloId = lavoro.livelloId ?? contesto.livelloId;
  const livello = contesto.documento.livelli.find((l) => l.id === livelloId);
  const propostaQui = contesto.ambito.startsWith("progetto:") && livello?.proposte.some((p) => `progetto:${p.id}` === contesto.ambito);
  if (!livello || (contesto.ambito !== "fatto" && !contesto.documento.livelli.some(l => l.proposte.some(p => "progetto:" + p.id === contesto.ambito)))) {
    throw new Error("Piano o variante non disponibili. Riapri la pianta.");
  }
  const ctx: ContestoSerie = { ...contesto, livelloId, ambito: contesto.ambito === "fatto" || propostaQui ? contesto.ambito : "fatto" };
  const vincoli = vincoliDellaStanza(ctx.documento, { livello_id: ctx.livelloId, ambito: ctx.ambito, locale_id: lavoro.localeId });
  if (!vincoli) throw new Error("Stanza non trovata nella pianta.");
  const propostaId = ctx.ambito.startsWith("progetto:") ? ctx.ambito.slice("progetto:".length) : undefined;
  let cache = serie.get(contesto);
  if (!cache) {
    cache = { piano: cacheSerie(ctx.documento, contesto.ambito), vista: riusaVista<Fotogramma>() };
    serie.set(contesto, cache);
  }
  const piante = cache.piano(ctx.livelloId, propostaId);
  const pianta = ctx.ambito === "fatto" ? piante.fatto : piante.progetto;
  const locale3D = pianta.locali.find((l) => l.id === lavoro.localeId);
  if (!locale3D) throw new Error("Stanza non trovata nel 3D.");


  const vista = ctx.ambito === "fatto" ? "fatto" : "progetto";
  const f = await cache.vista(JSON.stringify([livelloId, ctx.ambito, lavoro.localeId]), async () => {
    const cattura = await caricaFotogramma();
    return cattura({ pianta, localeId: lavoro.localeId, telecamera: vistaInternaArredata(pianta, lavoro.localeId, { vista }), vista, larghezza: 1536, altezza: 1024 });
  });

  const ora = Date.now();
  const casuale = Math.random().toString(36).slice(2, 7);
  const { storagePath } = await uploadRenderOriginal({
    bucket: "stanza-originals",
    path: `${ctx.companyId}/${ora}_${casuale}_original.png`,
    file: new File([f.png], "vista-3d.png", { type: "image/png" }),
  });
  const rif: PlanimetriaNelRender = {
    planimetria_id: ctx.planimetriaId,
    versione: ctx.versione,
    livello_id: ctx.livelloId,
    ambito: ctx.ambito,
    materiali_ambito: contesto.ambito,
    locale_id: lavoro.localeId,
    locale_nome: vincoli.locale.nome,
    ...(lavoro.confronto ? { confronto: lavoro.confronto } : {}),
    partenza: "vista_3d",
    ...riferimentiFotogramma(f.metadati),
    pianta_path: null,
  };
  try {
    const png = await pngDaSvg(svgPiantaStanza(vincoli, { lingua: "en" }));
    const percorso = `${ctx.companyId}/${ora}_${casuale}_pianta.png`;
    const { error } = await supabase.storage.from("stanza-originals").upload(percorso, png, { contentType: "image/png", upsert: true });
    if (!error) rif.pianta_path = percorso;
  } catch { /* si va avanti con misure e aperture scritte */ }

  const scelte = configPerApertureInquadrate(configPerStanza(vincoli.locale.destinazione, lavoro.idea, ctx.nota), f.metadati);
  const materiali = materialiDellaStanza(ctx.documento,contesto.ambito,vincoli.locale.finiture);
  const config = await preparaMaterialiStanza(applicaMaterialiProgetto({ ...scelte, qualita_render: ctx.qualita_render ?? "alta" }, materiali), ctx.companyId);
  const { data: nuova, error: errSessione } = await supabase
    .from("render_stanza_sessions")
    .insert({ company_id: ctx.companyId, created_by: ctx.userId, status: "pending", original_photo_url: storagePath, config: { ...config, planimetria: rif } as never })
    .select("id")
    .single();
  if (errSessione || !nuova) throw new Error("Render non avviato: riprova.");
  const sid = (nuova as { id: string }).id;

  const headers = await getEdgeFunctionAuthHeaders();
  const { data: risposta, error: errFn } = await supabase.functions.invoke("generate-room-render", {
    body: { session_id: sid, config: { ...config, planimetria: rif }, target_width: 1536, target_height: 1024 },
    headers,
  });
  if (errFn || !presaInCarico(risposta, sid)) {
    const msg = await resolveEdgeFunctionErrorMessage({ error: errFn, data: risposta, fallback: "Render non avviato" });
    if (!/idle timeout|timeout limit|150s/i.test(msg)) throw new Error(fraseErroreRender(msg));
  }
  return sid;
}

export type StatoLavoro = "in_coda" | "preparo" | "in_corso" | "pronto" | "fallito" | "fermato";

export async function statoSessioni(ids: string[], companyId: string): Promise<Map<string, { stato: StatoLavoro; url?: string; errore?: string }>> {
  const out = new Map<string, { stato: StatoLavoro; url?: string; errore?: string }>();
  if (!ids.length || !companyId) return out;
  const { data,error } = await supabase.from("render_stanza_sessions").select("id, status, result_urls, error_message").eq("company_id",companyId).in("id", ids);
  if(error)throw error;
  for (const r of (data ?? []) as Array<{ id: string; status: string; result_urls: string[] | null; error_message: string | null }>) {
    out.set(r.id, esitoSessione(r));
  }
  return out;
}
