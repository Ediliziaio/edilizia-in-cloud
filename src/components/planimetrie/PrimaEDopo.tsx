/**
 * Prima e dopo nella scheda della pianta: com'è oggi e il progetto, a cursore o affiancati,
 * i lavori stanza per stanza con i costi di massima, il PDF da dare al cliente e i render AI
 * della stessa stanza prima e dopo (stessa inquadratura: la vista 3D dentro la stanza).
 */
import { useMemo, useRef, useState } from "react";
import { ChevronDown, Download, FileText, Loader2, Sparkles } from "lucide-react";
import { PreventivoDaPiantaDialog } from "@/components/planimetrie/PreventivoDaPiantaDialog";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { esportaSvg, vistaDaPlanimetria } from "@/lib/planimetrie/esporta";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento.ts";
import { avanzamento, chiaveLavoro, euro, lavoriDaPianta, nomeGenere, nomeNellaStanza, scriviQuantita, stessoRiquadro } from "@/lib/planimetrie/primaEDopo";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { useFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import { tipiDaCercare } from "@/lib/planimetrie/prezziProposti";
import { useSalvaVersionePlanimetria } from "@/lib/planimetrie/archivio";
import { Checkbox } from "@/components/ui/checkbox";
import { IDEE_PRONTE } from "@/modules/render-stanza/lib/ideePronte";
import { avviaRenderStanza } from "@/lib/planimetrie/render/renderInSerie";
import { chiaviRenderPianta, useRenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  documento: Planimetria;
  titolo: string;
  planimetriaId: string;
  versione: number;
  livelloId: string;
  /** La proposta da confrontare (quella scelta in alto, o la prima). */
  propostaId: string;
  /** Il cliente della pianta: il preventivo creato da qui nasce già suo. */
  contactId?: string | null;
  /** Utente in sola lettura: niente avanzamento da salvare. */
  sola?: boolean;
  /** Chi non vede i preventivi non vede neanche i costi di massima. */
  prezzi?: boolean;
  creaPreventivo?: boolean;
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Un SVG in PNG, con le sue proporzioni, largo `larghezza` pixel. */
async function pngDaSvg(svg: string, larghezza = 1800): Promise<Uint8Array> {
  const img = new Image();
  await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error("Pianta non disegnata.")); img.src = svgUrl(svg); });
  const c = document.createElement("canvas");
  c.width = larghezza;
  c.height = Math.round((larghezza * (img.naturalHeight || 1)) / (img.naturalWidth || 1));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("Immagine non creata."))), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export function PrimaEDopo({ documento, titolo, planimetriaId, versione, livelloId, propostaId, contactId, sola = false, prezzi = true, creaPreventivo = true }: Props) {
  const tr = useT();
  const [preventivo, setPreventivo] = useState(false);
  // Avanzamento: i lavori spuntati come fatti (bozza finché non si salva)
  const salva = useSalvaVersionePlanimetria();
  const [mostraOpere, setMostraOpere] = useState(false);
  const [soloResidui, setSoloResidui] = useState(false);
  const [fattiBozza, setFattiBozza] = useState<Set<string> | null>(null);
  const { effectiveCompany, user } = useAuth();
  const queryClient = useQueryClient();
  const [modo, setModo] = useState<"cursore" | "affiancate">("cursore");
  const [taglio, setTaglio] = useState(50);
  const [aperte, setAperte] = useState<Set<string>>(new Set());
  const [pdfInCorso, setPdfInCorso] = useState(false);
  const { data: archivioRender = [], dataUpdatedAt: ultimoControllo = 0 } = useRenderDellaPianta(planimetriaId);
  const invioRender = useRef(false);
  const [renderInCorso, setRenderInCorso] = useState(false);
  const [stanzaRender, setStanzaRender] = useState<string>("");
  const [idea, setIdea] = useState(IDEE_PRONTE[0].id);
  const riquadro = useRef<HTMLDivElement>(null);

  const livello = livelloId ? documento.livelli.find((l) => l.id === livelloId) : documento.livelli[0];
  const proposta = propostaId ? livello?.proposte.find((p) => p.id === propostaId) : livello?.proposte[0];

  const piante = useMemo(() => {
    if (!livello || !proposta) return null;
    try {
      const prima = esportaSvg(vistaDaPlanimetria(documento, { modo: "fatto", livelloId: livello.id }), { scala: 50, stile: "presentazione", sfondo: "bianco" }).svg;
      const dopo = esportaSvg(vistaDaPlanimetria(documento, { modo: mostraOpere ? "confronto" : "progetto", livelloId: livello.id, propostaId: proposta.id }), { scala: 50, stile: "presentazione", sfondo: "bianco" }).svg;
      return stessoRiquadro(prima, dopo);
    } catch {
      return null;
    }
  }, [documento, livello, proposta, mostraOpere]);
  const controllo = useMemo(() => controlloPrimaDellUso(documento, "computo"), [documento]);
  // Quantità e prezzi sono quelli dello studio della variante: lo stesso totale dell'editor e del computo.
  const tipi = useMemo(() => proposta ? tipiDaCercare(studioVariante(documento, proposta.id).righe) : [], [documento, proposta]);
  const { fonti } = useFontiPrezzi(effectiveCompany?.id, tipi, prezzi);
  const lavori = useMemo(() => (livello && proposta ? lavoriDaPianta(documento, livello.id, proposta.id, undefined, fonti) : null), [documento, livello, proposta, fonti]);
  const stanzeProgetto = proposta?.locali ?? [];
  const stanzaScelta = stanzeProgetto.find(l => l.id === stanzaRender)?.id || stanzeProgetto.find((l) => livello?.fatto.locali.some((x) => x.id === l.id))?.id || stanzeProgetto[0]?.id || "";

  if (!livello || !proposta || !piante || !lavori) return null;

  const muovi = (clientX: number) => {
    const r = riquadro.current?.getBoundingClientRect();
    if (!r) return;
    setTaglio(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)));
  };

  const scaricaPdf = async () => {
    setPdfInCorso(true);
    try {
      const [prima, dopo] = await Promise.all([pngDaSvg(piante[0]), pngDaSvg(piante[1])]);
      const { pdfPrimaEDopo } = await import("@/lib/planimetrie/primaEDopoPdf");
      const dati = await pdfPrimaEDopo({ mostraOpere, bozza: !controllo.ok, titolo, sottotitolo: `${livello.nome} — com'è oggi e ${proposta.nome}`, azienda: effectiveCompany?.name ?? undefined, prima, dopo, nomeProgetto: proposta.nome, lavori });
      const url = URL.createObjectURL(new Blob([new Uint8Array(dati).buffer as ArrayBuffer], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${titolo.replace(/[^\w-]+/g, "-").toLowerCase() || "pianta"}-prima-e-dopo${controllo.ok ? "" : "-bozza"}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success(tr(controllo.ok ? "PDF prima e dopo pronto" : "Bozza PDF pronta"));
    } catch (e) {
      toast.error(tr("PDF non creato"), { description: messaggioErrore(e) });
    } finally {
      setPdfInCorso(false);
    }
  };

  // Due render della stessa stanza, stessa inquadratura: com'è oggi (rinfrescata) e progetto con lo stile scelto.
  const esisteOggi = livello.fatto.locali.some((x) => x.id === stanzaScelta);
  const confrontiStanza = archivioRender.filter((r) => r.planimetria?.confronto?.propostaId === proposta.id
    && (!r.planimetria.confronto.stile || r.planimetria.confronto.stile === idea)
    && r.planimetria.versione === versione && r.planimetria.livello_id === livello.id && r.planimetria.locale_id === stanzaScelta);
  const confrontoAttuale = confrontiStanza[0]?.planimetria?.confronto?.id;
  const coppia = confrontiStanza.filter((r) => r.planimetria?.confronto?.id === confrontoAttuale);
  const confrontoInAttesa = coppia.some((r) => !["completed", "failed", "cancelled"].includes(r.status)
    && ultimoControllo - Date.parse(r.created_at) < 30 * 60_000);
  const ambitoProgetto = `progetto:${proposta.id}` as const;
  const pronta = (ambito: string) => {
    const sessione = coppia.find(r => r.planimetria?.ambito === ambito);
    return sessione?.status === "completed" && !!sessione.result_urls?.[0];
  };
  const soloDopo = esisteOggi && pronta("fatto") && !pronta(ambitoProgetto);
  const soloPrima = esisteOggi && !pronta("fatto") && pronta(ambitoProgetto);
  const generaPrima = esisteOggi && !soloDopo;
  const generaDopo = !soloPrima;
  const etichetta = soloDopo ? "Completa il progetto (1 credito)" : soloPrima ? "Completa lo stato di fatto (1 credito)"
    : esisteOggi ? "Render prima e dopo (2 crediti)" : "Render del progetto (1 credito)";
  const renderPrimaEDopo = async () => {
    const l = stanzeProgetto.find((x) => x.id === stanzaScelta);
    if (!controllo.prontoPerRender || sola || !l || !effectiveCompany?.id || !user?.id || invioRender.current || confrontoInAttesa) return;
    if (!window.confirm(tr(soloPrima ? "Render di «{nome}» nello stato di fatto. Costa 1 credito render. Procedo?" : generaPrima && generaDopo ? "Due render di «{nome}»: com'è oggi e con il progetto. Costano 2 crediti render. Procedo?" : "Render di «{nome}» nel progetto. Costa 1 credito render. Procedo?", { nome: l.nome }))) return;
    invioRender.current = true;
    setRenderInCorso(true);
    let avviati = 0;
    const aggiorna = () => queryClient.invalidateQueries({ queryKey: chiaviRenderPianta.dellaPianta(planimetriaId, effectiveCompany.id) });
    try {
      const base = { companyId: effectiveCompany.id, userId: user.id, planimetriaId, versione, documento, livelloId: livello.id };
      const confronto = { id: (soloPrima || soloDopo) && confrontoAttuale ? confrontoAttuale : crypto.randomUUID(), propostaId: proposta.id, stile: idea };
      const ideaOggi = IDEE_PRONTE.find((i) => i.id === "rinfresca") ?? IDEE_PRONTE[0];
      const ideaDopo = IDEE_PRONTE.find((i) => i.id === idea) ?? IDEE_PRONTE[0];
      if (generaPrima) {
        await avviaRenderStanza({ ...base, ambito: "fatto", nota: "Com'è oggi, senza lavori." }, { confronto, chiave: `${l.id}:prima`, localeId: l.id, localeNome: l.nome, idea: ideaOggi });
        avviati++;
        void aggiorna();
      }
      if (generaDopo) await avviaRenderStanza({ ...base, ambito: ambitoProgetto }, { confronto, chiave: `${l.id}:dopo`, localeId: l.id, localeNome: l.nome, idea: ideaDopo });
      toast.success(tr(soloPrima ? "Render dello stato di fatto avviato" : generaPrima && generaDopo ? "Render prima e dopo avviati" : "Render del progetto avviato"));
    } catch (e) {
      toast.error(tr(avviati ? "Prima avviato. Il render del progetto non è partito." : "Render non avviato"), { description: messaggioErrore(e) });
    } finally {
      await aggiorna();
      void queryClient.invalidateQueries({ queryKey: ["render-credits", effectiveCompany.id] });
      invioRender.current = false;
      setRenderInCorso(false);
    }
  };

  const fattiSalvati = new Set(documento.lavoriFatti?.[proposta.id] ?? []);
  const fatti = fattiBozza ?? fattiSalvati;
  const av = avanzamento(lavori, fatti);
  const visibili = soloResidui ? lavori.stanze.map(s => ({
    ...s, lavori: s.lavori.filter(l => !fatti.has(chiaveLavoro(s.stanza, l))),
  })).filter(s => s.lavori.length) : lavori.stanze;
  const spunta = (k: string, v: boolean) => setFattiBozza(() => { const n = new Set(fatti); if (v) n.add(k); else n.delete(k); return n; });
  const salvaAvanzamento = async () => {
    if (!fattiBozza) return;
    const lavoriFatti = { ...(documento.lavoriFatti ?? {}), [proposta.id]: [...fattiBozza].sort() };
    try {
      await salva.mutateAsync({ planimetriaId, documento: { ...documento, lavoriFatti }, origine: "manuale", nota: `Avanzamento lavori ${av.percentoLavori}%`, versioneAttesa: versione });
      setFattiBozza(null);
      toast.success(tr("Avanzamento salvato: {percento}%", { percento: String(av.percentoLavori ?? "") }));
    } catch (e) {
      toast.error(tr("Avanzamento non salvato"), { description: messaggioErrore(e) });
    }
  };

  const apri = (s: string) => setAperte((v) => { const n = new Set(v); if (n.has(s)) n.delete(s); else n.add(s); return n; });

  const eur = (v: number) => (prezzi ? euro(v) : "");
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{tr("Prima e dopo")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={mostraOpere} onCheckedChange={v => setMostraOpere(!!v)} />{tr("Evidenzia demolizioni e nuove opere")}</label>
          <ToggleGroup type="single" value={modo} onValueChange={(v) => v && setModo(v as typeof modo)} variant="outline" size="sm">
            <ToggleGroupItem value="cursore">{tr("Cursore")}</ToggleGroupItem>
            <ToggleGroupItem value="affiancate">{tr("Affiancate")}</ToggleGroupItem>
          </ToggleGroup>
          {prezzi && <Button size="sm" variant="outline" onClick={scaricaPdf} disabled={pdfInCorso}>
            {pdfInCorso ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            {tr(controllo.ok ? "PDF prima e dopo" : "PDF prima e dopo · Bozza")}
          </Button>}
          {creaPreventivo && prezzi && <Button size="sm" onClick={() => setPreventivo(true)} disabled={!controllo.ok || !lavori?.stanze.some(s=>s.lavori.some(l=>l.quantita>0))}>
            <FileText className="mr-1.5 h-4 w-4" />
            {tr("Crea il preventivo")}
          </Button>}
        </div>
      </div>

      {modo === "cursore" ? (
        <div
          ref={riquadro}
          className="relative w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-lg border bg-white"
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); muovi(e.clientX); }}
          onPointerMove={(e) => { if (e.buttons) muovi(e.clientX); }}
          role="slider"
          aria-label={tr("Confronto com'è oggi e progetto")}
          aria-valuenow={Math.round(taglio)}
          aria-valuemin={0}
          aria-valuemax={100}
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === "ArrowLeft") setTaglio((t) => Math.max(0, t - 5)); if (e.key === "ArrowRight") setTaglio((t) => Math.min(100, t + 5)); }}
        >
          <img src={svgUrl(piante[1])} alt={`${proposta.nome}`} className="block w-full" draggable={false} />
          <img src={svgUrl(piante[0])} alt={tr("Com'è oggi")} className="absolute inset-0 block w-full" style={{ clipPath: `inset(0 ${100 - taglio}% 0 0)` }} draggable={false} />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${taglio}%` }}>
            <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 py-1 text-[11px] font-medium text-white shadow">◀ ▶</div>
          </div>
          <span className="pointer-events-none absolute left-2 top-2 rounded bg-white/90 px-2 py-0.5 text-xs font-medium shadow-sm">{tr("Com'è oggi")}</span>
          <span className="pointer-events-none absolute right-2 top-2 rounded bg-white/90 px-2 py-0.5 text-xs font-medium text-red-700 shadow-sm">{proposta.nome}</span>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {([[tr("Com'è oggi"), piante[0]], [proposta.nome, piante[1]]] as const).map(([t, svg]) => (
            <Card key={t} className="overflow-hidden">
              <p className="border-b px-3 py-1.5 text-xs font-medium">{t}</p>
              <img src={svgUrl(svg)} alt={t} className="block w-full bg-white" />
            </Card>
          ))}
        </div>
      )}
      {!controllo.ok && <p className="rounded-md bg-orange-50 p-2 text-xs text-orange-950">
        {tr(controllo.prontoPerRender ? "Completa i controlli tecnici prima del preventivo. Il PDF è una bozza." : "Completa le verifiche sulla pianta prima del render e del preventivo. Il PDF è una bozza.")}
      </p>}
      <p className="text-xs text-muted-foreground">{mostraOpere ? tr("In giallo ciò che si demolisce, in rosso ciò che si costruisce.") : tr("Confronta lo stato di fatto con il progetto finito.")}</p>

      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold">{tr("Lavori del {piano}, stanza per stanza", { piano: livello.nome.toLowerCase() })}</p>
            {prezzi && <p className="text-sm">{tr("Stima del piano")} <span className="font-semibold">{lavori.totale>0?eur(lavori.totale):tr("Da quotare")}</span> <span className="text-xs text-muted-foreground">{tr("Solo voci con prezzo · IVA esclusa")}</span></p>}
          </div>
          {mostraOpere && <div className="grid gap-2 text-xs sm:grid-cols-2">
            {(["demolizione","costruzione"] as const).map(g=>{
              const voci=visibili.flatMap(s=>s.lavori.filter(l=>l.genere===g));
              const mancanti=voci.filter(l=>l.daQuantificare||l.prezzo===null).length;
              return <div key={g} className={g==="demolizione"?"border-l-4 border-yellow-400 pl-2":"border-l-4 border-red-500 pl-2"}>
                <b>{g==="demolizione"?"Demolizioni":"Costruzioni"} · {voci.length}</b>
                {prezzi && <p>{eur(voci.reduce((s,l)=>s+(l.daQuantificare?0:Math.round(l.importo*100)),0)/100)} · da verificare {mancanti}</p>}
              </div>;
            })}
          </div>}
          {lavori.stanze.length > 0 && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span role="status">{tr("Lavori fatti:")} <strong>{av.completati}/{av.totali} · {av.percentoLavori}%</strong></span>
                <label className="flex items-center gap-2"><Checkbox checked={soloResidui} onCheckedChange={v => setSoloResidui(!!v)} />{tr("Solo da fare")} ({av.totali - av.completati})</label>
                {fattiBozza && !sola && <Button size="sm" variant="ghost" className="h-7" disabled={salva.isPending} onClick={() => setFattiBozza(null)}>{tr("Annulla modifiche")}</Button>}
                {fattiBozza && !sola && (
                  <Button size="sm" variant="outline" className="h-7" onClick={salvaAvanzamento} disabled={salva.isPending}>
                    {salva.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}{tr("Salva l'avanzamento")}
                  </Button>
                )}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${av.percentoLavori}%` }} /></div>
              {prezzi && lavori.totale > 0 && <p className="text-xs tabular-nums text-muted-foreground">
                {tr("Valore eseguito")} {eur(av.eseguito)} ({av.percento}%) · {tr("Residuo stimato")} {eur(Math.max(0, lavori.totale - av.eseguito))} · {tr("Solo voci con prezzo")}
              </p>}
              {soloResidui && !visibili.length && <p role="status" className="text-sm text-emerald-700">{tr("Tutte le lavorazioni sono completate.")}</p>}
            </div>
          )}
          {lavori.stanze.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("Il progetto non cambia niente rispetto a oggi: disegna demolizioni, pareti nuove o impianti nella proposta.")}</p>
          ) : (
            <ul className="divide-y">
              {visibili.map((s) => (
                <li key={s.stanza}>
                  <button type="button" className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm" onClick={() => apri(s.stanza)} aria-expanded={aperte.has(s.stanza)}>
                    <span className="font-medium">{s.stanza} <span className="text-xs font-normal text-muted-foreground">· {tr(s.lavori.length === 1 ? "{n} lavoro" : "{n} lavori", { n: s.lavori.length })}</span></span>
                    <span className="flex items-center gap-2 tabular-nums">{(() => { const a = av.stanze.find((x) => x.stanza === s.stanza); return a && a.fatti > 0 ? <span className="text-xs text-emerald-700">{a.fatti + "/" + a.totali}</span> : null; })()}{eur(soloResidui ? s.lavori.reduce((n, l) => n + l.importo, 0) : s.totale)}<ChevronDown className={`h-4 w-4 transition-transform ${aperte.has(s.stanza) ? "rotate-180" : ""}`} /></span>
                  </button>
                  {aperte.has(s.stanza) && (
                    <table className="mb-2 w-full text-xs">
                      <tbody>
                        {s.lavori.map((l, i) => (
                          <tr key={i} className="border-t">
                            <td className="w-6 py-1"><Checkbox disabled={sola || salva.isPending} checked={fatti.has(chiaveLavoro(s.stanza, l))} onCheckedChange={(v) => spunta(chiaveLavoro(s.stanza, l), !!v)} aria-label={[tr("Fatto"), s.stanza, l.descrizione].join(" · ")} /></td>
                            <td className={`py-1 pr-2 ${fatti.has(chiaveLavoro(s.stanza, l)) ? "text-muted-foreground line-through" : ""}`}>{nomeNellaStanza(l.descrizione, s.stanza)}<span className="ml-1 text-muted-foreground">({nomeGenere(l.genere)})</span></td>
                            <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums">{scriviQuantita(l)}</td>
                            <td className="whitespace-nowrap py-1 text-right tabular-nums">{!prezzi ? "" : l.daQuantificare ? tr("da misurare") : l.prezzo == null ? tr("a parte") : eur(l.importo)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </li>
              ))}
            </ul>
          )}
          {prezzi && lavori.daCompletare > 0 && <p className="text-xs text-orange-800 dark:text-orange-200">{tr(lavori.daCompletare === 1 ? "1 lavoro non ha ancora un prezzo o una misura certa: il totale non lo comprende." : "{n} lavori non hanno ancora un prezzo o una misura certa: il totale non li comprende.", { n: lavori.daCompletare })}</p>}
          {prezzi && <p className="text-[11px] text-muted-foreground">{tr("Quantità e prezzi sono gli stessi dell’editor e del computo. I prezzi indicativi vanno confermati prima dell’offerta.")}</p>}
        </CardContent>
      </Card>

      {stanzeProgetto.length > 0 && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-2 p-4">
            <p className="w-full text-sm font-semibold">{tr("Render AI prima e dopo")}</p>
            <p className="w-full text-xs text-muted-foreground">{tr("La stessa stanza, dalla stessa inquadratura: com'è oggi e con il progetto, nello stile scelto.")}</p>
            <Select value={stanzaScelta} onValueChange={setStanzaRender}>
              <SelectTrigger className="h-9 w-52" aria-label={tr("Stanza")}><SelectValue placeholder={tr("Stanza")} /></SelectTrigger>
              <SelectContent>{stanzeProgetto.map((l) => <SelectItem key={l.id} value={l.id}>{l.nome}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={idea} onValueChange={setIdea}>
              <SelectTrigger className="h-9 w-52" aria-label={tr("Stile del progetto")}><SelectValue /></SelectTrigger>
              <SelectContent>{IDEE_PRONTE.map((i) => <SelectItem key={i.id} value={i.id}>{i.nome}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="sm" className="gap-1.5 bg-primary hover:bg-primary/90" onClick={renderPrimaEDopo} disabled={!controllo.prontoPerRender || sola || renderInCorso || confrontoInAttesa || !stanzaScelta}>
              {renderInCorso ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {tr(etichetta)}
            </Button>
            {coppia.length > 0 && <div aria-live="polite" className="grid w-full gap-3 sm:grid-cols-2">
              {[...(esisteOggi ? ["fatto"] : []), `progetto:${proposta.id}`].map((ambito) => {
                const r = coppia.find((r) => r.planimetria?.ambito === ambito);
                const titolo = tr(ambito === "fatto" ? "Com'è oggi" : "Progetto");
                return <figure key={ambito} className="min-w-0">
                  <figcaption className="mb-1 text-xs font-medium">{titolo}</figcaption>
                  {r?.status === "completed" && r.result_urls?.[0]
                    ? <img className="w-full rounded-md" src={r.result_urls[0]} alt={`${titolo} · ${r.planimetria?.locale_nome}`} />
                    : <p className="text-xs text-muted-foreground">{tr(r?.status === "failed" ? "Generazione fallita" : r || renderInCorso ? "In elaborazione" : "Render assente")}</p>}
                </figure>;
              })}
            </div>}
          </CardContent>
        </Card>
      )}
      {lavori && (
        <PreventivoDaPiantaDialog versione={versione} aperto={preventivo} onChiudi={() => setPreventivo(false)} lavori={lavori} titolo={titolo} planimetriaId={planimetriaId} contactId={contactId} />
      )}
    </section>
  );
}
