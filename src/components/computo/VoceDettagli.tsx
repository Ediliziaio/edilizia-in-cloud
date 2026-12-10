import { useDettaglioProgressivo } from '@/hooks/useCompletamentoProgressivo';
import { ProgressioneVoceEditor } from "@/components/preventivi/ProgressioneVoceEditor";
import { progressioneIniziale, identitaVoceProgressiva, voceProgressivaInclusa } from "@/lib/preventivi/progressioneVoce";
/**
 * «Dettagli» di una voce del computo, uguale negli otto preventivatori edili: ambiente, misure (come si ricava la
 * quantità), ore previste, marca e modello, nota interna. Voce opzionale: proposta al cliente ma fuori dal totale.
 *
 * Chiuso mostra una riga di sintesi, così la voce resta pulita; si apre solo per chi ne ha bisogno. La nota interna
 * è dichiarata «solo per te»: non esce mai nel PDF del cliente. Le misure non cambiano la quantità da sole: si
 * applicano con un pulsante, e se la quantità della voce è diversa lo dicono.
 */
import { useEffect, useState, type ComponentProps } from "react";
import { ChevronDown, Plus, Ruler, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  MAX_MISURE_PER_VOCE, quantitaDaMisure, quantitaRigaMisura, type DettagliVoce, type MisuraRiga,
} from "@/lib/computo/vociDettagli";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const AMBIENTI_COMUNI = ["Bagno", "Cucina", "Soggiorno", "Camera", "Corridoio", "Ingresso", "Studio", "Lavanderia", "Terrazzo", "Esterno", "Tutta la casa"];

interface Props {
  voce: DettagliVoce & { id?:string; quantita: number | null; unita_misura: string; prezzo_unitario?:number|null; costo_materiali?:number|null; costo_manodopera?:number|null };
  onChange: (patch: Partial<DettagliVoce> & { quantita?: number; costo_materiali?:number|null; costo_manodopera?:number|null }) => void;
  /** Un id unico per i campi (più voci nella stessa pagina). */
  idBase: string;
  /** Chi lo richiama già mostra/nasconde questo blocco da fuori (es. una riga di tabella con un proprio chevron): niente doppio clic. Di base chiuso (sintesi), come sempre. */
  defaultOpen?: boolean;
  /** Chi lo richiama ha già il proprio interruttore "Dettagli" (es. l'icona della riga): niente intestazione doppia, si mostra solo il contenuto. */
  embedded?: boolean;
}

const num = (raw: string): number | null => {
  const t = raw.trim();
  if (!t) return null;
  const v = Number(t.replace(",", "."));
  return Number.isFinite(v) ? v : null;
};
const it = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 4 });
const DIMENSIONI = [["parti", "Parti uguali"], ["lunghezza", "Lunghezza"], ["larghezza", "Larghezza"], ["altezza", "Altezza"]] as const;
const GRIGLIA_MISURA = "md:grid-cols-[minmax(0,1fr)_4rem_4.5rem_4.5rem_4.5rem_4.5rem_1.75rem]";

/**
 * Input numerico con virgola decimale italiana. Un campo controllato che tenesse solo il
 * valore numerico perderebbe la virgola appena digitata ("12," diventa 12, il campo si
 * rimette a mostrare "12" e il tasto dopo si attacca diventando "125" invece di "12,5").
 * Qui il testo digitato resta quello dell'utente finché il valore esterno non cambia per un
 * motivo diverso dalla digitazione (annulla, «Usa come quantità», ecc.).
 */
function CampoDecimale({ valore, onValore, className, ...props }: { valore: number | null; onValore: (v: number | null) => void } & Omit<ComponentProps<typeof Input>, "value" | "onChange" | "inputMode">) {
  const [testo, setTesto] = useState(() => (valore == null ? "" : String(valore).replace(".", ",")));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- risincronizza il testo quando il valore arriva da fuori (non dal render)
    if (num(testo) !== valore) setTesto(valore == null ? "" : String(valore).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- risincronizza solo quando il valore arriva da fuori
  }, [valore]);
  return <Input {...props} inputMode="decimal" className={className} value={testo} onChange={(e) => { setTesto(e.target.value); onValore(num(e.target.value)); }} />;
}

