import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { useBlobRef } from "./useBlobRef";
import type { PianoFoto } from "./StudioFotografico";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { Taglio } from "@/lib/planimetrie/cinemaCasa";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { movimentoValido } from "../../../shared/planimetrie/direzioneTour";
import {
  RenderRespinto,
  scegliVista,
  ClipRespinta,
  anima,
  fotografa,
  inquadra,
  leggiFoto,
  tariffa,
  type Contesto,
  type PianoScena,
  type Profilo,
  type Tariffa,
} from "./regiaAutomatica";
import { raccordoTour, ripresaLocale } from "./tred/raccordoTour";
import { montaTour } from "./tred/montaggioTour";

function Foto({ file, nome }: { file: Blob; nome: string }) {
  const ref = useBlobRef<HTMLImageElement>(file, "src");
  return <img ref={ref} alt={nome} className="aspect-video w-full rounded-md object-cover bg-black" />;
}
function Clip({ file, nome }: { file: Blob; nome: string }) {
  const ref = useBlobRef<HTMLVideoElement>(file, "src");
  return (
    <div>
      <video
        aria-label={nome}
        ref={ref}
        controls
        playsInline
        className="w-full max-h-[52vh] rounded-lg bg-black"
      />
      <Button size="sm" variant="outline" onClick={() => scaricaBlob(file, nome + ".mp4")}>
        Scarica {nome}
      </Button>
    </div>
  );
}
const select = "rounded-md border bg-background px-2 py-2 text-sm";
const avviso =
  "Questa scheda deve restare aperta. Interrompere ferma le richieste successive. Quelle già inviate possono essere addebitate.";
