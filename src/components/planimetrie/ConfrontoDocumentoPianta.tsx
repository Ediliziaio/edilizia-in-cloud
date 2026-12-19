import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, RotateCcw } from "lucide-react";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import type { VerificaLettura, ZonaFotoDocumento } from "../../../shared/planimetrie/letturaTipi.ts";
import { confermaVerifica, revocaVerifica, valoreSulDisegno, verificaConfermata, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import { applicaQuotaDocumento } from "@/lib/planimetrie/confermaQuoteDocumento";
import type { ArchivioRicalco } from "@/lib/planimetrie/ricalco";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VerificaSuperficie } from "./VerificaSuperficie";
import { FotoDocumentoVerifica } from "./FotoDocumentoVerifica";
import { daPlanimetria } from "./editor/adattatore";
import { impostaZoneFoto } from "@/lib/planimetrie/zoneFotoDocumento";
import { StatoVerificaDocumento } from "./ControlloPrimaDellUso";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface SorgenteDocumentoPianta { file: Blob; nome: string; foglio?: ZonaFotoDocumento }
const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

export function ConfrontoDocumentoPianta({ documento, verificaIniziale, livelloId, sorgente, archivio, onAggiorna, onSeleziona, solaLettura }: {
  documento: Planimetria; verificaIniziale?: string; livelloId?: string; sorgente?: SorgenteDocumentoPianta; archivio?: ArchivioRicalco;
  onAggiorna: (d: Planimetria, scalaPiano?: boolean) => void; onSeleziona?: (v: VerificaLettura, aggiornato?: Planimetria) => void; solaLettura?: boolean;
}) {
  const t = useT();
  const [attivaId, setAttivaId] = useState<string>(verificaIniziale);
  const [ricerca, setRicerca] = useState("");
  const verifiche = useMemo(() => verificheDelDocumento(documento), [documento]);
  const attiva = verifiche.find(v => v.id === attivaId) ?? verifiche.find(v => !verificaConfermata(documento, v)) ?? verifiche[0];
  const idFoto = attiva?.riferimento?.livelloId ?? livelloId;
  const livello = documento.livelli.find(l => l.id === idFoto) ?? documento.livelli[0];
  const percorso = documento.letturaDocumento?.sorgente?.percorso ?? livello?.ricalco?.percorso;
  const nomeFoto = sorgente?.nome ?? documento.letturaDocumento?.sorgente?.nome ?? percorso?.split("/").at(-1);
  const foto = useQuery({ queryKey: ["documento-pianta-foto", percorso], enabled: !!percorso && !!archivio && !sorgente, queryFn: () => archivio!.url(percorso!), staleTime: 60 * 60_000 });
  const aperte = verifiche.filter(v => !verificaConfermata(documento, v));
  const fatte = verifiche.length - aperte.length;
  const indiceAttiva = verifiche.indexOf(attiva);
  const prossimaAperta = verifiche.slice(indiceAttiva + 1).find(v => !verificaConfermata(documento, v)) ?? aperte[0];
  const nomeVoce = (v: VerificaLettura) => [
    documento.livelli.length > 1 && documento.livelli.find(l => l.id === v.riferimento?.livelloId)?.nome,
    v.descrizione,
  ].filter(Boolean).join(" · ");
  const filtro = ricerca.trim().toLocaleLowerCase();
  const risultati = filtro ? verifiche.filter(v => nomeVoce(v).toLocaleLowerCase().includes(filtro)) : verifiche;
  const piantaFoto = useMemo(() => daPlanimetria(documento, idFoto), [documento, idFoto]);
  const seleziona = (v: VerificaLettura) => { setAttivaId(v.id); onSeleziona?.(v); };
  const confermaEAvanza = (d: Planimetria, id: string) => {
    setRicerca("");
    onAggiorna(d);
    const tutte = verificheDelDocumento(d);
    const indice = tutte.findIndex(v => v.id === id);
    const prossima = [...tutte.slice(indice + 1), ...tutte.slice(0, indice)].find(v => !verificaConfermata(d, v));
    if (prossima) { setAttivaId(prossima.id); onSeleziona?.(prossima, d); }
  };
  return <aside aria-label={t("Confronto foto e pianta")} className="flex min-h-0 w-full shrink-0 flex-col overflow-hidden border-b bg-slate-50 lg:w-[330px] lg:border-b-0 lg:border-r xl:w-[360px]">
    {sorgente || foto.data ? <FotoDocumentoVerifica file={sorgente?.file} url={foto.data} verifiche={verifiche} attiva={attiva} pianta={piantaFoto}
      fotoRaddrizzata={nomeFoto?.endsWith("-raddrizzato.png")} onSeleziona={seleziona}
      onZone={(id, zone) => { if (!solaLettura) onAggiorna(impostaZoneFoto(documento, id, zone)); }} solaLettura={solaLettura} /> : <div className="border-b p-3"><h3 className="text-sm font-semibold">{t("Documento originale")}</h3><p className="mt-2 text-xs text-muted-foreground">{foto.isLoading ? t("Carico la foto di riferimento…") : foto.error ? t("Foto non disponibile: riprova riaprendo il progetto.") : t("La foto originale non è allegata a questa versione. Confronta le quote con il documento in tuo possesso.")}</p></div>}
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 max-lg:max-h-64">
      <div className="flex items-center justify-between text-sm"><h3 className="font-semibold">{t("Verifica una voce alla volta")}</h3><span className="text-xs tabular-nums">{fatte}/{verifiche.length}</span></div>
      {verifiche.length > 0 && <progress className="block h-1.5 w-full accent-emerald-600" aria-label={t("Verifiche completate")} max={verifiche.length} value={fatte} />}
      {verifiche.length > 2 && <Input type="search" className="h-8 text-xs" aria-label={t("Cerca controllo")} placeholder={t("Cerca piano o misura…")} value={ricerca} onChange={e => setRicerca(e.target.value)} />}
      {filtro && <div className="max-h-32 divide-y overflow-auto rounded-md border bg-white text-xs">
        {!risultati.length && <p role="status" className="p-2">{t("Nessun controllo trovato")}</p>}
        {risultati.map(v => <button key={v.id} type="button" className="block w-full p-2 text-left hover:bg-slate-100" onClick={() => { seleziona(v); setRicerca(""); }}>
          {verificaConfermata(documento, v) && "✓ "}{nomeVoce(v)}
        </button>)}
      </div>}
      {attiva && <label className="block text-xs font-medium"><span className="sr-only">{t("Controllo selezionato")}</span><select className="mt-1 block w-full rounded border bg-white p-1.5 text-xs" value={attiva.id} onChange={e => { const v = verifiche.find(v => v.id === e.target.value); if (v) { seleziona(v); setRicerca(""); } } }>
        {verifiche.map(v => <option key={v.id} value={v.id}>{verificaConfermata(documento, v) ? "✓ " : ""}{nomeVoce(v)}</option>)}</select></label>}
      {prossimaAperta && prossimaAperta !== attiva && <Button type="button" size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => { setRicerca(""); seleziona(prossimaAperta); }}>{t("Prossimo da verificare")} →</Button>}
      {attiva && <VoceVerifica key={attiva.id} verifica={attiva} documento={documento} solaLettura={solaLettura} onConferma={confermaEAvanza} onAggiorna={onAggiorna} onSeleziona={seleziona} evidenziata={attiva.id === attivaId} />}
      <p className="text-xs text-muted-foreground">{t("Conferma solo le misure verificate. Puoi salvare la bozza con i controlli ancora aperti.")}</p>
      {!!documento.letturaDocumento?.avvisiIniziali.length && <details className="rounded-lg border bg-white p-3 text-xs"><summary className="cursor-pointer font-medium">{t("Osservazioni della lettura iniziale")} <ChevronDown className="inline h-3 w-3" /></summary><ul className="mt-2 list-disc space-y-2 pl-4">{documento.letturaDocumento.avvisiIniziali.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
      <StatoVerificaDocumento documento={documento} />
    </div>
  </aside>;
}

function VoceVerifica({ verifica: v, documento, onAggiorna, onConferma, onSeleziona, solaLettura, evidenziata }: {
  verifica: VerificaLettura; documento: Planimetria; onConferma: (d: Planimetria, id: string) => void; onAggiorna: (d: Planimetria, scalaPiano?: boolean) => void; onSeleziona?: (v: VerificaLettura) => void; solaLettura?: boolean; evidenziata?: boolean;
}) {
  const t = useT();
  const [valore, setValore] = useState("");
  const [nota, setNota] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const confermata = verificaConfermata(documento, v);
  const attuale = valoreSulDisegno(documento, v);
  const conferma = () => {
    try {
      setErrore(null);
      if (v.tipo === "quota" && attuale !== null && !/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(valore.trim())) {
        setErrore(t("Inserisci una misura in centimetri, ad esempio 87,5."));
        return;
      }
      const n = Number(valore.trim().replace(",", "."));
      const nuova = v.tipo === "quota" && attuale !== null ? applicaQuotaDocumento(documento, v.id, n, nota) : confermaVerifica(documento, v.id, { nota });
      onConferma(nuova, v.id);
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Verifica non registrata.")); }
  };
  return <section aria-label={v.descrizione} className={`space-y-2 rounded-lg border bg-white p-3 ${evidenziata ? "border-orange-500 ring-2 ring-orange-200" : confermata ? "border-emerald-200" : "border-amber-200"}`}>
    <p className="text-xs font-medium leading-relaxed">{confermata && <Check className="mr-1 inline h-3.5 w-3.5 text-emerald-700" />}{v.descrizione}</p>
    {v.riferimento?.campo === "contorno" && <VerificaSuperficie documento={documento} verifica={v} solaLettura={solaLettura} onAggiorna={d => onAggiorna(d, true)} onEvidenzia={() => onSeleziona?.(v)} />}
    {confermata ? <><p className="text-xs text-emerald-800">{t("Verificata")}{v.conferma?.valoreCm !== undefined ? `: ${num(v.conferma.valoreCm)} cm` : ""}{v.conferma?.nota ? ` · ${v.conferma.nota}` : ""}</p>{!solaLettura && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => onAggiorna(revocaVerifica(documento, v.id))}><RotateCcw className="mr-1 h-3 w-3" />{t("Riapri controllo")}</Button>}</> : <>
      {v.conferma && <p className="text-xs text-amber-800">{t("Il disegno è cambiato: verifica di nuovo questa voce.")}</p>}
      {attuale !== null && <p className="text-xs text-muted-foreground">{t("Sul disegno, provvisoriamente: {attuale} cm", { attuale: num(attuale) })}</p>}
      {!!v.valoriLettiCm?.length && <div className="flex flex-wrap gap-1">{v.valoriLettiCm.map((n) => attuale === null ? <span key={n} className="rounded border px-2 py-1 text-xs">{num(n)} cm</span> : <Button type="button" size="sm" aria-pressed={valore === String(n).replace(".", ",")} variant={valore === String(n).replace(".", ",") ? "secondary" : "outline"} disabled={solaLettura} className="h-7 px-2 text-xs" key={n} onClick={() => setValore(String(n).replace(".", ","))}>{num(n)} cm</Button>)}</div>}
      {v.tipo === "quota" && attuale === null && <p className="text-xs text-muted-foreground">{t("Correggi questo dettaglio sul disegno, poi annota come l’hai verificato.")}</p>}
      {v.tipo === "quota" && attuale !== null && <Input aria-label={t("Quota verificata in cm: {descrizione}", { descrizione: String(v.descrizione ?? "") })} value={valore} onChange={(e) => setValore(e.target.value)} inputMode="decimal" placeholder={t("Misura verificata (cm)")} disabled={solaLettura} className="h-8 text-xs" />}
      {(v.tipo === "nota" || (v.tipo === "quota" && attuale === null)) && <Input aria-label={t("Nota di verifica: {descrizione}", { descrizione: String(v.descrizione ?? "") })} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} placeholder={t("Cosa hai verificato o corretto?")} disabled={solaLettura} className="h-8 text-xs" />}
      {(v.tipo === "nota" || (v.tipo === "quota" && attuale === null)) && !solaLettura && <div className="flex flex-wrap gap-1">{(["Uguale al foglio", "Misurato in cantiere", "Corretto sul disegno"] as const).map(f => <Button key={f} type="button" size="sm" variant={nota === t(f) ? "secondary" : "ghost"} className="h-6 px-2 text-[11px]" onClick={() => setNota(t(f))}>{t(f)}</Button>)}</div>}
      <div className="flex flex-wrap gap-1">{onSeleziona && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" aria-pressed={!!evidenziata} onClick={() => onSeleziona(v)}>{t("Evidenzia foto e pianta")}</Button>}{!solaLettura && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={conferma}>{v.tipo === "quota" && attuale !== null ? t("Applica quota e conferma") : t("Confermo il controllo")}</Button>}</div>
      {errore && <p role="alert" className="text-xs text-red-700">{errore}</p>}
    </>}
  </section>;
}