export function VoceDettagli({ voce, onChange, idBase, defaultOpen = false, embedded = false }: Props) {
  const tr = useT();
  const [aperto, setAperto] = useState(embedded || defaultOpen);
  const dettaglioRef = useDettaglioProgressivo(identitaVoceProgressiva(voce), setAperto);
  const misure = voce.misure ?? [];
  const daMisure = quantitaDaMisure(misure);
  const diversa = daMisure !== null && Math.abs(daMisure - (Number(voce.quantita) || 0)) > 0.0001;

  const sintesi = [
    voce.ambiente?.trim() ? voce.ambiente.trim() : null,
    misure.length ? tr(misure.length === 1 ? "{n} misura" : "{n} misure", { n: misure.length }) : null,
    voce.ore_previste ? `${it(voce.ore_previste)} h` : null,
    [voce.marca, voce.modello].filter((x) => x?.trim()).join(" ") || null,
    voce.note_interne?.trim() ? tr("nota interna") : null,
  ].filter(Boolean).join(" · ");

  const setMisura = (i: number, patch: Partial<MisuraRiga>) =>
    onChange({ misure: misure.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const aggiungiMisura = () =>
    misure.length < MAX_MISURE_PER_VOCE && onChange({ misure: [...misure, { descrizione: "", parti: 1, lunghezza: null, larghezza: null, altezza: null }] });

  const contenuto = (
        <div className={cn("space-y-3 rounded-md border bg-muted/20 p-3", !embedded && "mt-2")}>
          <ProgressioneVoceEditor voceId={identitaVoceProgressiva(voce)} onMisura={()=>{setAperto(true);aggiungiMisura();}} unita={voce.unita_misura} onCostoDaOfferta={(costo,stato)=>onChange({costo_materiali:costo,progressione_dati:{...(voce.progressione_dati??progressioneIniziale({quantita:voce.quantita,vendita:voce.prezzo_unitario})),costo:stato}})} value={voce.progressione_dati} quantita={voce.quantita} vendita={voce.prezzo_unitario} costo={voce.costo_materiali==null||voce.costo_manodopera==null?null:voce.costo_materiali+voce.costo_manodopera} onChange={progressione_dati=>onChange({progressione_dati,opzionale:!voceProgressivaInclusa(progressione_dati)})}/>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] gap-3">
            <div className="space-y-1">
              <Label htmlFor={`${idBase}-amb`} className="text-xs">{tr("Ambiente")}</Label>
              <Input id={`${idBase}-amb`} list={`${idBase}-amb-l`} value={voce.ambiente ?? ""} maxLength={80} placeholder={tr("es. Bagno")} className="h-8"
                onChange={(e) => onChange({ ambiente: e.target.value })} />
              <datalist id={`${idBase}-amb-l`}>{AMBIENTI_COMUNI.map((a) => <option key={a} value={a} />)}</datalist>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idBase}-ore`} className="text-xs">{tr("Ore previste (ore-persona)")}</Label>
              <CampoDecimale id={`${idBase}-ore`} valore={voce.ore_previste ?? null} placeholder={tr("stima dal costo")} className="h-8"
                onValore={(v) => onChange({ ore_previste: v })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idBase}-marca`} className="text-xs">{tr("Marca")}</Label>
              <Input id={`${idBase}-marca`} value={voce.marca ?? ""} maxLength={80} className="h-8" onChange={(e) => onChange({ marca: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idBase}-modello`} className="text-xs">{tr("Modello")}</Label>
              <Input id={`${idBase}-modello`} value={voce.modello ?? ""} maxLength={80} className="h-8" onChange={(e) => onChange({ modello: e.target.value })} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-medium"><Ruler className="h-3.5 w-3.5" aria-hidden /> {tr("Misure (come si ricava la quantità)")}</p>
              <Button type="button" variant="outline" size="sm" className="h-9 px-2 text-xs md:h-7 md:text-[11px]" onClick={aggiungiMisura} disabled={misure.length >= MAX_MISURE_PER_VOCE}>
                <Plus className="mr-1 h-3 w-3" aria-hidden /> {tr("Aggiungi misura")}
              </Button>
            </div>
            {misure.length > 0 && (
              <div className="space-y-1.5">
                <div className="md:overflow-x-auto">
                  <div className="space-y-2 md:min-w-[34rem] md:space-y-1.5">
                    <div aria-hidden="true" className={cn("hidden gap-1.5 px-0.5 text-[10px] text-muted-foreground md:grid", GRIGLIA_MISURA)}>
                      <span>{tr("Descrizione")}</span><span>{tr("Parti")}</span><span>{tr("Lunghezza")}</span><span>{tr("Larghezza")}</span><span>{tr("Altezza")}</span><span className="text-right">{tr("Totale")}</span><span />
                    </div>
                    {misure.map((m, i) => (
                      <div key={i} role="group" aria-label={tr("Misura {i}", { i: i + 1 })} className={cn("grid grid-cols-2 items-center gap-1.5 max-md:gap-y-2 max-md:rounded-lg max-md:border max-md:bg-background max-md:p-2.5", GRIGLIA_MISURA)}>
                        <label className="min-w-0 max-md:col-span-full">
                          <span className="mb-1 block text-xs font-medium md:hidden">{tr("Descrizione")}</span>
                          <Input aria-label={tr("Descrizione misura {i}", { i: i + 1 })} value={m.descrizione} maxLength={120} placeholder={tr("es. parete lunga")} className="h-10 text-base md:h-8 md:text-xs"
                            onChange={(e) => setMisura(i, { descrizione: e.target.value })} />
                        </label>
                        {DIMENSIONI.map(([campo, label]) => (
                          <label key={campo} className="min-w-0">
                            <span className="mb-1 block text-xs font-medium md:hidden">{tr(label)}</span>
                            <CampoDecimale aria-label={tr("{label}, misura {i}", { label: tr(label), i: i + 1 })} valore={m[campo] ?? null}
                              className="h-10 text-base tabular-nums md:h-8 md:text-xs"
                              onValore={(v) => setMisura(i, { [campo]: v ?? (campo === "parti" ? 0 : null) })} />
                          </label>
                        ))}
                        <span className="text-xs tabular-nums md:text-right"><span className="mr-1 text-muted-foreground md:hidden">{tr("Totale")}</span><strong>{it(quantitaRigaMisura(m))}</strong></span>
                        <Button type="button" variant="ghost" size="icon" className="h-9 w-9 max-md:justify-self-end md:h-7 md:w-7" aria-label={tr("Togli la misura {i}", { i: i + 1 })}
                          onClick={() => onChange({ misure: misure.filter((_, k) => k !== i) })}><Trash2 className="h-3.5 w-3.5" aria-hidden /></Button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span>{tr("Dalle misure:")} <strong className="tabular-nums">{daMisure === null ? "—" : `${it(daMisure)} ${voce.unita_misura}`}</strong>
                    {diversa && <span className="ml-2 text-amber-700">{tr("La quantità della voce è {quantita}: diversa.", { quantita: it(Number(voce.quantita) || 0) })}</span>}
                    {daMisure !== null && !diversa && <span className="ml-2 text-emerald-700">{tr("Coincide con la quantità.")}</span>}
                  </span>
                  {diversa && daMisure !== null && (
                    <Button type="button" size="sm" variant="secondary" className="h-7 px-2 text-[11px]" onClick={() => onChange({ quantita: daMisure })}>{tr("Usa come quantità")}</Button>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground">{tr("Le dimensioni lasciate vuote non contano: una parete in mq non ha spessore.")}</p>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${idBase}-nota`} className="text-xs">{tr("Nota interna")} <span className="font-normal text-muted-foreground">· {tr("solo per te, non compare nel PDF del cliente")}</span></Label>
            <textarea id={`${idBase}-nota`} value={voce.note_interne ?? ""} maxLength={2000} rows={2}
              className="w-full rounded-md border bg-background px-3 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              onChange={(e) => onChange({ note_interne: e.target.value })} />
          </div>

          <div className="space-y-1.5">
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={voce.opzionale === true} onChange={(e) => onChange({ opzionale: e.target.checked })} className="mt-0.5" />
              <span><strong>{tr("Voce opzionale")}</strong> · {tr("la proponi al cliente ma non è inclusa nel totale (alternativa o extra a sua scelta).")}</span>
            </label>
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={voce.oneri_sicurezza === true} onChange={(e) => onChange({ oneri_sicurezza: e.target.checked })} className="mt-0.5" />
              <span><strong>{tr("Oneri sicurezza")}</strong> · {tr("costo del cantiere sicuro, da riconoscere a colpo d'occhio.")}</span>
            </label>
          </div>
        </div>
  );

  if (embedded) return <div ref={dettaglioRef} className="w-full">{contenuto}</div>;

  return (
    <Collapsible ref={dettaglioRef} open={aperto} onOpenChange={setAperto} className="w-full">
      <CollapsibleTrigger asChild>
        <button type="button" className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring max-sm:min-h-9 max-sm:text-xs">
          <ChevronDown className={cn("h-3 w-3 shrink-0 transition-transform", aperto && "rotate-180")} aria-hidden />
          <span className="font-medium">{tr("Dettagli")}</span>
          {voce.opzionale === true && <span className="rounded bg-amber-100 px-1.5 py-px text-[10px] font-medium text-amber-900">{tr("Opzionale · non nel totale")}</span>}
          {voce.oneri_sicurezza === true && <span className="rounded bg-slate-200 px-1.5 py-px text-[10px] font-medium text-slate-700">{tr("Oneri sicurezza")}</span>}
          {!aperto && sintesi && <span className="truncate">· {sintesi}</span>}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>{contenuto}</CollapsibleContent>
    </Collapsible>
  );
}

export default VoceDettagli;
