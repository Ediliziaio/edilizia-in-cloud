/**
 * «Ordine e pagine»: l'azienda decide in che ordine escono i capitoli del
 * preventivo, quali nascondere, e aggiunge le sue pagine (certificazioni,
 * showroom, un lavoro di cui va fiera).
 *
 * Stesso blocco negli otto editor dei moduli edili. L'ordine mostrato qui è
 * quello che il PDF usa davvero (`ordineEffettivo`), così l'anteprima a lato e
 * il documento consegnato dicono la stessa cosa.
 *
 * Testi, contenuto e foto di una pagina si scrivono nella sua sezione dell'editor
 * (vedi pagineEditor.ts): da qui la matita ci porta. Qui restano le pagine vostre e
 * le foto delle pagine che una sezione non ce l'hanno (il computo, il prezzo).
 */
import { LibreriaStudio } from "./LibreriaStudio";
import { useMemo, useState, type ReactNode } from "react";
import { Copy, GripVertical, ArrowDown, ArrowUp, Camera, Eye, EyeOff, FilePlus2, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RichTextEditorSafe } from "@/components/ui/rich-text-editor-safe";
import { cn } from "@/lib/utils";
import {
  CAPITOLI_EDILI, chiaveLibera, idLibera, leggiOrdine, leggiPagineLibere, ordineEffettivo, sposta,
  type PaginaLibera, type VoceOrdine,
} from "@/components/preventivi/pdf/ordineCapitoli";
import { EditorFotoPagina } from "@/components/preventivi/EditorFotoPagina";
import { sezioneDellaPagina } from "@/components/preventivi/pagineEditor";
import { BLOCCHI, RIEMPIMENTI_EDILI, type ChiaveFotoPagina, type SettoreBlocchi } from "../../../supabase/functions/_shared/blocchiPreventivo";
import { edileChapterAllowed, type EdileVisibilitySettings } from "./edilePageVisibility";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  /** Il valore salvato nel modello (`pdf_ordine_capitoli`): null = ordine di serie. */
  ordine: unknown;
  /** Il valore salvato nel modello (`pdf_pagine_libere`). */
  pagine: unknown;
  onOrdine: (v: VoceOrdine[] | null) => void;
  onPagine: (v: PaginaLibera[]) => void;
  /** Il campo per caricare la foto di una pagina: quello dell'editor, col suo bucket. */
  campoFoto: (valore: string | null, onChange: (url: string | null) => void) => ReactNode;
  /** Il settore del modulo: decide i testi e le foto di serie dei blocchi. */
  settore?: SettoreBlocchi;
  /** Le scelte dell'azienda su blocchi e foto (`pdf_blocchi`): con `onBlocchi`, le foto delle pagine senza sezione si cambiano qui. */
  blocchi?: unknown;
  onBlocchi?: (v: Record<string, unknown>) => void;
  /** Apre la sezione dell'editor di una pagina (la matita accanto alla pagina). */
  apriSezione?: (sezione: string) => void;
  /** Local intervention edition: reset to its own defaults, not to the entire area. */
  ordineDiSerie?: VoceOrdine[] | null;
  visibilitySettings?: EdileVisibilitySettings;
  onVisibilityChange?: (chapter: string, visible: boolean) => void;
}

const BLOCCO = new Map(BLOCCHI.map((b) => [b.chiave as string, b]));

const DESCRITTI = new Map(CAPITOLI_EDILI.map((c) => [c.chiave as string, c]));
const senzaAsterischi = (t: string) => t.replace(/\*/g, "");

