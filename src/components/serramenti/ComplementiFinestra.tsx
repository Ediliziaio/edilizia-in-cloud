/**
 * I complementi di una finestra, dentro il suo box nella composizione
 * dell'offerta: tapparella, zanzariera, cassonetto, persiana.
 *
 * Ogni riga ha le sue misure (il cassonetto anche la profondità), i pezzi, le
 * varianti e il prezzo del listino, che si rifà quando cambiano; scritto a mano
 * resta quello, con sotto il ritorno al listino. «Cambia
 * modello» riapre il listino sulla sua tipologia: la tapparella blindata su una
 * finestra sola. Le regole stanno in lib/serramenti/complementiFinestra.
 */
import { useEffect, useMemo, useRef } from "react";
import { ExternalLink, Package, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { SupplierProductLine } from "@/features/serramenti-listini/types";
import { useFamily } from "@/hooks/useFamilies";
import { MiniaturaDisegnoFamiglia } from "@/components/serramenti/AnteprimaDisegnoFamiglia";
import { haDisegno } from "@/lib/serramenti/disegnoDaFamiglia";
import type { FamilyWithAxes } from "@/types/articleFamily";
import type { TipologiaListino } from "@/lib/listino/lineeListino";
import { scelteDopo } from "@/lib/listino/scelteVariante";
import { haProfondita, nomeBreve, nomeComplemento, prezzoComplemento } from "@/lib/serramenti/complementiFinestra";
import { formatEuro } from "@/lib/serramenti/format";
import { useListinoGriglia } from "@/lib/serramenti/queries";
import { arrotondaPrezzo, haPrezzoAMano, scelteDellaRiga, segnaPrezzoAMano } from "@/lib/serramenti/prezzoAManoRiga";
import { misuraDaTesto, prezzoDaTesto, quantitaDaTesto } from "@/lib/serramenti/righePreventivo";
import { ATTESA_MISURA_MS, CampoNumeroVivo } from "@/components/serramenti/CampoNumeroVivo";
import { cn } from "@/lib/utils";
import { SR_ACCESSORI_TIPI, type SrAccessorioRow, type SrSerramentoRow } from "@/types/serramenti";
import { BarraComplementi } from "./BarraComplementi";
import { SceltaVariante } from "./SceltaVariante";
import { TornaAlListino } from "./TornaAlListino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type PatchComplemento = (patch: Partial<SrAccessorioRow>) => void;

/** La miniatura del complemento: il disegno della persiana, altrimenti la foto del listino, altrimenti un riquadro. */
function MiniaturaComplemento({ famiglia }: { famiglia: FamilyWithAxes | null | undefined }) {
  const riquadro = "h-12 w-12 shrink-0 rounded border border-slate-200 bg-white";
  if (famiglia && haDisegno(famiglia)) {
    return <MiniaturaDisegnoFamiglia family={famiglia} className={riquadro} />;
  }
  if (famiglia?.immagine_url) {
    return <img src={famiglia.immagine_url} alt="" loading="lazy" className={cn(riquadro, "object-contain")} />;
  }
  return (
    <div className={cn(riquadro, "flex items-center justify-center bg-slate-50 text-slate-300")} aria-hidden="true">
      <Package className="h-5 w-5" />
    </div>
  );
}

/**
 * Il prezzo di un complemento del listino, rifatto quando cambiano misure, pezzi
 * o varianti: prima una tapparella allargata o passata a motorizzata restava al
 * prezzo di prima. «Misura libera» e un prezzo scritto a mano restano com'è scritto:
 * cambia solo la casella della griglia, da cui si legge il costo.
 */
function useRicalcoloComplemento(
  a: SrAccessorioRow,
  tariffePrezzi: Map<string, number>,
  supplierLineMap: Map<string, SupplierProductLine>,
  onPatch: PatchComplemento,
) {
  const { data: griglia = [], isLoading: grigliaInCaricamento } = useListinoGriglia(a.family_id);
  const { family: famiglia, isLoading: famigliaInCaricamento } = useFamily(a.family_id);
  const modalita = famiglia?.modalita_prezzo_base ?? a.modalita_prezzo ?? null;
  const prezzoAutomatico = !!a.family_id && modalita !== "misura_libera";
  const prezzoAMano = prezzoAutomatico && haPrezzoAMano(a);
  const datiInArrivo = !!a.family_id && (grigliaInCaricamento || famigliaInCaricamento);
  const ricalcoloInSospeso = useRef<{
    L: number | null;
    H: number | null;
    Q: number;
    scelte: Record<string, string>;
  } | null>(null);
  const lineaFornitore = a.supplier_product_line_id
    ?? griglia.find((g) => g.id === a.listino_voce_id)?.supplier_product_line_id
    ?? null;

  /** Prezzo unitario dal listino con varianti e posa; null se adesso non si può calcolare. */
  const prezzoDaListino = (L: number | null, H: number | null, Q: number, scelte: Record<string, string>) => {
    if (!famiglia || !prezzoAutomatico) return null;
    if (famiglia.modalita_prezzo_base === "griglia" && griglia.length === 0) return null;
    const esito = prezzoComplemento({
      famiglia,
      valori: scelteDellaRiga(scelte),
      larghezza: L,
      altezza: H,
      quantita: Q || 1,
      posaEsclusa: a.posa_esclusa,
      griglia,
      tariffePrezzi,
      supplierLines: supplierLineMap,
      lineaFornitore,
    });
    return "errore" in esito ? null : esito;
  };

  const aggiorna = (patch: Partial<SrAccessorioRow>) => {
    const L = patch.larghezza_mm !== undefined ? patch.larghezza_mm : a.larghezza_mm;
    const H = patch.altezza_mm !== undefined ? patch.altezza_mm : a.altezza_mm;
    const Q = patch.quantita ?? a.quantita ?? 1;
    const scelte = patch.valori_assi ?? a.valori_assi ?? {};
    const prezzo = prezzoDaListino(L, H, Q, scelte);
    if (prezzo) {
      onPatch({ ...patch, ...(prezzoAMano ? {} : { prezzo_unitario: prezzo.unitario }), ...(prezzo.voce ? { listino_voce_id: prezzo.voce } : {}) });
      return;
    }
    if (prezzoAutomatico && !prezzoAMano && datiInArrivo) ricalcoloInSospeso.current = { L, H, Q, scelte };
    onPatch(patch);
  };

  // Il ricalcolo chiesto mentre griglia e varianti erano in arrivo si rifà appena
  // arrivano, con misure e scelte di quel momento.
  useEffect(() => {
    const attesa = ricalcoloInSospeso.current;
    if (!attesa || datiInArrivo) return;
    ricalcoloInSospeso.current = null;
    if (prezzoAMano) return; // nel frattempo il prezzo è stato scritto a mano
    const prezzo = prezzoDaListino(attesa.L, attesa.H, attesa.Q, attesa.scelte);
    if (!prezzo) return;
    onPatch({
      larghezza_mm: attesa.L,
      altezza_mm: attesa.H,
      quantita: attesa.Q,
      valori_assi: attesa.scelte,
      prezzo_unitario: prezzo.unitario,
      ...(prezzo.voce ? { listino_voce_id: prezzo.voce } : {}),
    });
    // Scatta solo quando i dati arrivano: il ricalcolo usa la richiesta salvata.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datiInArrivo]);

  const esitoAdesso = prezzoDaListino(a.larghezza_mm, a.altezza_mm, a.quantita ?? 1, a.valori_assi ?? {});
  const daListino = esitoAdesso ? arrotondaPrezzo(esitoAdesso.unitario) : null;
  /** Il prezzo scritto nel campo: su una voce del listino resta segnato «a mano», uguale al listino torna a seguirlo. */
  const salvaPrezzo = (scritto: number | null) => {
    if (!prezzoAutomatico) {
      onPatch({ prezzo_unitario: scritto });
      return;
    }
    if (scritto === null) return;
    const prezzo = arrotondaPrezzo(scritto);
    onPatch({ prezzo_unitario: prezzo, valori_assi: segnaPrezzoAMano(a.valori_assi, prezzo === daListino ? null : prezzo) });
  };
  const tornaAlListino = prezzoAMano && daListino !== null
    ? { importo: formatEuro(daListino), onClick: () => onPatch({ prezzo_unitario: daListino, valori_assi: segnaPrezzoAMano(a.valori_assi, null) }) }
    : null;

  const fuoriMisura = useMemo(() => {
    if (!famiglia || famiglia.modalita_prezzo_base !== "griglia" || griglia.length === 0) return false;
    if (!a.larghezza_mm || !a.altezza_mm) return false;
    const esito = prezzoComplemento({
      famiglia,
      valori: {},
      larghezza: a.larghezza_mm,
      altezza: a.altezza_mm,
      quantita: a.quantita || 1,
      posaEsclusa: true,
      griglia,
      tariffePrezzi,
      supplierLines: supplierLineMap,
      lineaFornitore,
    });
    return "errore" in esito && esito.motivo === "fuori_listino";
  }, [famiglia, griglia, a.larghezza_mm, a.altezza_mm, a.quantita, tariffePrezzi, supplierLineMap, lineaFornitore]);

  const conMisure = modalita === "mq" || modalita === "griglia";
  const scelteRiga = a.valori_assi ?? {};
  // Le varianti con un valore acceso, o già scelte sulla riga.
  const assi = (famiglia?.axes ?? []).filter((ax) => ax.values.some((v) => v.attivo) || !!scelteRiga[ax.codice]);
  return {
    famiglia,
    aggiorna,
    fuoriMisura,
    assi,
    scelteRiga,
    prezzoAutomatico,
    prezzoAMano,
    salvaPrezzo,
    tornaAlListino,
    mancaMisura: prezzoAutomatico && !prezzoAMano && conMisure && (!a.larghezza_mm || !a.altezza_mm),
  };
}

function CampoMisura({
  id, etichetta, valore, onCambia, manca = false,
}: {
  id: string;
  etichetta: string;
  valore: number | null;
  onCambia: (mm: number | null) => void;
  /** La misura serve e manca: il campo si vede. */
  manca?: boolean;
}) {
  const t = useT();
  return (
    <div className="w-[4.75rem]">
      <Label htmlFor={id} className={cn("text-[10px]", manca ? "font-semibold text-orange-700" : "text-muted-foreground")}>
        {etichetta}
      </Label>
      {/* Anche la finestra cambia le misure dei suoi complementi: il campo le segue. Non valida torna quella salvata; uguale non ricalcola. */}
      <CampoNumeroVivo
        id={id}
        inputMode="numeric"
        min={1}
        placeholder="mm"
        valore={valore}
        daTesto={misuraDaTesto}
        attesaMs={ATTESA_MISURA_MS}
        onCambia={onCambia}
        className={cn("h-8 px-2 text-xs", manca && "border-orange-300 bg-orange-50/60")}
      />
    </div>
  );
}

interface RigaProps {
  a: SrAccessorioRow;
  tariffePrezzi: Map<string, number>;
  supplierLineMap: Map<string, SupplierProductLine>;
  onPatch: PatchComplemento;
  onElimina: () => void;
  /** Riapre il listino sulla tipologia del complemento. */
  onCambiaModello?: () => void;
  /** Per un complemento senza finestra: le finestre a cui agganciarlo, numerate come nella composizione. */
  finestre?: ReadonlyArray<{ id: string; etichetta: string }>;
}

/** Un complemento: nome, misure, pezzi, prezzo, varianti. */
export function ComplementoRiga({
  a, tariffePrezzi, supplierLineMap, onPatch, onElimina, onCambiaModello, finestre,
}: RigaProps) {
  const tr = useT();
  const { famiglia, aggiorna, fuoriMisura, assi, scelteRiga, prezzoAutomatico, prezzoAMano, salvaPrezzo, tornaAlListino, mancaMisura } =
    useRicalcoloComplemento(a, tariffePrezzi, supplierLineMap, onPatch);
  const dalListino = !!a.family_id;
  const nome = a.descrizione || nomeBreve(a.tipo);
  // Solo le misure che mancano: un cassonetto ha già la larghezza della finestra.
  const misureMancanti = !a.larghezza_mm && !a.altezza_mm ? tr("la larghezza e l'altezza") : !a.larghezza_mm ? tr("la larghezza") : !a.altezza_mm ? tr("l'altezza") : "";

  const daPrezzare = !(Number(a.prezzo_unitario) > 0);
  return (
    <div className="rounded-md border border-slate-200 bg-white p-2">
      <div className="flex gap-2.5">
        <MiniaturaComplemento famiglia={famiglia} />
        <div className="min-w-0 flex-1">
          {/* Nome e azioni */}
          <div className="flex items-start gap-1.5">
            <div className="min-w-0 flex-1">
              {dalListino ? (
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-orange-700">
                    <Sparkles className="h-2.5 w-2.5" />
                    {nomeComplemento(a)}
                  </div>
                  <div className="line-clamp-2 text-sm font-medium leading-tight text-slate-800" title={nome}>{nome}</div>
                </div>
              ) : (
                <div className="flex min-w-0 gap-1">
                  <Select value={a.tipo} onValueChange={(v) => onPatch({ tipo: v })}>
                    <SelectTrigger className="h-8 w-32 shrink-0 text-xs" aria-label={tr("Tipo di complemento")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SR_ACCESSORI_TIPI.map((t) => (
                        <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    defaultValue={a.descrizione ?? ""}
                    onBlur={(e) => {
                      const descrizione = e.target.value.trim() || null;
                      if (descrizione !== (a.descrizione ?? null)) onPatch({ descrizione });
                    }}
                    placeholder={tr("Descrizione")}
                    aria-label={tr("Descrizione del complemento")}
                    className="h-8 min-w-0 text-xs"
                  />
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center">
              {onCambiaModello && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={onCambiaModello}
                  title={dalListino ? tr("Cambia modello") : tr("Scegli dal listino")}
                  aria-label={dalListino ? tr("Cambia modello di {nome}", { nome: String(nome ?? "") }) : tr("Scegli {nome} dal listino", { nome: String(nome ?? "") })}
                  className="h-7 gap-1 px-2 text-[11px] text-slate-600"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span className="max-sm:hidden">{dalListino ? tr("Cambia") : tr("Dal listino")}</span>
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={onElimina}
                className="h-7 w-7"
                aria-label={tr("Elimina {nome}", { nome: String(nome ?? "") })}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              </Button>
            </div>
          </div>

          {/* Misure, pezzi e prezzo: una riga sola */}
          <div className="mt-1.5 flex flex-wrap items-end gap-x-2 gap-y-1.5">
            <CampoMisura
              id={`${a.id}-larghezza`}
              etichetta={tr("Largh.")}
              valore={a.larghezza_mm}
              onCambia={(mm) => aggiorna({ larghezza_mm: mm })}
              manca={mancaMisura && !a.larghezza_mm}
            />
            <CampoMisura
              id={`${a.id}-altezza`}
              etichetta={tr("Alt.")}
              valore={a.altezza_mm}
              onCambia={(mm) => aggiorna({ altezza_mm: mm })}
              manca={mancaMisura && !a.altezza_mm}
            />
            {haProfondita(a) && (
              <CampoMisura
                id={`${a.id}-profondita`}
                etichetta={tr("Prof.")}
                valore={a.profondita_mm ?? null}
                onCambia={(mm) => onPatch({ profondita_mm: mm })}
                manca={!a.profondita_mm}
              />
            )}
            <div className="w-14">
              <Label htmlFor={`${a.id}-pezzi`} className="text-[10px] text-muted-foreground">{tr("Pezzi")}</Label>
              <CampoNumeroVivo
                id={`${a.id}-pezzi`}
                key={`${a.id}-pezzi`}
                min={1}
                step={1}
                valore={a.quantita}
                daTesto={quantitaDaTesto}
                onCambia={(pezzi) => { if (pezzi !== null) aggiorna({ quantita: pezzi }); }}
                className="h-8 px-2 text-xs"
              />
            </div>
            <div className="w-24">
              <Label htmlFor={`${a.id}-prezzo`} className="text-[10px] text-muted-foreground">{tr("Prezzo cad. (€)")}</Label>
              <CampoNumeroVivo
                id={`${a.id}-prezzo`}
                step="0.01"
                inputMode="decimal"
                valore={a.prezzo_unitario}
                // Una voce col suo prezzo di listino non resta senza prezzo: il campo svuotato riprende quello di prima.
                daTesto={(testo) => {
                  const scritto = prezzoDaTesto(testo);
                  return scritto === null && prezzoAutomatico ? undefined : scritto;
                }}
                attesaMs={ATTESA_MISURA_MS}
                onCambia={salvaPrezzo}
                title={prezzoAutomatico && !prezzoAMano ? tr("Dal listino: si ricalcola quando cambi misure, pezzi o varianti.") : undefined}
                className={cn("h-8 px-2 text-xs", daPrezzare && "border-orange-300 bg-orange-50/60", prezzoAMano && "border-orange-300 font-semibold")}
              />
            </div>
            <div className="ml-auto min-w-[4.5rem] pb-1.5 text-right">
              {daPrezzare ? (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-800">{tr("da prezzare")}</span>
              ) : (
                <span className="text-sm font-semibold tabular-nums text-orange-600">{formatEuro(a.prezzo_totale)}</span>
              )}
            </div>
          </div>
          {/* Sul telefono l'area da toccare resta alta 44 px, ma non apre un vuoto sotto il totale. */}
          {tornaAlListino && <div className="text-right"><TornaAlListino {...tornaAlListino} className="mt-0 max-md:-mb-2.5 max-md:-mt-3.5" /></div>}
        </div>
      </div>

      {fuoriMisura ? (
        <p className="mt-1 text-[10px] font-medium text-rose-700">{tr("Misure fuori dal listino: il prezzo non si aggiorna")}</p>
      ) : mancaMisura ? (
        <p className="mt-1 text-[10px] font-medium text-orange-700">{tr("Scrivi {misure}: il prezzo del listino si calcola da lì", { misure: misureMancanti })}</p>
      ) : null}

      {assi.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-1.5">
          {assi.map((axis) => {
            const scelto = scelteRiga[axis.codice] ?? "";
            const manca = axis.obbligatorio && !scelto;
            return (
              <div key={axis.id} className="min-w-[150px] space-y-0.5">
                <Label className={cn("text-[10px]", manca ? "font-semibold text-rose-700" : "text-muted-foreground")}>
                  {axis.nome}
                  {axis.obbligatorio ? " *" : ""}
                </Label>
                <SceltaVariante
                  values={axis.values}
                  valueId={scelto}
                  scelta={(a.scelte_assi ?? {})[axis.codice]}
                  onChange={(valueId, voce) => {
                    const scelte_assi = scelteDopo(a.scelte_assi, axis.codice, voce);
                    // Un altro colore della stessa fascia: il prezzo non cambia.
                    if (valueId === scelto) onPatch({ scelte_assi });
                    else aggiorna({ valori_assi: { ...scelteRiga, [axis.codice]: valueId }, scelte_assi });
                  }}
                  placeholder={tr("Scegli…")}
                  aria-label={axis.nome}
                  className={cn("h-7 text-xs", manca && "border-rose-300")}
                />
              </div>
            );
          })}
        </div>
      )}

      {finestre && finestre.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-1.5">
          <span className="text-[10px] text-muted-foreground">{tr("Di quale finestra è?")}</span>
          <Select value="" onValueChange={(id) => onPatch({ serramento_id: id })}>
            <SelectTrigger className="h-7 w-auto min-w-[14rem] text-xs" aria-label={tr("Aggancia {nome} a una finestra", { nome: String(nome ?? "") })}>
              <SelectValue placeholder={tr("Agganciala a una finestra")} />
            </SelectTrigger>
            <SelectContent>
              {finestre.map((f) => (
                <SelectItem key={f.id} value={f.id}>{f.etichetta}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

interface BloccoProps {
  finestra: Pick<SrSerramentoRow, "larghezza_mm" | "altezza_mm" | "quantita">;
  complementi: readonly SrAccessorioRow[];
  /** Le tipologie da complemento del listino: un bottone ciascuna. */
  tipologie: readonly TipologiaListino[];
  tariffePrezzi: Map<string, number>;
  supplierLineMap: Map<string, SupplierProductLine>;
  onAggiungi: (tipologia: TipologiaListino) => void;
  /** Un complemento fuori listino; senza, niente bottoni (una posizione che non prende complementi). */
  onAMano?: () => void;
  onCambiaModello: (a: SrAccessorioRow) => void;
  onPatch: (a: SrAccessorioRow, patch: Partial<SrAccessorioRow>) => void;
  onElimina: (a: SrAccessorioRow) => void;
  /** La tipologia che si sta aggiungendo a questa finestra. */
  inCorso: string | null;
  /** Un'aggiunta è in corso da qualche parte: i bottoni aspettano. */
  occupata: boolean;
  /** «Alla finestra 3», per lo screen reader. */
  destinazione: string;
  /** Le tipologie da complemento che il listino ha ma non propone ancora, col link per completarle. */
  daCompletare?: ReadonlyArray<{ chiave: string; nome: string; indirizzo: string }>;
}

/** Il blocco in fondo al box di una finestra: i suoi complementi e i bottoni per aggiungerne. */
export function ComplementiFinestra({
  finestra, complementi, tipologie, tariffePrezzi, supplierLineMap,
  onAggiungi, onAMano, onCambiaModello, onPatch, onElimina, inCorso, occupata, destinazione,
  daCompletare = [],
}: BloccoProps) {
  const t = useT();
  const misure = finestra.larghezza_mm && finestra.altezza_mm
    ? `${finestra.larghezza_mm} × ${finestra.altezza_mm} mm · ${finestra.quantita} pz`
    : null;
  const totaleComplementi = complementi.reduce((somma, c) => somma + (Number(c.prezzo_totale) || 0), 0);
  return (
    <section aria-label={t("Complementi di questa finestra")} className="rounded-md border border-orange-100 bg-orange-50/40 p-2.5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h4 className="text-[10px] font-semibold uppercase tracking-wide text-orange-700">
          {t("Complementi di questa finestra")}{complementi.length > 0 ? ` · ${complementi.length}` : ""}
          {totaleComplementi > 0 ? ` · ${formatEuro(totaleComplementi)}` : ""}
        </h4>
        <p className={cn("text-[10px]", misure ? "text-muted-foreground" : "font-medium text-orange-700")}>
          {misure
            ? t("Misure della finestra: {misure}", { misure: String(misure) })
            : t("Scrivi le misure della finestra: i complementi le prendono da qui")}
        </p>
      </div>
      {complementi.length > 0 && (
        <div className="mb-2 space-y-1.5">
          {complementi.map((a) => (
            <ComplementoRiga
              key={a.id}
              a={a}
              tariffePrezzi={tariffePrezzi}
              supplierLineMap={supplierLineMap}
              onPatch={(patch) => onPatch(a, patch)}
              onElimina={() => onElimina(a)}
              onCambiaModello={() => onCambiaModello(a)}
            />
          ))}
        </div>
      )}
      {/* Nessun bottone rapido perché il listino non propone i complementi: si dice, e dove si accendono. */}
      {tipologie.length === 0 && daCompletare.length > 0 && (
        <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
          <span>{t("Nel listino, ma non ancora proposti nei preventivi:")}</span>
          {daCompletare.map((d) => (
            <a
              key={d.chiave}
              href={d.indirizzo}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-orange-700 hover:underline"
            >
              {d.nome}
              <ExternalLink className="h-3 w-3" />
            </a>
          ))}
        </p>
      )}
      {(tipologie.length > 0 || onAMano) && (
        <BarraComplementi
          tipologie={tipologie}
          onAggiungi={onAggiungi}
          onAMano={onAMano}
          inCorso={inCorso}
          occupata={occupata}
          destinazione={destinazione}
        />
      )}
    </section>
  );
}

/** La barra sopra la composizione: un complemento su tutte le finestre che non ce l'hanno. */
export function ComplementiSuTutteLeFinestre({
  tipologie, onAggiungi, inCorso, occupata,
}: {
  tipologie: readonly TipologiaListino[];
  onAggiungi: (tipologia: TipologiaListino) => void;
  inCorso: string | null;
  occupata: boolean;
}) {
  const t = useT();
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
      <span className="text-xs font-semibold text-slate-700">{t("Complementi su tutte le finestre:")}</span>
      <BarraComplementi
        tipologie={tipologie}
        onAggiungi={onAggiungi}
        inCorso={inCorso}
        occupata={occupata}
        destinazione={t("Su tutte le finestre")}
      />
      <span className="text-[10px] text-muted-foreground max-sm:hidden">{t("solo dove manca, col modello già usato")}</span>
    </div>
  );
}

/** Conferma prima di togliere un complemento: la finestra resta com'è. */
export function EliminaComplementoDialog({
  complemento, onAnnulla, onConferma,
}: {
  complemento: SrAccessorioRow | null;
  onAnnulla: () => void;
  onConferma: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog open={!!complemento} onOpenChange={(aperto) => { if (!aperto) onAnnulla(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("Eliminare {nome}?", { nome: complemento ? complemento.descrizione || nomeBreve(complemento.tipo) : t("il complemento") })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("Esce dal preventivo; la finestra resta com'è.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
          <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={onConferma}>
            {t("Elimina")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