export default function RegistaTour({
  scene,
  piano,
  documento,
}: {
  scene: ScenaCasa[];
  piano: PianoFoto;
  documento: Planimetria;
}) {
  const { user, effectiveCompany } = useAuth();
  const [profilo, stile] = useState<Profilo>({ ora: "giorno", stile: "moderno" });
  const [righe, mostra] = useState<PianoScena[]>([]);
  const [messaggio, stato] = useState("");
  const [errore, segnala] = useState("");
  const [busy, lavora] = useState(false);
  const [fotoOk, approva] = useState(false);
  const [videoOk, consenso] = useState(false);
  const [listino, prezzo] = useState<Tariffa>();
  const [vita, animaDettagli] = useState(true);
  const [formato, orienta] = useState<Taglio>("16:9");
  const [qualita, risoluzione] = useState<"hd" | "full" | "uhd">("hd");
  const [confronto, confronta] = useState(false);
  const [passaggi, attraversa] = useState(false);
  const [film, risultato] = useState<Blob>();
  const lock = useRef<AbortController | null>(null);
  useEffect(() => () => lock.current?.abort(), []);
  const c: Contesto = {
    utente: user?.id ?? "",
    azienda: effectiveCompany?.id ?? "",
    documento,
    piano,
    profilo,
  };
  const stanze = scene
    .filter((s, i) => scene.findIndex((a) => a.piano === s.piano && a.locale === s.locale) === i)
    .slice(0, 5);
  const chiave = (s: ScenaCasa) =>
    JSON.stringify([
      "tour-v1",
      c.azienda,
      c.utente,
      piano.pianta,
      piano.versione,
      piano.ambito,
      s.piano,
      s.locale,
      s.arredoId,
      profilo.stile,
      profilo.ora,
    ]);
  function aggiorna(r: PianoScena) {
    mostra((lista) => lista.map((a) => (a.s === r.s ? r : a)));
    if (r.sid)
      try {
        localStorage.setItem(
          chiave(r.s),
          JSON.stringify({ sid: r.sid, inviata: r.inviata, reinvio: r.reinvio, panoramica: r.panoramica }),
        );
      } catch {
        segnala("Salvataggio locale non disponibile. Resta nella scheda.");
      }
  }
  async function esegui(fn: (signal: AbortSignal) => Promise<void>) {
    if (lock.current) return;
    const token = new AbortController();
    lock.current = token;
    lavora(true);
    segnala("");
    approva(false);
    consenso(false);
    try {
      await fn(token.signal);
      stato("");
    } catch (e) {
      stato("");
      segnala(
        token.signal.aborted
          ? "Sequenza interrotta. Verifica le richieste inviate."
          : e instanceof Error
            ? e.message
            : "Operazione non riuscita.",
      );
    } finally {
      lavora(false);
      lock.current = null;
    }
  }
  async function prepara(signal: AbortSignal) {
    if (!c.azienda || !c.utente) throw Error("Accesso aziendale necessario");
    const lista: PianoScena[] = [];
    for (const s of stanze) {
      signal.throwIfAborted();
      stato("Scelgo la vista · " + s.nome);
      let salvato: Pick<PianoScena, "sid" | "inviata" | "reinvio" | "panoramica"> | undefined;
      try {
        const x = JSON.parse(localStorage.getItem(chiave(s)) ?? "null");
        if (typeof x?.sid === "string") {
          salvato = {
            sid: x.sid,
            inviata: x.inviata === true,
            reinvio: x.reinvio === true,
            panoramica: x.panoramica === true,
          };
        }
      } catch {
        /* archivio non disponibile */
      }
      // Le sessioni anteriori alla vista panoramica vanno confrontate con la loro camera originale.
      const r = await inquadra(s, c, lista.length, salvato?.panoramica ?? true);
      if (salvato) Object.assign(r, salvato);
      lista.push(r);
    }
    mostra(lista);
    try {
      prezzo(await tariffa(c, lista));
    } catch {
      prezzo(undefined);
    }
  }
  const daFare = righe.filter((r) => !r.sid).length;
  const pronte = righe.filter((r) => r.foto);
  const daAnimare = pronte.filter((r) => !r.clip && !r.inviata);
  const finite = righe.filter((r) => r.clip);
  async function render(signal: AbortSignal) {
    if (daFare && !fotoOk) return;
    const problemi: string[] = [];
    for (const r of righe) {
      signal.throwIfAborted();
      if (r.foto) continue;
      stato("Render e verifica geometria · " + r.s.nome);
      let corrente = r;
      try {
        const sid =
          r.sid ??
          (await fotografa(c, r, signal, (id) => {
            corrente = { ...r, sid: id };
            aggiorna(corrente);
          }));
        const foto = await leggiFoto(c, r.s, sid, signal);
        aggiorna({ ...corrente, ...foto });
      } catch (e) {
        if (signal.aborted) throw e;
        if (e instanceof RenderRespinto && !corrente.inviata) {
          try {
            localStorage.removeItem(chiave(r.s));
          } catch {
            /* archivio non disponibile */
          }
          aggiorna({ ...corrente, sid: undefined });
        }
        problemi.push(r.s.nome + " · " + (e instanceof Error ? e.message : "Render non disponibile"));
        if (!corrente.sid) break;
      }
    }
    if (problemi.length) throw Error(problemi.join(" · "));
  }
  const passaggio = (lista: PianoScena[], i: number) =>
    i > 0
      ? raccordoTour(
          lista[i - 1].s,
          lista[i].s,
          piano.ambito === "fatto" ? "fatto" : "progetto",
          formato,
          profilo.ora,
        )
      : undefined;
  const soglie = pronte.filter((_, i) => passaggio(pronte, i)).length;
  async function monta(lista: PianoScena[], signal: AbortSignal, locale = false) {
    const vista = piano.ambito === "fatto" ? "fatto" : "progetto";
    risultato(undefined);
    const filmato = await montaTour(
      lista.map((r, i) => ({
        locale:
          locale && !r.clip
            ? ripresaLocale(r.s, scegliVista(r.s, vista, profilo.ora, r.panoramica), vista, vita)
            : undefined,
        ingresso: passaggi ? passaggio(lista, i) : undefined,
        clip: r.clip,
        foto: r.foto,
        ...(confronto && (!locale || r.clip) ? { prima: r.vista.png, dopo: r.foto } : {}),
      })),
      formato,
      qualita,
      signal,
      (n) => stato("Montaggio · " + n + "%"),
    );
    risultato(filmato);
  }
  async function genera(signal: AbortSignal, soloRecupero = false) {
    if (!listino || (!soloRecupero && daAnimare.length && !videoOk)) return;
    const lista: PianoScena[] = [];
    const errori: string[] = [];
    for (const [indice, r] of pronte.entries()) {
      signal.throwIfAborted();
      if (r.clip) {
        lista.push(r);
        continue;
      }
      if (soloRecupero && !r.inviata) continue;
      stato("Seedance · " + r.s.nome + " · " + (indice + 1) + "/" + pronte.length);
      try {
        const clip = await anima(c, r, listino, vita, signal, () => aggiorna({ ...r, inviata: true }));
        const pronta = { ...r, clip, inviata: true };
        aggiorna(pronta);
        lista.push(pronta);
      } catch (e) {
        if (!(e instanceof ClipRespinta)) throw e;
        if (e.retry) aggiorna({ ...r, inviata: false, reinvio: true });
        errori.push(r.s.nome + " · " + e.message);
      }
    }
    if (lista.length) await monta(lista, signal);
    if (errori.length) segnala(errori.join(" · "));
  }
  const videoCosto = listino?.prova
    ? "circa " + (daAnimare.length * 1.27).toFixed(2).replace(".", ",") + " USD su OpenRouter · HD"
    : (listino?.crediti ?? 0) * daAnimare.length + " crediti render · Full HD";
  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-xl bg-[#123b36] p-5 text-white">
        <h3 className="text-xl font-semibold">Regia della casa</h3>
        <p className="mt-1 text-white/85">{stanze.length} ambienti · 5 s per ripresa · senza audio</p>
        <p className="mt-2 text-xs">
          Lo stesso profilo guida tutte le stanze. Le finiture di progetto hanno priorità. Verifica il
          risultato prima di animarlo.
        </p>
      </div>
      <fieldset disabled={busy || !!righe.length} className="flex flex-wrap items-end gap-3">
        <label>
          Stile condiviso
          <br />
          <UniformSelect
            className={select}
            value={profilo.stile}
            onChange={(e) => stile({ ...profilo, stile: e.target.value as Profilo["stile"] })}
          >
            <option value="moderno">Moderno caldo</option>
            <option value="scandinavo">Scandinavo</option>
            <option value="mediterraneo">Mediterraneo</option>
          </UniformSelect>
        </label>
        <label>
          Luce
          <br />
          <UniformSelect
            className={select}
            value={profilo.ora}
            onChange={(e) => stile({ ...profilo, ora: e.target.value as Profilo["ora"] })}
          >
            <option value="giorno">Mattino</option>
            <option value="tramonto">Tramonto</option>
            <option value="sera">Sera</option>
          </UniformSelect>
        </label>
        {!righe.length && <Button onClick={() => void esegui(prepara)}>Prepara inquadrature gratis</Button>}
      </fieldset>
      {!righe.length && <p>{stanze.map((s) => s.nome).join(" → ")}</p>}
      {righe.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {righe.map((r, i) => (
              <div key={r.s.id} className="min-w-0 space-y-2 rounded-xl border p-3">
                <strong>
                  {i + 1} · {r.s.nome}
                </strong>
                <Foto file={r.foto ?? r.vista.png} nome={(r.foto ? "Render · " : "Vista 3D · ") + r.s.nome} />
                <p className="text-xs">
                  {r.foto ? "Render AI" : r.sid ? "Render richiesto" : "Vista 3D"} ·{" "}
                  {r.vista.metadati.aperture_visibili.length}{" "}
                  {r.vista.metadati.aperture_visibili.length === 1 ? "apertura" : "aperture"} in campo ·{" "}
                  {r.vista.metadati.arredi_inquadrati?.length ?? 0}{" "}
                  {r.vista.metadati.arredi_inquadrati?.length === 1 ? "arredo" : "arredi"}
                </p>
                {r.foto && (
                  <details>
                    <summary className="cursor-pointer">Confronta con il 3D</summary>
                    <Foto file={r.vista.png} nome={"Originale " + r.s.nome} />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => scaricaBlob(r.foto!, r.s.nome + ".png")}
                    >
                      Scarica render
                    </Button>
                  </details>
                )}
                <label className="block text-xs">
                  {r.ai ? "Scelta AI" : "Movimento"}
                  <UniformSelect
                    aria-label={"Movimento " + r.s.nome}
                    className={select + " mt-1 w-full"}
                    disabled={busy || r.inviata}
                    value={r.mossa}
                    onChange={(e) => {
                      const mossa = e.target.value;
                      if (movimentoValido(mossa)) {
                        aggiorna({ ...r, mossa, ai: false });
                        consenso(false);
                      }
                    }}
                  >
                    <option value="carrello">Carrellata</option>
                    <option value="sinistra">Scorri a sinistra</option>
                    <option value="destra">Scorri a destra</option>
                    <option value="dettaglio">Dettaglio</option>
                  </UniformSelect>
                </label>
                {r.reinvio && !r.inviata && <p>Nuova conferma richiesta per il secondo invio.</p>}
                {r.clip && <Clip file={r.clip} nome={"Scena " + (i + 1)} />}
              </div>
            ))}
          </div>
          {!busy && (
            <Button
              variant="outline"
              onClick={() => {
                mostra([]);
                risultato(undefined);
                approva(false);
                consenso(false);
                prezzo(undefined);
                segnala("");
              }}
            >
              Cambia profilo
            </Button>
          )}
          {pronte.length < righe.length && (
            <fieldset disabled={busy} className="space-y-2 rounded-lg border p-3">
              {!!daFare && (
                <label className="block">
                  <input type="checkbox" checked={fotoOk} onChange={(e) => approva(e.target.checked)} />{" "}
                  Autorizzo l’invio di viste e vincoli al servizio render AI per {daFare}{" "}
                  {daFare === 1 ? "ambiente" : "ambienti"} · massimo {daFare}{" "}
                  {daFare === 1 ? "credito" : "crediti"} render
                </label>
              )}
              <Button disabled={!!daFare && !fotoOk} onClick={() => void esegui(render)}>
                {daFare ? "Genera render automatici" : "Recupera render"}
              </Button>
            </fieldset>
          )}
          <fieldset disabled={busy} className="flex flex-wrap gap-3">
            <UniformSelect
              aria-label="Formato del montaggio"
              className={select}
              value={formato}
              onChange={(e) => {
                orienta(e.target.value as Taglio);
                risultato(undefined);
              }}
            >
              {["16:9", "9:16", "1:1"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </UniformSelect>
            <UniformSelect
              aria-label="Qualità del montaggio"
              className={select}
              value={qualita}
              onChange={(e) => {
                risoluzione(e.target.value as typeof qualita);
                risultato(undefined);
              }}
            >
              <option value="hd">HD</option>
              <option value="full">Full HD</option>
              <option value="uhd">4K · upscaling</option>
            </UniformSelect>
            <label>
              <input
                type="checkbox"
                checked={confronto}
                onChange={(e) => {
                  confronta(e.target.checked);
                  risultato(undefined);
                }}
              />{" "}
              Prima e dopo · 3D e render
            </label>
            <label>
              <input
                type="checkbox"
                checked={vita}
                onChange={(e) => {
                  animaDettagli(e.target.checked);
                  consenso(false);
                }}
              />{" "}
              Movimento lieve di foglie, tende, acqua e fiamme se presenti
            </label>
          </fieldset>
          {pronte.length > 1 && (
            <label className="block">
              <input
                type="checkbox"
                disabled={busy || !soglie}
                checked={passaggi && !!soglie}
                onChange={(e) => {
                  attraversa(e.target.checked);
                  risultato(undefined);
                }}
              />{" "}
              {soglie
                ? `Passaggi 3D attraverso le porte · ${soglie} × 2 s in HD`
                : "Nessuna porta libera tra le scene consecutive. Uso la dissolvenza."}
            </label>
          )}
          <p className="text-xs">
            Ritaglio centrale per verticale e quadrato. L’esportazione ingrandisce le clip fino alla
            dimensione scelta.
          </p>
          {!listino && <p>Tariffa video non configurata. Puoi creare e scaricare i render.</p>}
          {listino && pronte.length > finite.length && (
            <fieldset disabled={busy} className="space-y-2 rounded-lg border p-3">
              {daAnimare.length > 0 && (
                <label className="block">
                  <input type="checkbox" checked={videoOk} onChange={(e) => consenso(e.target.checked)} />{" "}
                  Confermo geometria e continuità dei render pronti e autorizzo OpenRouter e ByteDance a
                  ricevere immagini e regia per {daAnimare.length} clip Seedance 2.6 · {videoCosto}
                </label>
              )}
              <Button disabled={!!daAnimare.length && !videoOk} onClick={() => void esegui(genera)}>
                {daAnimare.length ? "Anima e monta il tour" : "Recupera clip e monta"}
              </Button>
              {daAnimare.length > 0 && pronte.some((r) => r.inviata && !r.clip) && (
                <Button variant="outline" onClick={() => void esegui((s) => genera(s, true))}>
                  Recupera solo clip già inviate
                </Button>
              )}
            </fieldset>
          )}
          {pronte.length > finite.length && (
            <Button variant="outline" disabled={busy} onClick={() => void esegui((s) => monta(pronte, s))}>
              Monta senza crediti · {finite.length} clip e {pronte.length - finite.length} foto fisse
            </Button>
          )}
          {pronte.length > finite.length && (
            <div className="space-y-1">
              <Button disabled={busy} onClick={() => void esegui((s) => monta(pronte, s, true))}>
                Completa in 3D senza crediti
              </Button>
              <p className="text-xs">
                Mantiene le clip caricate. Per ogni clip mancante crea una ripresa 3D di 5 secondi che termina
                sul render. Elaborazione sul dispositivo.
              </p>
            </div>
          )}
          {!!finite.length && (
            <Button disabled={busy} onClick={() => void esegui((s) => monta(finite, s))}>
              Monta {finite.length} clip senza crediti
            </Button>
          )}
          {film && <Clip file={film} nome={"Tour-" + formato.replace(":", "x") + "-" + qualita} />}
        </>
      )}
      <p className="text-xs text-muted-foreground">{avviso}</p>
      {busy && (
        <div className="sticky bottom-1 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-950 p-3 text-white">
          <span role="status">{messaggio}</span>
          <Button variant="secondary" onClick={() => lock.current?.abort()}>
            Interrompi sequenza
          </Button>
        </div>
      )}
      {errore && (
        <p role="alert" className="text-destructive">
          {errore}
        </p>
      )}
    </div>
  );
}