export function OrdineCapitoli({ ordine, pagine, onOrdine, onPagine, campoFoto, settore, blocchi, onBlocchi, apriSezione, ordineDiSerie, visibilitySettings, onVisibilityChange }: Props) {
  const t = useT();
  const libere = useMemo(() => leggiPagineLibere(pagine, { ancheVuote: true }), [pagine]);
  const elenco = useMemo(() => ordineEffettivo(leggiOrdine(ordine), libere).map(item => ({ ...item, visibile: item.visibile && edileChapterAllowed(visibilitySettings ?? {}, item.chiave) })), [ordine, libere, visibilitySettings]);
  const [aperta, setAperta] = useState<string | null>(null);

  const salvaOrdine = (nuovo: VoceOrdine[]) => onOrdine(nuovo);
  const muovi = (chiave: string, verso: -1 | 1) => salvaOrdine(sposta(elenco, chiave, verso));
  const [trascinata, trascina] = useState<string | null>(null);
  const colloca = (dove: number) => {
    const da = elenco.findIndex(v => v.chiave === trascinata);
    trascina(null);
    if (da < 1 || dove < 1 || da === dove) return;
    let nuovo = elenco;
    const verso = da < dove ? 1 : -1;
    for (let n = da; n !== dove; n += verso) nuovo = sposta(nuovo, elenco[da].chiave, verso);
    salvaOrdine(nuovo);
  };
  const duplica = (pagina: PaginaLibera, i: number) => {
    const id = Math.random().toString(36).slice(2, 10);
    const copia = { ...pagina, id, titolo: pagina.titolo + " · " + t("Copia") };
    const ordineNuovo = [...elenco];
    ordineNuovo.splice(i+1, 0, {chiave:chiaveLibera(id),visibile:elenco[i].visibile});
    onPagine([...libere,copia]);
    onOrdine(ordineNuovo);
    setAperta(id);
  };
  const alterna = (chiave: string) => {
    const visible = !elenco.find(item => item.chiave === chiave)?.visibile;
    if (onVisibilityChange) onVisibilityChange(chiave, visible);
    else salvaOrdine(elenco.map(v => v.chiave === chiave ? { ...v, visibile: visible } : v));
  };

  const aggiungiPagina = (contenuto?: Omit<PaginaLibera,"id">) => {
    const id = Math.random().toString(36).slice(2, 10);
    const nuova: PaginaLibera = { id, occhiello: null, titolo: "La nostra *qualità*.", testoHtml: null, fotoUrl: null, didascalia: null, ...contenuto };
    const pagineNuove = [...libere, nuova];
    onPagine(pagineNuove);
    // L'ordine si salva subito con la pagina al suo posto (prima del prezzo).
    onOrdine(ordineEffettivo(elenco, pagineNuove));
    setAperta(id);
  };

  const cambiaPagina = (id: string, campo: keyof PaginaLibera, valore: string | null) =>
    onPagine(libere.map((p) => (p.id === id ? { ...p, [campo]: valore } : p)));

  const eliminaPagina = (id: string) => {
    if (!window.confirm(t("Eliminare questa pagina dal modello?"))) return;
    const pagineNuove = libere.filter((p) => p.id !== id);
    onPagine(pagineNuove);
    onOrdine(elenco.filter((v) => v.chiave !== chiaveLibera(id)));
    if (aperta === id) setAperta(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {t("Il documento esce in quest'ordine: copertina, poi l'elenco qui sotto, poi «I prossimi passi», le condizioni e la firma. I numeri dei capitoli e l'indice seguono l'ordine scelto.")}
        </p>
        <Button size="sm" variant="ghost" className="shrink-0" onClick={() => onOrdine(ordineDiSerie ?? null)} title={t("Torna all'ordine di serie")}>
          <RotateCcw className="mr-1 h-3.5 w-3.5" /> {t("Di serie")}
        </Button>
      </div>

      <ol className="divide-y rounded-lg border">
        {elenco.map((v, i) => {
          const idPagina = idLibera(v.chiave);
          const pagina = idPagina ? libere.find((p) => p.id === idPagina) ?? null : null;
          const descritto = DESCRITTI.get(v.chiave);
          const spostabile = descritto ? descritto.spostabile : true;
          const nascondibile = descritto ? descritto.nascondibile : true;
          const titolo = pagina ? senzaAsterischi(pagina.titolo) || t("Pagina senza titolo") : descritto ? t(descritto.etichetta) : v.chiave;
          const blocco = BLOCCO.get(v.chiave);
          // La pagina ha una sezione sua nell'editor: la matita porta lì.
          const sezione = apriSezione ? sezioneDellaPagina("edili", v.chiave) : null;
          // La foto che riempie la pagina quando il capitolo finisce a metà foglio: qui
          // solo per le pagine che una sezione non ce l'hanno (il computo, il prezzo).
          const chiaveFoto = settore && onBlocchi && !sezione?.foto ? (RIEMPIMENTI_EDILI as Record<string, ChiaveFotoPagina>)[v.chiave] : undefined;
          return (
            <li key={v.chiave}
              onDragOver={e=>{if(trascinata && spostabile) e.preventDefault();}}
              onDrop={e=>{if(trascinata && spostabile){ e.preventDefault(); colloca(i); }}}
              className={cn("px-3 py-2", trascinata===v.chiave && "opacity-50", !v.visibile && "bg-muted/40")}>
              <div className="flex items-center gap-2">
                {spostabile && <span draggable title={t("Trascina per spostare")}
                  onDragStart={e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",v.chiave);trascina(v.chiave);}}
                  onDragEnd={()=>trascina(null)} className="hidden cursor-grab text-muted-foreground md:block"><GripVertical size={15}/></span>}
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", !v.visibile && "text-muted-foreground line-through")}>
                    {titolo}
                    {pagina ? <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">{t("pagina vostra")}</span> : null}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {pagina ? (pagina.testoHtml || pagina.fotoUrl ? t("Testo e foto scritti da voi") : t("Ancora da scrivere: non esce finché è vuota")) : descritto?.descrizione ? t(descritto.descrizione) : null}
                  </p>
                  {blocco?.promessa && v.visibile ? (
                    <p className="text-[11px] text-amber-700">{t("Promette qualcosa al cliente: rileggila, e spegnila se non lo fate.")}</p>
                  ) : null}
                </div>
                {spostabile ? (
                  <>
                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i <= 1} onClick={() => muovi(v.chiave, -1)} aria-label={t("Sposta su {voce}", { voce: titolo })}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === elenco.length - 1} onClick={() => muovi(v.chiave, 1)} aria-label={t("Sposta giù {voce}", { voce: titolo })}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                  </>
                ) : null}
                {sezione && apriSezione ? (
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => apriSezione(sezione.id)} aria-label={t("Modifica {voce}", { voce: titolo })} title={t("Testi, contenuto e foto di questa pagina")}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
                {chiaveFoto ? (
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setAperta(aperta === `foto:${v.chiave}` ? null : `foto:${v.chiave}`)} aria-label={t("Foto di {voce}", { voce: titolo })} title={t("La foto che riempie la pagina quando il capitolo finisce a metà")}>
                    <Camera className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
                {pagina ? (
                  <>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setAperta(aperta === pagina.id ? null : pagina.id)} aria-label={t("Modifica {voce}", { voce: titolo })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => duplica(pagina,i)} aria-label={t("Duplica {voce}", {voce:titolo})}>
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => eliminaPagina(pagina.id)} aria-label={t("Elimina {voce}", { voce: titolo })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                ) : null}
                {nascondibile ? (
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => alterna(v.chiave)} aria-label={v.visibile ? t("Nascondi {voce}", { voce: titolo }) : t("Mostra {voce}", { voce: titolo })} title={v.visibile ? t("Nascondi dal documento") : t("Mostra nel documento")}>
                    {v.visibile ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </Button>
                ) : (
                  <span className="w-7 text-center text-[10px] text-muted-foreground" title={t("Il prezzo non si nasconde")}>—</span>
                )}
              </div>

              {chiaveFoto && settore && onBlocchi && aperta === `foto:${v.chiave}` ? (
                <div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {t("Esce solo quando il capitolo finisce a metà pagina, e riempie lo spazio che resterebbe bianco. Una foto già usata altrove nel documento non si ripete.")}
                  </p>
                  <EditorFotoPagina chiave={chiaveFoto} settore={settore} salvati={blocchi} onSalvati={(nuovi) => onBlocchi(nuovi)} campoFoto={campoFoto} />
                </div>
              ) : null}

              {pagina && aperta === pagina.id ? (
                <div className="mt-3 space-y-3 rounded-md border bg-background p-3">
                  <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
                    <div className="space-y-1.5">
                      <Label className="text-xs">{t("Occhiello")}</Label>
                      <Input value={pagina.occhiello ?? ""} onChange={(e) => cambiaPagina(pagina.id, "occhiello", e.target.value || null)} placeholder={t("Qualità")} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">{t("Titolo")}</Label>
                      <Input value={pagina.titolo} onChange={(e) => cambiaPagina(pagina.id, "titolo", e.target.value)} placeholder={t("Le nostre *certificazioni*.")} />
                      <p className="text-[10px] text-muted-foreground">{t("Una parola fra asterischi esce in corsivo, nel colore dell'azienda.")}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("Testo")}</Label>
                    <RichTextEditorSafe
                      value={pagina.testoHtml ?? ""}
                      onChange={(html) => cambiaPagina(pagina.id, "testoHtml", html || null)}
                      placeholder={t("Racconta quello che conta: certificazioni, lo showroom, un lavoro di cui andate fieri…")}
                      minHeight={120}
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
                    {campoFoto(pagina.fotoUrl, (url) => cambiaPagina(pagina.id, "fotoUrl", url))}
                    <div className="space-y-1.5">
                      <Label className="text-xs">{t("Didascalia della foto")}</Label>
                      <Input value={pagina.didascalia ?? ""} onChange={(e) => cambiaPagina(pagina.id, "didascalia", e.target.value || null)} placeholder={t("Il nostro showroom di Muggiò")} />
                    </div>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
        {/* «I prossimi passi» sta sempre in fondo: non si sposta, ma la sua foto si cambia. */}
        {settore && onBlocchi ? (
          <li className="px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="w-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t("I prossimi passi")}</p>
                <p className="truncate text-[11px] text-muted-foreground">{t("Sempre in fondo: la foto del lavoro finito, i passi, i contatti")}</p>
              </div>
              {apriSezione ? (
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => apriSezione("page_chiusura")} aria-label={t("Modifica I prossimi passi")} title={t("La foto di questa pagina")}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setAperta(aperta === "foto:chiusura" ? null : "foto:chiusura")} aria-label={t("Foto di I prossimi passi")} title={t("La foto di questa pagina")}>
                  <Camera className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            {!apriSezione && aperta === "foto:chiusura" ? (
              <EditorFotoPagina chiave="chiusura" settore={settore} salvati={blocchi} onSalvati={(nuovi) => onBlocchi(nuovi)} campoFoto={campoFoto} />
            ) : null}
          </li>
        ) : null}
      </ol>
      {typeof (blocchi as Record<string,unknown>|null)?.modulo_intervento==="string" && <LibreriaStudio aggiungi={aggiungiPagina}/>}

      <Button size="sm" variant="outline" onClick={()=>aggiungiPagina()}>
        <FilePlus2 className="mr-1.5 h-3.5 w-3.5" /> {t("Aggiungi una pagina vostra")}
      </Button>
    </div>
  );
}

export default OrdineCapitoli;
