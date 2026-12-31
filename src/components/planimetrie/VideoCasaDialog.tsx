import { TourCinema, type ScelteCinema, type ClipCinema } from "./TourCinema";
import type { StileVideo } from "./tred/allestisciVideo";
import { LUCI_RENDER_LOCALE, NOMI_LUCE_RENDER_LOCALE, type LuceRenderLocale } from "../../../shared/planimetrie/renderLocale";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import {MatitaVideo} from "./MatitaVideo";
import {direzione} from "@/lib/planimetrie/trattoCamera";
import {Pencil} from "lucide-react";
import {FilmatoDemo,VideoCasaAI} from "./VideoCasaAI";
import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { nomeDelTipo } from "./editor/catalogo";
import {
  recuperaVideo,
  serializzaVideo,
  soggettiScena,
} from "@/lib/planimetrie/bozzaVideo";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Film, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  eAmbienteInterno,
  type Planimetria,
} from "../../../shared/planimetrie/modello";
import { puntoInterno } from "../../../shared/planimetrie/geometria";
import { pianiDaPlanimetria } from "@/lib/planimetrie/tred";
import {
  durataCasa,
  massimoScene,
  tourAutomatico,
  movimenti,
  type FormatoCasa,
  type Movimento,
  type ScenaCasa,
} from "@/lib/planimetrie/regiaCasa";
import { useBlobRef } from "./useBlobRef";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";

export default function VideoCasaDialog({
  documento,
  pianoFoto,
  pilota,
  memoria,
  ambito,
  livello,
  locale,
  chiudi,
}: {
  documento: Planimetria;
  pianoFoto?:import("./StudioFotografico").PianoFoto;
  pilota?: {pianta:string;versione:number};
  memoria?: string;
  ambito: string;
  livello: string;
  locale?: string;
  chiudi: () => void;
}) {
  const vista = ambito === "fatto" ? "fatto" : "progetto";
  const piani = useMemo(
    () =>
      pianiDaPlanimetria(
        documento,
        vista === "progetto" ? ambito.slice(9) : undefined,
      ),
    [documento, ambito, vista],
  );
  const [pianoId, cambia] = useState(livello);
  const piano = piani.find((p) => p.id === pianoId) ?? piani[0];
  const stanze = useMemo(
    () =>
      piani.flatMap((p) => {
        const locali = p.piante[vista].locali.filter(eAmbienteInterno);
        const nomi = nomiAmbienti(locali);
        return locali.flatMap((l) => {
          const centro = puntoInterno(l.contorno);
          if (!centro) return [];
          return [
            {
              id: JSON.stringify([p.id, l.id]),
              piano: p.id,
              locale: l.id,
              nome: [nomi.get(l.id), nomi.get(l.id)===l.nome ? l.unita : undefined, piani.length > 1 ? p.nome : null]
                .filter(Boolean)
                .join(" · "),
              pianta: p.piante[vista],
              centro,
              contorno: l.contorno,
              movimento: "destra" as Movimento,
            },
          ];
        });
      }),
    [piani, vista],
  );
  const chiave = memoria ? "eic.video.v1." + memoria : undefined;
  const [bozza] = useState(() => {
    if (!chiave) return null;
    try {
      return recuperaVideo(localStorage.getItem(chiave) ?? "", stanze);
    } catch {
      return null;
    }
  });
  const [scene, setScene] = useState<ScenaCasa[]>(
    () =>
      bozza?.scene ??
      stanze.filter((s) => s.piano === livello && s.locale === locale),
  );
  const [luce, impostaLuce] = useState<LuceRenderLocale>(() => leggiAspetto().luce ?? "giorno");
  const [stile, impostaStile] = useState<StileVideo>("originale");
  const [animaInterni, anima] = useState(false);
  const [dissolvenza, sfuma] = useState(true);
  async function sceneLocali() {
    if (stile === "originale") return scene;
    const { allestisciVideo } = await import("./tred/allestisciVideo");
    return allestisciVideo(documento, scene, stile, vista === "fatto" ? undefined : ambito.slice(9));
  }
  const [schede, mostraSchede] = useState(false);
  const [hd, qualita] = useState(false);
  const [formato, orienta] = useState<FormatoCasa>(bozza?.formato ?? "16:9");
  const [nota, setNota] = useState(
    bozza ? "Sequenza ripristinata da questo browser." : "",
  );
  const [anteprima, mostraFoto] = useState<{ blob: Blob; nome: string; matita:boolean }>();
  const foto = useBlobRef<HTMLImageElement>(anteprima?.blob, "src");
  function conserva(nuove: ScenaCasa[], f: FormatoCasa) {
    mostraFoto(undefined);
    if (!chiave) return;
    try {
      if (nuove.length) localStorage.setItem(chiave, serializzaVideo(nuove, f));
      else localStorage.removeItem(chiave);
      setNota(
        nuove.length
          ? "Sequenza salvata in questo browser."
          : "Sequenza cancellata dal browser.",
      );
    } catch {
      setNota(
        "Salvataggio locale non disponibile. La sequenza resta aperta fino alla chiusura.",
      );
    }
  }
  const [file, salva] = useState<{ blob: Blob; estensione: string }>();
  const [stato, mostra] = useState("");
  const [errore, segnala] = useState("");
  const stop = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => stop.current?.abort(), []);
  const video = useBlobRef<HTMLVideoElement>(file?.blob, "src");
  const presenti = stanze.filter((s) => s.piano === piano.id);
  const punti = presenti.flatMap((s) => s.contorno);
  const xs = punti.map((p) => p.x),
    ys = punti.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const r = Math.max(w, h) / 32;
  const ordine = (id: string) => scene.findIndex((s) => s.id === id);
  const [precedente, ricorda] = useState<ScenaCasa[]>();
  // Ordine di montaggio per vicinanza, senza dedurre passaggi tra pareti.
  function completaPiano() {
    const restanti = presenti.filter(s=>ordine(s.id)<0);
    const nuove = [...scene];
    while (restanti.length && nuove.length < massimoScene) {
      const ultimo = presenti.find(s=>s.id===nuove.at(-1)?.id);
      if (ultimo) {
        const distanza = (s:typeof ultimo)=>Math.hypot(s.centro.x-ultimo.centro.x,s.centro.y-ultimo.centro.y);
        restanti.sort((a,b)=>distanza(a)-distanza(b));
      } else {
        const ingresso = restanti.findIndex(s=>/ingresso|entrata/i.test(s.nome));
        if (ingresso>0) restanti.unshift(...restanti.splice(ingresso,1));
      }
      const tappa = restanti.shift()!;
      nuove.push({ ...tappa, movimento: nuove.length % 2 ? "sinistra" : "destra" });
    }
    modifica(nuove);
  }
  function modifica(nuove: ScenaCasa[]) {
    if (stato) return;
    mostraFoto(undefined);
    ricorda(scene);
    salva(undefined);
    segnala("");
    conserva(nuove, formato);
    setScene(nuove);
  }
  function toggle(s: ScenaCasa) {
    if (ordine(s.id) >= 0) modifica(scene.filter((_, i) => i !== ordine(s.id)));
    else if (scene.length < massimoScene) modifica([...scene, s]);
  }
  function sposta(i: number, j: number) {
    const nuova = [...scene];
    [nuova[i], nuova[j]] = [nuova[j], nuova[i]];
    modifica(nuova);
  }
  async function visualizza(s: ScenaCasa, i: number,matita=false) {
    if (stop.current) return;
    const c = new AbortController();
    stop.current = c;
    segnala("");
    mostra("Preparo l’inquadratura…");
    mostraFoto(undefined);
    try {
      const { anteprimaScena } = await import("./tred/filmatoCasa");
      const blob = await anteprimaScena((await sceneLocali())[i] ?? s, vista, formato, matita ? null : 0, schede, hd, luce);
      if (!c.signal.aborted) mostraFoto({ blob, matita,nome: i + 1 + ". " + s.nome });
    } catch {
      if (!c.signal.aborted)
        segnala("Anteprima non disponibile. Controlla il 3D del progetto.");
    } finally {
      stop.current = undefined;
      mostra("");
    }
  }
  const [erroreCinema, segnalaCinema] = useState("");
  async function cinema(op: ScelteCinema, aggiungi: (c: ClipCinema) => void) {
    if (stop.current) return;
    const c = new AbortController();
    stop.current = c;
    mostra("Preparo le inquadrature…");
    segnalaCinema("");
    segnala("");
    mostraFoto(undefined);
    salva(undefined);
    try {
      const { filmatoCasa } = await import("./tred/filmatoCasa");
      const { allestisciVideo } = await import("./tred/allestisciVideo");
      const base = scene.length ? scene : tourAutomatico(stanze, []);
      const scelte = allestisciVideo(documento, base, op.stile, vista === "fatto" ? undefined : ambito.slice(9));
      const n = op.programma === "confronto" ? base.length * 2 : base.length + Number(op.esterno);
      for (const taglio of op.tagli) {
        c.signal.throwIfAborted();
        const film = await filmatoCasa(scelte, vista, taglio, true, c.signal,
          (i,p)=>mostra(taglio + " · Scena " + i + " di " + n + " · " + Math.round(((i-1)*100+p)/n) + "%"),
          op.qualita !== "rapida", op.programma !== "immobiliare", op.luce, true, true, { ...op, piani, decora: op.stile !== "originale" });
        c.signal.throwIfAborted();
        aggiungi({ formato: taglio, blob: film.blob });
      }
    } catch (e) {
      if (!c.signal.aborted) segnalaCinema(e instanceof Error ? e.message : "Tour non disponibile.");
    } finally {
      stop.current = undefined;
      mostra("");
    }
  }
  async function crea(film: boolean) {
    if (stop.current || !scene.length) return;
    mostraFoto(undefined);
    const c = new AbortController();
    stop.current = c;
    segnala("");
    mostra("Preparo il 3D…");
    try {
      const { filmatoCasa } = await import("./tred/filmatoCasa");
      const risultato = await filmatoCasa(
        film ? await sceneLocali() : scene,
        vista,
        formato,
        film,
        c.signal,
        (n, p) => mostra(`Scena ${n} di ${scene.length} · ${Math.round(((n-1)*100+p)/scene.length)}%`),
        hd,
        schede,
        luce,
        dissolvenza,
        animaInterni,
      );
      if (c.signal.aborted) return;
      if (film) salva(risultato);
      else scaricaBlob(risultato.blob, "scene-casa.zip");
    } catch (e) {
      if (!c.signal.aborted)
        segnala(
          e instanceof Error ? e.message : "Video non disponibile. Riprova.",
        );
    } finally {
      stop.current = undefined;
      mostra("");
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) chiudi();
      }}
    >
      <DialogContent className="auto-rows-max max-h-[94dvh] w-[96vw] gap-4 overflow-y-auto overscroll-contain p-3 sm:max-w-6xl sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="size-5" />
            Video della casa
          </DialogTitle>
          <DialogDescription>
            Genera il tour con le stanze suggerite oppure personalizza il percorso sulla pianta.
          </DialogDescription>
        </DialogHeader>
        <TourCinema pianoFoto={pianoFoto ? {...pianoFoto,documento} : undefined} key={ambito} piano={pilota} scene={scene.length?scene:tourAutomatico(stanze,[])} memoria={chiave} riordina={(da,a)=>{
            const lista=[...(scene.length ? scene : tourAutomatico(stanze, []))];
            lista.splice(a,0,...lista.splice(da,1));modifica(lista)
          }} riproduci={async (op,signal)=>{
            const { filmatoCasa }=await import("./tred/filmatoCasa");
            const { allestisciVideo }=await import("./tred/allestisciVideo");
            signal.throwIfAborted()
            const scelte=allestisciVideo(documento,scene.length?scene:tourAutomatico(stanze,[]),op.stile,vista==="fatto"?undefined:ambito.slice(9));
            await filmatoCasa(scelte,vista,op.tagli[0],true,signal,()=>{},false,op.programma!=="immobiliare",op.luce,false,true,{...op,qualita:"rapida",piani,decora:op.stile!=="originale"})
          }}
          progetto={vista === "progetto"} occupato={!!stato} stato={stato} errore={erroreCinema}
          sequenza={JSON.stringify(scene.map(s=>[s.id,s.movimento,s.arredoId,s.tratto]))} automatica={!scene.length} nomi={(scene.length ? scene : tourAutomatico(stanze, [])).map(s=>s.nome)} avvia={cinema} interrompi={()=>stop.current?.abort()}/>
        <h3 className="text-lg font-semibold">Personalizza il percorso</h3>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span role="status">{nota}</span>
          {scene.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!stato}
              onClick={() => modifica([])}
            >
              Svuota sequenza
            </Button>
          )}
        </div>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3 md:sticky md:top-0 md:self-start">
            <div className="flex flex-wrap gap-2">
              {piani.map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant={p.id === piano.id ? "scelta" : "outline"}
                  onClick={() => cambia(p.id)}
                >
                  {p.nome}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={!!stato || scene.length>=massimoScene || !presenti.some(s=>ordine(s.id)<0)}
                onClick={completaPiano}>Suggerisci scene del piano</Button>
              <Button size="sm" variant="outline" disabled={!!stato || scene.length >= massimoScene || !stanze.some(s => ordine(s.id) < 0)}
                onClick={() => modifica(tourAutomatico(stanze, scene))}>Completa tour della casa</Button>
              {precedente && <Button size="sm" variant="ghost" disabled={!!stato} onClick={()=>{modifica(precedente);ricorda(undefined);}}>Annulla modifica</Button>}
              <span className="text-xs text-muted-foreground">{scene.length}/{massimoScene} scene · {presenti.filter(s=>ordine(s.id)<0).length} ambienti fuori sequenza sul piano</span>
            </div>
            <p className="text-xs text-muted-foreground">Seleziona fino a cinque scene. Le linee mostrano l’ordine delle riprese.</p>
            <div className="grid min-h-48 place-items-center rounded-xl border bg-slate-50 p-3">
              {presenti.length ? (
                <svg
                  className="h-[32vh] w-full"
                  viewBox={[x - r * 2, y - r * 2, w + 4 * r, h + 4 * r].join(
                    " ",
                  )}
                  aria-label="Ordine delle riprese"
                >
                  {presenti.map((s) => (
                    <polygon
                      key={s.id}
                      points={s.contorno.map((p) => p.x + "," + p.y).join(" ")}
                      fill={ordine(s.id) >= 0 ? "#ccfbf1" : "#fff"}
                      stroke="#475569"
                      strokeWidth={r / 9}
                      onClick={() => toggle(s)}
                      className="cursor-pointer hover:fill-teal-100"
                    >
                      <title>{s.nome}</title>
                    </polygon>
                  ))}
                  {scene.map((s, i) => {
                    const a = presenti.find((l) => s.id === l.id),
                      b = presenti.find((l) => scene[i + 1]?.id === l.id);
                    return a && b ? (
                      <line
                        key={i}
                        x1={a.centro.x}
                        y1={a.centro.y}
                        x2={b.centro.x}
                        y2={b.centro.y}
                        stroke="#0f766e"
                        strokeWidth={r / 6}
                        strokeDasharray={r / 2}
                        pointerEvents="none"
                      />
                    ) : null;
                  })}
                  {presenti.map((s) => (
                    <g
                      key={s.id}
                      transform={`translate(${s.centro.x} ${s.centro.y})`}
                      onClick={() => toggle(s)}
                      className="cursor-pointer"
                    >
                      <circle
                        r={r}
                        fill={ordine(s.id) >= 0 ? "#0f766e" : "#334155"}
                      />
                      <text
                        textAnchor="middle"
                        y={r * 0.37}
                        fill="white"
                        fontSize={
                          r *
                          (scene.filter((v) => v.id === s.id).length > 1
                            ? 0.55
                            : 1.1)
                        }
                      >
                        {ordine(s.id) >= 0
                          ? scene
                              .flatMap((v, i) => (v.id === s.id ? [i + 1] : []))
                              .join("·")
                          : "+"}
                      </text>
                      <title>{s.nome}</title>
                    </g>
                  ))}
                </svg>
              ) : (
                <p>Questo piano non ha ambienti interni chiusi.</p>
              )}
            </div>
            <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
              {presenti.map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={ordine(s.id) >= 0 ? "default" : "outline"}
                  aria-pressed={ordine(s.id) >= 0}
                  disabled={
                    !!stato ||
                    (scene.length === massimoScene && ordine(s.id) < 0)
                  }
                  onClick={() => toggle(s)}
                >
                  {s.nome}
                </Button>
              ))}
            </div>
          </div>
          <fieldset disabled={!!stato} className="min-w-0 space-y-3">
            <div className="flex items-center justify-between">
              <strong>Sequenza · {durataCasa(scene.length)} s</strong>
              <select
                aria-label="Formato video"
                className="rounded border bg-background p-2 text-sm"
                value={formato}
                onChange={(e) => {
                  conserva(scene, e.target.value as FormatoCasa);
                  orienta(e.target.value as FormatoCasa);
                  mostraFoto(undefined);
                  salva(undefined);
                }}
              >
                <option value="16:9">16:9 Orizzontale</option>
                <option value="9:16">9:16 Verticale</option>
              </select>
            </div>
            <details className="space-y-3 rounded-xl border p-3">
              <summary className="cursor-pointer text-sm font-medium">Opzioni del video singolo e dell’anteprima</summary>
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm">
              Qualità video 3D
              <select aria-label="Qualità video 3D" className="max-w-full rounded border bg-background p-2" value={hd?"hd":"rapida"}
                onChange={e=>{qualita(e.target.value==="hd");mostraFoto(undefined);salva(undefined);segnala("");}}>
                <option value="rapida">Rapida · 360p · 12 fps</option>
                <option value="hd">HD · 720p · 24 fps</option>
              </select>
            </label>
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm">
              Arredo della visita
              <select className="max-w-full rounded border bg-background p-2" value={stile} onChange={e => {
                impostaStile(e.target.value as StileVideo);
                mostraFoto(undefined);
                salva(undefined);
              }}>
                <option value="originale">Come da planimetria</option>
                <option value="organico">Completa · rovere e lino</option>
                <option value="contemporaneo">Completa · contemporaneo</option>
              </select>
            </label>
            {stile !== "originale" && <p className="text-xs text-muted-foreground">Proposta illustrativa per anteprima e video 3D. Pianta, computo e scene per l’AI restano invariati.</p>}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={dissolvenza} onChange={e => { sfuma(e.target.checked); salva(undefined); }} />
              Dissolvenza tra le scene
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={animaInterni} onChange={e => { anima(e.target.checked); salva(undefined); }} />
              Anima le tende e le porte a battente libere nel video
            </label>
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm">
              Illuminazione video 3D
              <select className="rounded border bg-background p-2" value={luce} onChange={e => {
                impostaLuce(e.target.value as LuceRenderLocale);
                mostraFoto(undefined);
                salva(undefined);
              }}>
                {LUCI_RENDER_LOCALE.map(l => <option key={l} value={l}>{NOMI_LUCE_RENDER_LOCALE[l]}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={schede} onChange={e => {
                mostraSchede(e.target.checked);
                mostraFoto(undefined);
                salva(undefined);
              }} />
              Mostra nome, m² e pianta della stanza nel video 3D
            </label>
            {hd && <p className="text-xs text-muted-foreground">La qualità HD richiede più tempo e memoria. Tieni aperta la scheda durante la creazione.</p>}
            </details>
            {!scene.length && (
              <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
                Il tour usa le stanze suggerite. Seleziona una stanza sulla mappa per iniziare una sequenza manuale.
              </p>
            )}
            {scene.map((s, i) => (
              <div key={s.id + i} className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
                <div className="flex items-center gap-1">
                  <span className="mr-auto truncate text-sm font-medium">
                    {i + 1}. {s.nome}
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={"Anticipa " + s.nome}
                    disabled={!i}
                    onClick={() => sposta(i, i - 1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={"Posticipa " + s.nome}
                    disabled={i === scene.length - 1}
                    onClick={() => sposta(i, i + 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={"Rimuovi " + s.nome}
                    onClick={() => modifica(scene.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {!!soggettiScena(s).length && (
                  <select
                    className="w-full rounded border bg-background p-1 text-sm"
                    aria-label={"Inquadra " + s.nome}
                    value={s.arredoId ?? ""}
                    onChange={(e) =>
                      modifica(
                        scene.map((t, j) =>
                          i === j
                            ? { ...t,tratto:undefined, arredoId: e.target.value || undefined }
                            : t,
                        ),
                      )
                    }
                  >
                    <option value="">Vista generale</option>
                    {soggettiScena(s).map((a, j) => (
                      <option key={a.id} value={a.id}>
                        {j + 1}. {nomeDelTipo(a.tipo)}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label={"Movimento " + s.nome}
                  className="w-full rounded border bg-background p-1 text-sm"
                  value={s.tratto?"matita":s.movimento}
                  onChange={(e) =>
                    modifica(
                      scene.map((t) =>
                        s === t
                          ? { ...t,tratto:undefined, movimento: e.target.value as Movimento }
                          : t,
                      ),
                    )
                  }
                >
                  {s.tratto&&<option disabled value="matita">Movimento disegnato</option>}
                  {Object.entries(movimenti).map(([m, n]) => (
                    <option key={m} value={m}>
                      {n}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void visualizza(s, i)}
                  >
                    Anteprima
                  </Button>
                  <Button size="sm" variant="outline" onClick={()=>void visualizza(s,i,true)}>
                    <Pencil/>{s.tratto?"Modifica tratto":"Disegna movimento"}
                  </Button>
                  {soggettiScena(s).length > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={scene.length >= massimoScene}
                      onClick={() => {
                        const oggetto =
                          soggettiScena(s).find(
                            (a) =>
                              !scene.some(
                                (v) => v.id === s.id && v.arredoId === a.id,
                              ),
                          ) ?? soggettiScena(s)[0];
                        modifica([
                          ...scene.slice(0, i + 1),
                          { ...s,tratto:undefined, movimento: "zoom", arredoId: oggetto.id },
                          ...scene.slice(i + 1),
                        ]);
                      }}
                    >
                      Aggiungi dettaglio
                    </Button>
                  )}
                </div>
                {anteprima?.nome === i + 1 + ". " + s.nome && (anteprima.matita ?
                  <MatitaVideo blob={anteprima.blob} iniziale={s.tratto} formato={formato}
                    chiudi={()=>mostraFoto(undefined)}
                    applica={tratto=>modifica(scene.map((v,j)=>i===j?{...v,tratto,movimento:direzione(tratto)}:v))}/> :
                  <img
                    ref={foto}
                    alt={"Inizio scena " + anteprima.nome}
                    className="max-h-60 w-full rounded-lg object-contain"
                  />
                )}
              </div>
            ))}
          </fieldset>
        </div>
        {errore && (
          <p role="alert" className="text-sm text-destructive">
            {errore}
          </p>
        )}
        {pilota && <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-sm font-medium">Video AI e simulazioni</summary>
          {vista==="fatto" && <FilmatoDemo {...pilota} />}
          {!stato && <VideoCasaAI {...pilota}/>}
        </details>}
        <h3 className="text-sm font-semibold">Esporta la sequenza manuale · {formato}</h3>
        {file && (
          <video
            controls
            playsInline
            ref={video}
            className="max-h-[50vh] w-full rounded-lg bg-black"
          />
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {stato ? (
            <>
              <span role="status">{stato} · Tieni aperta la scheda</span>
              <Button variant="outline" onClick={() => stop.current?.abort()}>
                Interrompi
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={!scene.length}
                onClick={() => void crea(false)}
              >
                Scarica scene per Seedance
              </Button>
              {file ? (
                <Button
                  onClick={() =>
                    scaricaBlob(file.blob, "visita-casa." + file.estensione)
                  }
                >
                  Scarica video
                </Button>
              ) : (
                <Button
                  disabled={!scene.length}
                  onClick={() => void crea(true)}
                >
                  Crea video 3D · 0 crediti
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
