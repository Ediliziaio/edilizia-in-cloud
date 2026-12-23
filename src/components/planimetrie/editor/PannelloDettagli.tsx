/**
 * Il pannello a destra (sul telefono: in basso) con i dettagli di ciò che è
 * selezionato. Le misure si scrivono qui come sulla pianta.
 */
import { useState } from "react";
import { ZoomIn, AlertTriangle, Armchair, Check, ChevronDown, Copy, Layers, Paintbrush, RotateCcw, RotateCw, Trash2, Undo2 } from "lucide-react";
import { FinitureStanza } from "./FinitureStanza";
import type { ConfigPavimentoStanza } from "../../../../shared/render-room/floorSelection.ts";
import type { Finiture } from "../../../../shared/planimetrie/modello.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { aperturaNellaVista, DESTINAZIONI, quoteNellaVista, type Apertura, type AreaLavoro, type DatiVista, type Destinazione, type ElementoLavoro, type LocaleVista, type Muro, type Pianta, type QuotaLavoro, type TestoLavoro, type TipoApertura } from "./adattatore";
import { CATALOGO, nomeDelTipo, TIPI_ARREDO_3D } from "./catalogo";
import { consentiImpiantoIdrico, destinazioneArredabile, dotazioneCei, STILI_ARREDO, type StileArredo } from "./arreda";
import { btuConsigliati, DESTINAZIONI_CLIMA } from "../../../../shared/planimetrie/impianti.ts";
import { dist } from "./geometria";
import { altezzaCassonettoConsigliata, anteDi, cassonettoDi, eAvvolgibile, manovraDi, misureOscurante, misureSerramento, misureZanzariera, NOMI_CASSONETTO, NOMI_OSCURANTE, NOMI_SISTEMA, NOMI_ZANZARIERA, oscuranteAmmessi, oscuranteDi, sistemaDi, sistemiAmmessi, zanzarieraDi } from "../../../../shared/planimetrie/serramenti.ts";
import { TIPI_SU_TUTTI_I_PIANI } from "@/lib/planimetrie/copiaSuiPiani";
import { contaStimate, modificabile, prossimaStimata, bersaglioArredo, orientamentoParete, puntiSagomaParete, type FormaParete, type LatiModificabili, type Vista } from "./comandi";
import { lunghezzaMuro } from "./geometria";
import { correzioniDallaTavola, leggiMisura, scriviCentimetri, scriviMetri, scriviMq, tornaConLaTavola } from "./misure";
import type { Selezione } from "./TelaPlanimetria";
import { eAmbienteInterno, origineMisura, funzionePareteDaVerificare, NOMI_AREA, TIPI_AREA, TIPI_CASSONETTO, TIPI_MURO, TIPI_ZANZARIERA, type SistemaApertura, type TipoArea, type TipoCassonetto, type TipoMuro, type TipoOscurante, type TipoZanzariera } from "../../../../shared/planimetrie/modello.ts";
import { SceltaModelloArredo } from "../SceltaModelloArredo";
import { areaPoligono } from "../../../../shared/planimetrie/geometria.ts";
import type { AltezzeSottotetto } from "../../../../shared/planimetrie/sottotetto.ts";
import { leggiQuota, scriviQuota, TIPO_PUNTO_QUOTA } from "../../../../shared/planimetrie/terreno.ts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { CorreggiContornoPavimento } from "./CorreggiContornoPavimento";

export interface AzioniPannello {
  correggiContornoPavimento?: (id: string, contorno: { x: number; y: number }[]) => string | undefined;
  nomeStanza: (id: string, nome: string) => void;
  finitureStanza: (id: string, finiture: Finiture) => void;
  destinazioneStanza: (id: string, d: Destinazione) => void;
  latoStanza: (id: string, lato: number, cm: number) => void;
  lunghezzaParete: (id: string, cm: number) => void;
  altezzaParete: (id: string, cm: number) => void;
  spessoreParete: (id: string, cm: number) => void;
  funzioneParete: (id: string, funzione: TipoMuro | "da_verificare") => void;
  bloccaParete: (id: string, bloccato: boolean) => void;
  modificaApertura: (id: string, campi: Partial<Pick<Apertura, "tipo" | "larghezza" | "altezza" | "davanzale" | "ante" | "sistema" | "manovra" | "oscurante" | "cassonetto" | "altezzaCassonetto" | "motore" | "zanzariera">>) => void;
  giraApertura: (id: string) => void;
  elimina: (sel: Selezione) => void;
  conferma: (sel: Selezione) => void;
  confermaTutte: () => void;
  inquadraStanza?: (id:string)=>void;
  seleziona: (sel: Selezione | null) => void;
  modificaElemento: (id: string, campi: Partial<Pick<ElementoLavoro, "centro" | "rotazione" | "larghezza" | "profondita" | "altezza" | "quotaDaPavimento" | "etichetta" | "tipo" | "modello" | "potenzaKw">>) => void;
  ruotaElemento: (id: string, gradi: number) => void;
  duplicaElemento: (id: string) => void;
  /** Ripete l'elemento (vano ascensore, scala, pilastro) sugli altri piani, nello stesso punto. */
  copiaSuiPiani: (id: string) => void;
  modificaQuota: (id: string, campi: Partial<Pick<QuotaLavoro, "scostamento">>) => void;
  modificaTesto: (id: string, campi: Partial<Pick<TestoLavoro, "testo" | "rotazione">>) => void;
  /** Arredi tipici della destinazione, appoggiati alle pareti. */
  arreda: (localeId: string, destinazione: Destinazione, stile?: StileArredo) => void;
  /** Appartamento della stanza (condomini, bifamiliari); vuoto per toglierlo. */
  unitaStanza: (localeId: string, unita: string) => void;
  /** Pilastri a maglia regolare dentro la stanza (capannoni). */
  magliaPilastri: (localeId: string, passoCm: number) => void;
  /** Prese, punti luce e interruttori minimi (CEI 64-8 livello 1). */
  impiantoElettrico: (localeId: string, destinazione: Destinazione) => void;
  impiantoIdrico: (localeId: string) => void;
  unisciStanze?: (localeId: string) => void;
  /** Split con la taglia consigliata. */
  clima: (localeId: string, destinazione: Destinazione) => void;
  /** Termosifoni sotto le finestre. */
  riscaldamento: (localeId: string) => void;
  /** Curva la parete con la freccia data (cm). */
  curvaParete: (id: string, profondita: number, forma: FormaParete, fronte: number) => void;
  modificaArea: (id: string, campi: Partial<Pick<AreaLavoro, "tipo" | "nome" | "recinzione" | "quota">>) => void;
}

interface Props {
  pavimentoComune?: ConfigPavimentoStanza;
  pianta: Pianta;
  /** Stanze, mq e problemi della vista, letti dal documento. */
  dati: DatiVista;
  latiModificabili: LatiModificabili;
  vista: Vista;
  selezione: Selezione | null;
  azioni: AzioniPannello;
  /** Sul telefono: niente elenco e niente spessori, solo nome e misure. */
  essenziale?: boolean;
  /** Si può togliere ciò che è scelto: sul telefono con «Modifica», dove il tasto Canc non c'è. */
  puoEliminare?: boolean;
  /** Chi non può modificare vede i dettagli, senza poterli cambiare. */
  solaLettura?: boolean;
  /** Mette il cursore nel nome appena nasce una stanza. */
  focusNome?: boolean;
  /** Mansarda: altezze sotto le falde, per stanza. */
  sottotetto?: ReadonlyMap<string, AltezzeSottotetto>;
}

export function PannelloDettagli({ solaLettura, ...props }: Props) {
  const dettagli = <Dettagli {...props} solaLettura={solaLettura} />;
  return solaLettura ? <fieldset disabled className="m-0 min-w-0 border-0 p-0">{dettagli}</fieldset> : dettagli;
}

function Dettagli({ pianta, dati, sottotetto, latiModificabili, vista, selezione, azioni, essenziale, puoEliminare = !essenziale, solaLettura, focusNome, pavimentoComune }: Props) {
  if (selezione?.tipo === "locale") {
    const l = dati.locali.find((x) => x.id === selezione.id);
    if (l) {
      return (
        <DettaglioStanza
          key={l.id}
          pianta={pianta}
          vista={vista}
          locale={l}
          propostaAttiva={dati.ambito.startsWith("progetto:")}
          latiScrivibili={latiModificabili.get(l.id)}
          azioni={azioni}
          essenziale={essenziale}
          puoEliminare={puoEliminare}
          focusNome={focusNome}
          pavimentoComune={pavimentoComune}
          sottotetto={sottotetto?.get(l.id)}
        />
      );
    }
  }
  if (selezione?.tipo === "muro") {
    const m = pianta.muri.find((x) => x.id === selezione.id);
    if (m) return <DettaglioParete vista={vista} muro={m} azioni={azioni} essenziale={essenziale} puoEliminare={puoEliminare} solaLettura={solaLettura} />;
  }
  if (selezione?.tipo === "apertura") {
    const a = pianta.aperture.find((x) => x.id === selezione.id);
    if (a) return <DettaglioApertura vista={vista} apertura={aperturaNellaVista(pianta, a, vista)} azioni={azioni} essenziale={essenziale} puoEliminare={puoEliminare} />;
  }
  if (selezione?.tipo === "elemento") {
    const e = (pianta.elementi ?? []).find((x) => x.id === selezione.id);
    if (e) return <DettaglioElemento key={e.id} vista={vista} elemento={e} bersaglio={bersaglioArredo(pianta, e, vista)} parallelo={orientamentoParete(pianta, e, vista)} azioni={azioni} essenziale={essenziale} puoEliminare={puoEliminare} />;
  }
  if (selezione?.tipo === "quota") {
    const q = quoteNellaVista(pianta, vista).find(({ quota }) => quota.id === selezione.id);
    if (q) return <DettaglioQuota {...q} azioni={azioni} />;
  }
  if (selezione?.tipo === "testo") {
    const t = (pianta.testi ?? []).find((x) => x.id === selezione.id);
    if (t) return <DettaglioTesto key={t.id} testo={t} azioni={azioni} />;
  }
  if (selezione?.tipo === "area") {
    const a = (pianta.aree ?? []).find((x) => x.id === selezione.id);
    if (a) return <DettaglioArea key={a.id} vista={vista} area={a} azioni={azioni} />;
  }
  return <ElencoStanze pianta={pianta} dati={dati} vista={vista} azioni={azioni} />;
}

function DettaglioArea({ vista, area: a, azioni }: { vista: Vista; area: AreaLavoro; azioni: AzioniPannello }) {
  const tr = useT();
  const mq = areaPoligono(a.contorno) / 10_000;
  const perimetro = a.contorno.reduce((t, p, i) => t + dist(p, a.contorno[(i + 1) % a.contorno.length]), 0) / 100;
  const libera = modificabile(a.stato, vista);
  const [nome, setNome] = useState(a.nome ?? "");
  return (
    <div className="space-y-3 p-3">
      <p className="text-sm font-semibold">{a.nome || NOMI_AREA[a.tipo]}</p>
      <div className="space-y-1">
        <Label className="text-xs">{tr("Tipo")}</Label>
        <Select value={a.tipo} onValueChange={(v) => azioni.modificaArea(a.id, { tipo: v as TipoArea })} disabled={!libera}>
          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>{TIPI_AREA.map((t) => <SelectItem key={t} value={t}>{NOMI_AREA[t]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="nome-area">{tr("Nome")}</Label>
        <Input id="nome-area" value={nome} placeholder={NOMI_AREA[a.tipo]} onChange={(e) => setNome(e.target.value)} onBlur={() => nome !== (a.nome ?? "") && azioni.modificaArea(a.id, { nome: nome.trim() || undefined })} />
      </div>
      {a.tipo !== "lotto" && (
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="quota-area">{tr("Quota rispetto al piano terra (m)")}</Label>
          <Input id="quota-area" key={`q-${a.quota ?? 0}`} defaultValue={String((a.quota ?? 0) / 100).replace(".", ",")} inputMode="decimal"
            onBlur={(e) => { const v = Number(e.target.value.replace(",", ".")); if (Number.isFinite(v) && Math.round(v * 100) !== (a.quota ?? 0)) azioni.modificaArea(a.id, { quota: Math.round(v * 100) || undefined }); }} />
          <p className="text-[11px] text-muted-foreground">{tr("Per terrazzamenti, rialzi e bordi piscina (−0,50 = mezzo metro sotto).")}</p>
        </div>
      )}
      <p className="text-sm">{scriviMq(mq)}{a.tipo === "lotto" ? ` · ${tr("perimetro {perimetro} m", { perimetro: perimetro.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}` : ""}</p>
      {a.tipo === "lotto" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={a.recinzione !== false} onChange={(e) => azioni.modificaArea(a.id, { recinzione: e.target.checked })} />
          {tr("Recintato (conta i metri di recinzione, si vede nel 3D)")}
        </label>
      )}
      <Button size="sm" variant="outline" className="w-full justify-start text-destructive" onClick={() => azioni.elimina({ tipo: "area", id: a.id })}>
        <Trash2 /> {vista === "progetto" && a.stato !== "nuovo" ? (a.stato === "da_demolire" ? tr("Rimetti") : tr("Togli nel progetto")) : tr("Elimina")}
      </Button>
    </div>
  );
}

function DettaglioElemento({ vista, elemento: e, azioni, essenziale, puoEliminare, parallelo, bersaglio }: { vista: Vista; elemento: ElementoLavoro; bersaglio?: ReturnType<typeof bersaglioArredo>; parallelo?: number; azioni: AzioniPannello; essenziale?: boolean; puoEliminare?: boolean }) {
  const tr = useT();
  const ok = modificabile(e.stato, vista);
  const larghezzaStimata = origineMisura(e, "larghezza") === "stimata";
  const profonditaStimata = origineMisura(e, "profondita") === "stimata";
  const ingombroStimato = larghezzaStimata || profonditaStimata;
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs text-muted-foreground">{e.trattiSimbolo?.length ? tr("Auto rilevata nella planimetria") : e.alzateCad ? tr("Dalla tavola DWG") : tr("Arredo")}</p>
        <p className="font-semibold">{e.etichetta || nomeDelTipo(e.tipo)}</p>
        {vista === "progetto" && e.stato === "nuovo" && <p className="text-xs text-red-700">{tr("Nuovo, nel progetto")}</p>}
        {vista === "progetto" && e.stato === "da_demolire" && <p className="text-xs text-amber-700">{tr("Da togliere")}</p>}
        {!ok && e.stato === "esistente" && <p className="text-xs text-muted-foreground">{tr("Nel progetto gli arredi di oggi non si spostano: toglilo e mettine uno nuovo.")}</p>}
      </div>
      <div className="space-y-1">
        <Label>{tr("Cos'è")}</Label>
        <Select value={CATALOGO.some((v) => v.tipo === e.tipo) ? e.tipo : "altro"} disabled={!ok} onValueChange={(t) => {
          const v = CATALOGO.find((x) => x.tipo === t);
          if (v) azioni.modificaElemento(e.id, { tipo: v.tipo, larghezza: v.larghezza, profondita: v.profondita, altezza: v.altezza });
        }}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {CATALOGO.map((v) => <SelectItem key={v.tipo} value={v.tipo}>{v.nome}</SelectItem>)}
            {!CATALOGO.some((v) => v.tipo === e.tipo) && <SelectItem value="altro">{nomeDelTipo(e.tipo)}</SelectItem>}
          </SelectContent>
        </Select>
      </div>
      <SceltaModelloArredo tipo={e.tipo} valore={e.modello} conSagomaImportata={!!e.trattiSimbolo?.length} label={tr("Modello")} disabled={!ok}
        onChange={modello => azioni.modificaElemento(e.id, { modello })} />
      {vista === "progetto" && e.stato === "nuovo" && <PosizionePrecisaElemento key={`${e.id}:${e.centro.x}:${e.centro.y}`}
        centro={e.centro} onApplica={centro => azioni.modificaElemento(e.id, { centro })} />}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">{tr("Quota della base da pavimento (cm)")}<Input type="number" min="0" max="100000" step="any" disabled={!ok}
          key={`${e.id}-quota-${e.quotaDaPavimento}`} defaultValue={e.quotaDaPavimento ?? ""} placeholder={tr("Da rilevare")}
          onBlur={ev => { const v = ev.currentTarget.valueAsNumber;
            if (!ev.currentTarget.value || Number.isFinite(v) && v >= 0 && v <= 100000)
              azioni.modificaElemento(e.id, { quotaDaPavimento: ev.currentTarget.value ? v : undefined });
          }} /></label>
        {["caldaia","pompa_calore","unita_esterna","unita_canalizzata","wallbox","inverter","camino_legna","camino_pellet","camino_elettrico","camino_gas"].includes(e.tipo) &&
          <label className="text-xs">{tr("Potenza nominale dichiarata (kW)")}<Input type="number" min="0" step="any" disabled={!ok}
            key={e.id+"-"+e.potenzaKw} defaultValue={e.potenzaKw ?? ""} onBlur={ev=>{
              const v=ev.currentTarget.valueAsNumber;
              if (!ev.currentTarget.value || Number.isFinite(v) && v>0) azioni.modificaElemento(e.id,{potenzaKw:ev.currentTarget.value ? v : undefined});
            }}/></label>}
        {["terminale_fumi","unita_canalizzata","bocchetta_mandata","bocchetta_ripresa","campo_fotovoltaico"].includes(e.tipo) &&
          <CampoMisura etichetta={tr("Quota da pavimento (cm)")} valore={e.altezza ?? 240} centimetri disabled={!ok}
            onConferma={cm=>{if(cm>0) azioni.modificaElemento(e.id,{altezza:cm});}}/>}
        <CampoMisura etichetta={tr("Larghezza (cm)")} valore={e.larghezza} centimetri stimata={larghezzaStimata} disabled={!ok} onConferma={(cm) => azioni.modificaElemento(e.id, { larghezza: cm })} />
        <CampoMisura etichetta={e.tipo === "piscina" || e.tipo === "auto" ? tr("Lunghezza (cm)") : tr("Profondità (cm)")} valore={e.profondita} centimetri stimata={profonditaStimata} disabled={!ok} onConferma={(cm) => azioni.modificaElemento(e.id, { profondita: cm })} />
        {TIPI_ARREDO_3D.has(e.tipo) && e.tipo !== "piscina" && !e.tipo.startsWith("scala") &&
          <CampoMisura etichetta={tr("Altezza (cm)")} valore={e.altezza} centimetri stimata={origineMisura(e, "altezza") === "stimata"} disabled={!ok}
            onConferma={cm => azioni.modificaElemento(e.id, { altezza: cm })} />}
        {e.tipo === "piscina" && <CampoMisura etichetta={tr("Profondità vasca (cm)")} valore={e.altezza || 140} centimetri disabled={!ok}
          onConferma={cm => { if (cm > 0) azioni.modificaElemento(e.id, { altezza: cm }); }} />}
        {/* Quanto sale la scala: fino al piano sopra, o pochi gradini (un ingresso, una rampa di due). */}
        {e.tipo.startsWith("scala") && <CampoMisura etichetta={tr("Dislivello (cm)")} valore={e.altezza || 0} centimetri disabled={!ok}
          onConferma={cm => { if (cm > 0) azioni.modificaElemento(e.id, { altezza: cm }); }} />}
      </div>
      {ingombroStimato && <div className="space-y-1">
        <p className="text-xs text-muted-foreground">{e.fonteIngombro === "catalogo" ? tr("Ingombro di catalogo, da verificare sul posto.") : e.tipo === "auto" && e.trattiSimbolo?.length ? tr("Ingombro stimato dalla scala della tavola, specchietti compresi.") : tr("Ingombro stimato, da verificare.")}</p>
        {ok && <Button size="sm" variant="outline" onClick={() => azioni.conferma({ tipo: "elemento", id: e.id })}><Check /> {e.tipo === "auto" ? tr("Conferma le misure dell’auto") : tr("Conferma larghezza e profondità")}</Button>}
      </div>}
      <div className="space-y-1">
        <Label htmlFor="pl-angolo-arredo">{tr("Rotazione (°)")}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input key={e.rotazione} id="pl-angolo-arredo" className="h-8 w-24" inputMode="decimal" disabled={!ok} defaultValue={e.rotazione}
            onBlur={ev => {
              const input = ev.currentTarget;
              const testo = input.value.trim().replace(",", ".");
              const angolo = Number(testo);
              if (testo && Number.isFinite(angolo) && angolo !== e.rotazione) azioni.modificaElemento(e.id, {rotazione: angolo});
              else input.value = String(e.rotazione);
            }}
            onKeyDown={ev => { if (ev.key === "Enter") ev.currentTarget.blur(); }} />
          {parallelo !== undefined && <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.modificaElemento(e.id, {rotazione: parallelo})}>{tr("Parallelo al muro più vicino")}</Button>}
          {bersaglio && <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.modificaElemento(e.id, {rotazione: bersaglio.rotazione})}>
            {bersaglio.tipo === "mobile_tv" ? tr("Orienta verso la TV") : bersaglio.tipo === "divano" ? tr("Orienta verso il divano") : tr("Orienta verso il tavolo")}
          </Button>}
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.ruotaElemento(e.id, -90)} aria-label={tr("Ruota a sinistra di 90°")}><RotateCcw /> 90°</Button>
          <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.ruotaElemento(e.id, 90)} aria-label={tr("Ruota a destra di 90°")}><RotateCw /> 90°</Button>
          <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.ruotaElemento(e.id, -15)} aria-label={tr("Ruota a sinistra di 15°")}>−15°</Button>
          <Button size="sm" variant="outline" disabled={!ok} onClick={() => azioni.ruotaElemento(e.id, 15)} aria-label={tr("Ruota a destra di 15°")}>+15°</Button>
        </div>
      </div>
      {e.tipo === TIPO_PUNTO_QUOTA && (
        <div className="space-y-1">
          <Label htmlFor={`quota-${e.id}`}>{tr("Quota del terreno (m)")}</Label>
          <Input id={`quota-${e.id}`} key={`${e.id}-${e.etichetta ?? ""}`} defaultValue={leggiQuota(e.etichetta) !== null ? String(leggiQuota(e.etichetta)! / 100).replace(".", ",") : ""} placeholder={tr("es. 1,20 oppure -0,50")} inputMode="decimal" disabled={!ok}
            onBlur={(ev) => { const q = leggiQuota(ev.target.value); const nuova = q === null ? undefined : scriviQuota(q); if (nuova !== e.etichetta) azioni.modificaElemento(e.id, { etichetta: nuova }); }}
            onKeyDown={(ev) => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); }} />
          <p className="text-[11px] text-muted-foreground">{tr("Rispetto al pavimento del piano terra (0). Con almeno due punti il terreno nel 3D è in pendenza e la pianta ha le curve di livello ogni 50 cm.")}</p>
        </div>
      )}
      {!essenziale && e.tipo !== TIPO_PUNTO_QUOTA && (
        <div className="space-y-1">
          <Label htmlFor={`etichetta-${e.id}`}>{tr("Nome sulla pianta (facoltativo)")}</Label>
          <Input id={`etichetta-${e.id}`} defaultValue={e.etichetta ?? ""} placeholder={nomeDelTipo(e.tipo)} disabled={!ok}
            onBlur={(ev) => { const v = ev.target.value.trim(); if (v !== (e.etichetta ?? "")) azioni.modificaElemento(e.id, { etichetta: v || undefined }); }}
            onKeyDown={(ev) => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); }} />
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="outline" onClick={() => azioni.duplicaElemento(e.id)}><Copy /> {tr("Duplica")}</Button>
        {TIPI_SU_TUTTI_I_PIANI.includes(e.tipo) && ok && (
          <Button size="sm" variant="outline" onClick={() => azioni.copiaSuiPiani(e.id)}><Layers /> {tr("Su tutti i piani")}</Button>
        )}
        {puoEliminare && (
          vista === "progetto" && e.stato === "da_demolire"
            ? <Button size="sm" variant="outline" onClick={() => azioni.elimina({ tipo: "elemento", id: e.id })}><Undo2 /> {tr("Rimetti")}</Button>
            : <Button size="sm" variant="ghost" className="text-destructive" onClick={() => azioni.elimina({ tipo: "elemento", id: e.id })}>
                <Trash2 /> {vista === "progetto" && e.stato === "esistente" ? tr("Togli nel progetto") : tr("Elimina")}
              </Button>
        )}
      </div>
      {!essenziale && <p className="text-[11px] text-muted-foreground">{tr("Trascinalo per spostarlo · R ruota di 90° · Ctrl+D duplica · Canc elimina")}</p>}
    </div>
  );
}

function DettaglioQuota({ quota: q, daRivedere, azioni }: { quota: QuotaLavoro; daRivedere: boolean; azioni: AzioniPannello }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs text-muted-foreground">{t("Quota")}</p>
        <p className="text-lg font-semibold tabular-nums">{scriviMetri(dist(q.p1, q.p2))} m</p>
        <p className="text-xs text-muted-foreground">{q.testoOriginale ? t("Tavola originale · {testoOriginale}", { testoOriginale: String(q.testoOriginale ?? "") }) : q.riferimenti ? t("Misura collegata al disegno") : t("Distanza fra i due punti")}</p>
        {daRivedere && <p className="text-xs text-amber-800">{t("Misura da ricontrollare. Una delle posizioni misurate è cambiata o è stata rimossa.")}</p>}
      </div>
      <CampoMisura etichetta={t("Distanza dalla linea (cm)")} valore={Math.abs(q.scostamento)} centimetri
        onConferma={(cm) => azioni.modificaQuota(q.id, { scostamento: q.scostamento < 0 ? -cm : cm })} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => azioni.modificaQuota(q.id, { scostamento: -q.scostamento })}>{t("Dall'altra parte")}</Button>
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => azioni.elimina({ tipo: "quota", id: q.id })}><Trash2 /> {t("Elimina")}</Button>
      </div>
      <p className="text-[11px] text-muted-foreground">{t("Trascina la quota per allontanarla o avvicinarla.")}</p>
    </div>
  );
}

function DettaglioTesto({ testo: t, azioni }: { testo: TestoLavoro; azioni: AzioniPannello }) {
  const tr = useT();
  const [valore, setValore] = useState(t.testo);
  const salva = () => { const v = valore.trim(); if (v && v !== t.testo) azioni.modificaTesto(t.id, { testo: v }); };
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={`testo-${t.id}`}>{tr("Testo")}</Label>
        <Input id={`testo-${t.id}`} autoFocus value={valore} onChange={(e) => setValore(e.target.value)} onBlur={salva}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </div>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" onClick={() => azioni.modificaTesto(t.id, { rotazione: ((t.rotazione - 90) % 360 + 360) % 360 })}><RotateCcw /> 90°</Button>
        <Button size="sm" variant="outline" onClick={() => azioni.modificaTesto(t.id, { rotazione: (t.rotazione + 90) % 360 })}><RotateCw /> 90°</Button>
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => azioni.elimina({ tipo: "testo", id: t.id })}><Trash2 /> {tr("Elimina")}</Button>
      </div>
      <p className="text-[11px] text-muted-foreground">{tr("Trascina il testo per spostarlo.")}</p>
    </div>
  );
}

function ElencoStanze({ pianta, dati, vista, azioni }: { pianta: Pianta; dati: DatiVista; vista: Vista; azioni: AzioniPannello }) {
  const t = useT();
  const locali = dati.locali;
  const [ricerca,cerca]=useState("");
  const filtro=ricerca.trim().toLocaleLowerCase("it");
  const quantita = locali.filter(l=>locali.length<5 || (l.nome+" "+l.destinazione).toLocaleLowerCase("it").includes(filtro)).map((l) => ({ l, q: l }));
  const totali = locali.reduce((somma, locale) => {
    somma[eAmbienteInterno(locale) ? "interni" : "esterni"] += locale.mq;
    return somma;
  }, { interni: 0, esterni: 0 });
  const stimate = contaStimate(pianta, vista);
  const { porta: porte, finestra: finestre, portafinestra: portefinestre, varco: passaggi } = dati.aperturePerTipo;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">{t("Stanze")}</h3>
        {locali.length>=5&&<Input type="search" className="mt-2 h-9" placeholder={t("Cerca stanza")} aria-label={t("Cerca stanza")} value={ricerca} onChange={e=>cerca(e.target.value)}/>}
        {locali.length>0&&!quantita.length&&<p role="status" className="mt-2 text-sm">{t("Nessuna stanza trovata")}</p>}
        {locali.length === 0 && <p className="mt-1 text-sm text-muted-foreground">{t("Ancora nessuna stanza.")}</p>}
        <ul className="mt-2 divide-y rounded-md border">
          {quantita.map(({ l, q }) => (
            <li key={l.id} className="flex items-center">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => azioni.seleziona({ tipo: "locale", id: l.id })}
              >
                <span className="truncate">
                  {l.nome}
                  <span className="ml-1 text-xs text-muted-foreground">{l.aperto ? t("Zona aperta") : etichettaDestinazione(l.destinazione, l.nome)}</span>
                </span>
                <span className={cn("shrink-0 whitespace-nowrap pl-2 tabular-nums", q.stimata && "italic text-primary")}>
                  {q.stimata ? "≈ " : ""}
                  {scriviMq(q.mq)}
                </span>
              </button>
              {azioni.inquadraStanza && <Button type="button" size="icon" variant="ghost" className="shrink-0" title={t("Inquadra stanza")} aria-label={t("Inquadra stanza")+" "+l.nome} onClick={()=>azioni.inquadraStanza?.(l.id)}><ZoomIn className="size-4"/></Button>}
            </li>
          ))}
        </ul>
        {Object.entries(totali).filter(([, mq]) => mq > 0).map(([ambito, mq]) => (
          <div key={ambito} className="mt-2 flex justify-between px-3 text-sm font-semibold">
            <span>{t(ambito === "interni" ? "Totale interni" : "Esterni disegnati")}</span>
            <span className="tabular-nums">{scriviMq(mq)}</span>
          </div>
        ))}
      </div>
      {(porte > 0 || finestre > 0 || portefinestre > 0 || passaggi > 0) && (
        <p className="text-sm text-muted-foreground">
          {[
            porte ? `${porte} ${porte === 1 ? "porta" : "porte"}` : null,
            finestre ? `${finestre} ${finestre === 1 ? "finestra" : "finestre"}` : null,
            portefinestre ? `${portefinestre} ${portefinestre === 1 ? "portafinestra" : "portefinestre"}` : null,
            passaggi ? `${passaggi} ${passaggi === 1 ? "passaggio" : "passaggi"}` : null,
          ].filter(Boolean).join(" · ")}
        </p>
      )}
      {stimate > 0 && (
        <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-sm">
          <p className="text-foreground">
            <strong>{stimate}</strong> {stimate === 1 ? t("misura è stimata: si vedono a righe viola e con «≈». Controllale sul posto, poi confermale.") : t("misure sono stimate: si vedono a righe viola e con «≈». Controllale sul posto, poi confermale.")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => azioni.seleziona(prossimaStimata(pianta, vista))}>
              {t("Controllale una alla volta")}
            </Button>
            {!pianta.letturaDocumento && <Button size="sm" variant="outline" onClick={azioni.confermaTutte}>
              <Check /> {t("Le ho controllate tutte")}
            </Button>}
          </div>
          <p className="mt-1.5 text-xs text-foreground/80">{pianta.letturaDocumento ? t("Correggi le misure sul disegno e completa le verifiche in «Confronta foto e pianta». Le quote dubbie restano aperte fino alla conferma.") : t("Una alla volta: si parte dalla stanza più grande; correggi la misura se serve e premi «Misura controllata», si passa da sola alla prossima.")}</p>
        </div>
      )}
      <DaSistemare pianta={pianta} dati={dati} azioni={azioni} />
    </div>
  );
}

/** I problemi del controllo della fase 1, in parole semplici; un clic porta all'oggetto. */
function DaSistemare({ pianta, dati, azioni }: { pianta: Pianta; dati: DatiVista; azioni: AzioniPannello }) {
  const t = useT();
  const problemi = [...dati.problemi].sort((a, b) => (a.gravita === b.gravita ? 0 : a.gravita === "errore" ? -1 : 1));
  if (!problemi.length) return null;
  const tipoDi = (id?: string): Selezione["tipo"] | null =>
    !id
      ? null
      : pianta.muri.some((m) => m.id === id)
        ? "muro"
        : pianta.aperture.some((a) => a.id === id)
          ? "apertura"
          : dati.locali.some((l) => l.id === id)
            ? "locale"
            : null;
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 text-amber-600" /> {t("Da controllare")}
      </h3>
      <ul className="mt-2 space-y-1">
        {problemi.slice(0, 8).map((p, i) => {
          const tipo = tipoDi(p.oggettoId);
          return (
            <li key={`${p.codice}-${p.oggettoId ?? i}`}>
              <button
                type="button"
                disabled={!tipo}
                onClick={() => tipo && p.oggettoId && azioni.seleziona({ tipo, id: p.oggettoId })}
                className={cn(
                  "w-full rounded-md border px-2.5 py-1.5 text-left text-xs",
                  p.gravita === "errore" ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900",
                  tipo && "hover:brightness-95",
                )}
              >
                {p.messaggio}
              </button>
            </li>
          );
        })}
      </ul>
      {problemi.length > 8 && <p className="mt-1 text-xs text-muted-foreground">{t("e altri {n}.", { n: problemi.length - 8 })}</p>}
    </div>
  );
}

/** Un bottone largo quanto il pannello: il nome lungo va a capo, non esce dal bordo. */
const BOTTONE_LUNGO = "h-auto min-h-9 w-full justify-start whitespace-normal py-1.5 text-left";

function DettaglioStanza({
  pianta,
  vista,
  locale,
  latiScrivibili,
  azioni,
  essenziale,
  puoEliminare,
  focusNome,
  sottotetto,
  pavimentoComune,
  propostaAttiva,
}: {
  pavimentoComune?: ConfigPavimentoStanza;
  sottotetto?: AltezzeSottotetto;
  pianta: Pianta;
  vista: Vista;
  locale: LocaleVista;
  propostaAttiva?: boolean;
  latiScrivibili?: "tutti" | ReadonlySet<number>;
  azioni: AzioniPannello;
  essenziale?: boolean;
  puoEliminare?: boolean;
  focusNome?: boolean;
}) {
  const t = useT();
  const q = locale;
  const [stile, setStile] = useState<StileArredo>("contemporaneo");
  const misurabile = latiScrivibili === "tutti";
  // la stanza disegnata nell'editor, se c'è (nel progetto una stanza può nascere dalle pareti)
  const diLavoro = pianta.locali.find((l) => l.id === locale.id);
  // Arredi e impianti si mettono nella stanza che si vede, anche se nasce da un tramezzo nuovo.
  const attrezzabile = !!diLavoro || vista === "progetto";
  const altezza = locale.altezza ?? diLavoro?.altezza ?? 270;
  const [modificaNome, setModificaNome] = useState<{ id: string; originale: string; testo: string } | null>(null);
  const nome = modificaNome?.id === locale.id && modificaNome.originale === locale.nome ? modificaNome.testo : locale.nome;
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="pl-nome">{t("Nome della stanza")}</Label>
        <Input
          id="pl-nome"
          value={nome}
          autoFocus={focusNome}
          onFocus={(e) => focusNome && e.currentTarget.select()}
          onChange={(e) => setModificaNome({ id: locale.id, originale: locale.nome, testo: e.target.value })}
          onBlur={() => {
            if (nome.trim() && nome.trim() !== locale.nome) azioni.nomeStanza(locale.id, nome.trim());
            setModificaNome(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="pl-tipo-stanza">{t("Che stanza è")}</Label>
        <Select value={locale.destinazione} onValueChange={(v) => azioni.destinazioneStanza(locale.id, v as Destinazione)}>
          <SelectTrigger id="pl-tipo-stanza">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DESTINAZIONI.map((d) => (
              <SelectItem key={d.valore} value={d.valore}>
                {d.etichetta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {sottotetto && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <p className="font-medium">{t("Sotto le falde")}</p>
          <p className="mt-0.5 tabular-nums">{t("Altezza minima {minima} m · massima {massima} m", { minima: scriviMetri(sottotetto.minima), massima: scriviMetri(sottotetto.massima) })} · <strong>{t("media {media} m", { media: String(scriviMetri(sottotetto.media) ?? "") })}</strong></p>
          <p className="tabular-nums">{t("Superficie utile (sopra 1,50 m)")} <strong>{scriviMq(sottotetto.superficieUtile)}</strong> {t("su {superficie} · volume {volume} m³", { superficie: scriviMq(sottotetto.superficie), volume: sottotetto.volume.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 rounded-md bg-muted p-3 text-sm">
        <div>
          <div className="text-xs text-muted-foreground">{t("Pavimento")}</div>
          <div className={`text-base font-semibold ${q.stimata ? "italic text-primary" : ""}`}>
            {q.stimata ? "≈ " : ""}
            {scriviMq(q.mq)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{q.aperto ? t("Perimetro del contorno") : t("Perimetro")}</div>
          <div className={`text-base font-semibold ${q.stimata ? "italic text-primary" : ""}`}>
            {q.stimata ? "≈ " : ""}
            {scriviMetri(q.perimetro * 100)} m
          </div>
        </div>
      </div>
      {q.superficieDichiarataMq !== undefined && (() => {
        const dichiarata = q.superficieDichiarataMq;
        const torna = tornaConLaTavola(q.mq, dichiarata);
        const correzioni = misurabile ? correzioniDallaTavola(q.lati, q.mq, dichiarata) : [];
        return (
          <div className={cn("space-y-1.5 rounded-md border p-2 text-xs", torna ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-amber-200 bg-amber-50 text-amber-950")}>
            <p>
              {t("Superficie indicata nella tavola DWG")} <strong className="tabular-nums">{scriviMq(dichiarata)}</strong>
              {torna ? <> · <Check className="inline size-3" /> {t("torna col disegno")}</> : <> · {t("disegnata {mq}", { mq: scriviMq(q.mq) })}</>}
            </p>
            {correzioni.length > 0 && (
              <>
                <p className="text-[11px]">{t("Per farla tornare con la tavola cambia un lato (l'opposto lo segue):")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {correzioni.map((c) => (
                    <Button key={c.lato} size="sm" variant="outline" className="h-7 bg-background px-2 text-xs tabular-nums" onClick={() => azioni.latoStanza(locale.id, c.lato, c.a)}>
                      {t("Lato {i}: {da} → {a} m", { i: c.lato + 1, da: scriviMetri(c.da), a: scriviMetri(c.a) })}
                    </Button>
                  ))}
                </div>
              </>
            )}
            {!torna && !correzioni.length && misurabile && (
              <p className="text-[11px]">{t("Correggi i lati qui sotto scrivendo le misure della tavola.")}</p>
            )}
          </div>
        );
      })()}
      {q.aperto && <p className="text-xs text-muted-foreground">{t("Zona comunicante. Il contorno serve a misurare il pavimento.")}</p>}
      <div className="space-y-1">
        <Label>{t("Misure interne (da muro a muro)")}</Label>
        {!essenziale && vista === "progetto" && !q.aperto && azioni.unisciStanze && (
          <Button type="button" size="sm" variant="outline" onClick={() => azioni.unisciStanze?.(locale.id)}>{t("Unisci stanze")}</Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          {q.lati.map((l, i) => (
            <CampoMisura
              key={`${locale.id}-${i}`}
              etichetta={t("Lato {i}", { i: i + 1 })}
              valore={l}
              disabled={!misurabile && !(latiScrivibili instanceof Set && latiScrivibili.has(i))}
              stimata={q.stimata}
              onConferma={(cm) => azioni.latoStanza(locale.id, i, cm)}
            />
          ))}
        </div>
        {q.stimata && <Button size="sm" variant="outline" className="!mt-2 w-full" onClick={() => azioni.conferma({ tipo: "locale", id: locale.id })}>
          <Check /> {t("Misure controllate")}
        </Button>}
        {vista === "progetto" && !misurabile && !q.aperto && <p className="text-[11px] text-muted-foreground">
          {latiScrivibili ? t("Si cambiano i lati che finiscono contro una parete nuova: si sposta la parete.")
            : t("Nel progetto le stanze di oggi non si allargano: demolisci la parete e disegnane una nuova.")}
        </p>}
      </div>
      <details className="group rounded-lg border">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <Paintbrush className="size-4" aria-hidden="true" /> {t("Finiture della stanza")}
          <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <FinitureStanza senzaTitolo locale={locale} value={locale.finiture ?? {}} onChange={(f) => azioni.finitureStanza(locale.id, f)} pavimentoComune={pavimentoComune} />
      </details>
      {vista === "progetto" && propostaAttiva && azioni.correggiContornoPavimento && (
        <CorreggiContornoPavimento key={locale.id + JSON.stringify(locale.contornoPavimento ?? locale.contorno)}
          contorno={locale.contornoPavimento ?? locale.contorno} onApplica={contorno => azioni.correggiContornoPavimento?.(locale.id, contorno)} />
      )}
      {!essenziale && (diLavoro || vista === "progetto") && (
        <div className="space-y-1">
          <Label htmlFor="pl-unita">{t("Appartamento (condominio, bifamiliare)")}</Label>
          <Input id="pl-unita" key={`${locale.id}-unita-${locale.unita ?? ""}`} defaultValue={locale.unita ?? ""} placeholder={t("Es. A, Int. 3, Parti comuni")} maxLength={40}
            onBlur={(e) => e.target.value.trim() !== (locale.unita ?? "") && azioni.unitaStanza(locale.id, e.target.value.trim())}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          <p className="text-[11px] text-muted-foreground">{t("Le stanze con la stessa sigla fanno un appartamento: nel computo trovi superfici e pareti per appartamento.")}</p>
        </div>
      )}
      {!essenziale && attrezzabile && destinazioneArredabile(locale.destinazione) && (
        <div className="space-y-1 rounded-md border border-dashed p-2">
          <div>
            <Label htmlFor="pl-stile">{t("Arredi da proporre")}</Label>
            <Select value={stile} onValueChange={v => setStile(v as StileArredo)}>
              <SelectTrigger id="pl-stile"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(STILI_ARREDO).map(([id, nome]) => <SelectItem key={id} value={id}>{t(nome)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" variant="secondary" className="w-full" onClick={() => azioni.arreda(locale.id, locale.destinazione, stile)}>
            <Armchair /> {t("Arreda con un clic")}
          </Button>
          <p className="text-[11px] text-muted-foreground">{t("Mette gli arredi tipici di {stanza} lungo le pareti, lontano da porte e finestre. Poi li sposti come vuoi; il 3D e il render AI li usano dove stanno.", { stanza: DESTINAZIONI.find((d) => d.valore === locale.destinazione)?.etichetta.toLowerCase() ?? t("questa stanza") })}</p>
        </div>
      )}
      {!essenziale && attrezzabile && (() => {
        const cei = dotazioneCei(locale.destinazione, q.mq);
        const clima = btuConsigliati({ contorno: locale.contorno, altezza });
        return (
          <div className="space-y-2 rounded-md border border-dashed p-2">
            <p className="text-xs font-medium">{t("Impianti")}</p>
            <Button size="sm" variant="outline" className={BOTTONE_LUNGO} onClick={() => azioni.impiantoElettrico(locale.id, locale.destinazione)}>
              {t("Impianto elettrico minimo")}
            </Button>
            <p className="text-[11px] text-muted-foreground">{t("Dotazione indicativa: {prese}, {luci} con interruttore accanto alla porta. Mette solo quello che manca.", { prese: t(cei.prese === 1 ? "{n} presa" : "{n} prese", { n: cei.prese }), luci: t(cei.luci === 1 ? "{n} punto luce" : "{n} punti luce", { n: cei.luci }) })}</p>
            {consentiImpiantoIdrico(locale) && <Button size="sm" variant="outline" className={BOTTONE_LUNGO} onClick={() => azioni.impiantoIdrico(locale.id)}>
              {t("Impianto idrico minimo")}
            </Button>}
            {!["balcone", "terrazzo", "garage", "cantina", "ripostiglio", "giardino"].includes(locale.destinazione) && (
              <>
                <Button size="sm" variant="outline" className={BOTTONE_LUNGO} onClick={() => azioni.riscaldamento(locale.id)}>
                  {t("Riscaldamento: termosifoni sotto le finestre")}
                </Button>
                <p className="text-[11px] text-muted-foreground">{t("Circa {valore} W per questa stanza (40 W al m³, di massima). Metti la caldaia o la pompa di calore (Arredi → Energia) per avere i tubi nel computo.", { valore: Math.round((q.mq * (altezza / 100) * 40) / 50) * 50 })}</p>
              </>
            )}
            {DESTINAZIONI_CLIMA.has(locale.destinazione) && (
              <>
                <Button size="sm" variant="outline" className={BOTTONE_LUNGO} onClick={() => azioni.clima(locale.id, locale.destinazione)}>
                  {clima.split > 1 ? t("Clima: {split} split da {taglia} BTU", { split: clima.split, taglia: clima.taglia.toLocaleString(intlCampo()) }) : t("Clima: split da {taglia} BTU", { taglia: clima.taglia.toLocaleString(intlCampo()) })}
                </Button>
                <p className="text-[11px] text-muted-foreground">{t("Circa {btu} BTU/h per {mq} mq: indicazione di massima, esposizione e vetrate contano. Aggiungi l’unità esterna per stimare il rame e indica lo scarico per la condensa.", { btu: clima.btu.toLocaleString(intlCampo()), mq: q.mq.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}</p>
              </>
            )}
          </div>
        );
      })()}
      {!essenziale && attrezzabile && q.mq >= 60 && <MagliaPilastri onMetti={(passo) => azioni.magliaPilastri(locale.id, passo)} />}
      {puoEliminare && diLavoro && (
        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => azioni.elimina({ tipo: "locale", id: locale.id })}>
          <Trash2 /> {vista === "progetto" && diLavoro.stato !== "nuovo" ? t("Demolisci la stanza") : t("Elimina la stanza")}
        </Button>
      )}
      {puoEliminare && !diLavoro && <p className="text-[11px] text-muted-foreground">{t("Questa stanza nasce da una parete nuova: togli la parete e torna com'era.")}</p>}
    </div>
  );
}

function MagliaPilastri({ onMetti }: { onMetti: (passoCm: number) => void }) {
  const t = useT();
  const [passo, setPasso] = useState("6,00");
  const cm = leggiMisura(passo);
  return (
    <div className="space-y-1 rounded-md border border-dashed p-2">
      <Label htmlFor="pl-passo" className="text-xs">{t("Pilastri a maglia (capannone, autorimessa)")}</Label>
      <div className="flex gap-2">
        <Input id="pl-passo" className="h-8 w-24" value={passo} onChange={(e) => setPasso(e.target.value)} aria-label={t("Passo dei pilastri in metri")} />
        <Button size="sm" variant="secondary" disabled={!cm || cm < 200} onClick={() => cm && onMetti(cm)}>{t("Metti i pilastri")}</Button>
      </div>
      <p className="text-[11px] text-muted-foreground">{t("Passo in metri, uguale nei due versi; la maglia parte dal centro. Si contano nel computo come «Pilastri».")}</p>
    </div>
  );
}

function DettaglioParete({ vista, muro, azioni, essenziale, puoEliminare, solaLettura }: { vista: Vista; muro: Muro; azioni: AzioniPannello; essenziale?: boolean; puoEliminare?: boolean; solaLettura?: boolean }) {
  const t = useT();
  const misurabile = modificabile(muro.stato, vista);
  const stimata = muro.origine === "stimata";
  const altezzaStimata = (muro.origineAltezza ?? muro.origine) === "stimata";
  const funzioneIncerta = funzionePareteDaVerificare(muro);
  const etichette: Record<TipoMuro, string> = { esterno: "Perimetrale", portante: "Portante", tramezzo: "Tramezzo" };
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">
        {t("Parete")}{" "}
        {vista === "progetto" && muro.stato === "da_demolire" && <span className="ml-1 rounded bg-yellow-300 px-1.5 text-xs">{t("da demolire")}</span>}
        {muro.stato === "nuovo" && <span className="ml-1 rounded bg-red-600 px-1.5 text-xs text-white">{t("nuova")}</span>}
      </h3>
      {funzioneIncerta && !solaLettura && <section aria-label={t("Che parete è?")} className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-2 dark:bg-amber-950/30">
        <p className="text-sm font-medium">{t("Che parete è?")}</p>
        <div className="grid grid-cols-3 gap-1">
          {(["tramezzo", "portante", "esterno"] as const).map(tipo =>
            <Button key={tipo} type="button" size="sm" variant="outline" className="h-9 px-1 text-xs" onClick={() => azioni.funzioneParete(muro.id, tipo)}>{t(etichette[tipo])}</Button>)}
        </div>
        <p className="text-xs text-muted-foreground">{t("Serve saperlo prima di demolirla. Se hai un dubbio, chiedi a un tecnico.")}</p>
      </section>}
      <CampoMisura
        etichetta={t("Lunghezza")}
        valore={lunghezzaMuro(muro)}
        disabled={!misurabile}
        stimata={stimata}
        onConferma={(cm) => azioni.lunghezzaParete(muro.id, cm)}
      />
      <CampoMisura
        etichetta={t("Altezza della parete")}
        valore={muro.altezza}
        stimata={altezzaStimata}
        onConferma={(cm) => azioni.altezzaParete(muro.id, cm)}
      />
      {altezzaStimata && <Button size="sm" variant="outline" onClick={() => azioni.altezzaParete(muro.id, muro.altezza)}>
        <Check /> {muro.stato === "nuovo" ? t("Conferma altezza di progetto") : t("Conferma altezza rilevata")}
      </Button>}
      {!misurabile && vista === "progetto" && !funzioneIncerta && (
        <p className="text-xs text-muted-foreground">{t("Le pareti di oggi nel progetto non si spostano: puoi demolirle e disegnarne di nuove.")}</p>
      )}
      {!essenziale && (
        <div className="space-y-1">
          <Label>{t("Spessore")}</Label>
          <Select value={String(muro.spessore)} onValueChange={(v) => azioni.spessoreParete(muro.id, Number(v))} disabled={!misurabile}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[8, 10, 12, 15, 20, 25, 30, 40, 50].map((s) => (
                <SelectItem key={s} value={String(s)}>{t("{s} cm", { s: String(s ?? "") })}</SelectItem>
              ))}
              {![8, 10, 12, 15, 20, 25, 30, 40, 50].includes(muro.spessore) && (
                <SelectItem value={String(muro.spessore)}>{t("{spessore} cm", { spessore: String(muro.spessore ?? "") })}</SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
      )}
      {muro.stato === "esistente" && <label className="flex cursor-pointer items-start gap-2 rounded-md border bg-muted/30 p-2 text-xs">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={!!muro.bloccato} onChange={(e) => azioni.bloccaParete(muro.id, e.target.checked)} />
        <span><span className="block font-medium">{t("Parete bloccata")}</span><span className="block text-muted-foreground">{t("Strutturale, cavedio o colonne degli impianti: nessuna modifica la sposta o la demolisce, nemmeno chiesta a Silvio.")}</span></span>
      </label>}
      {(funzioneIncerta ? solaLettura : !essenziale) && <div className="space-y-1">
        <Label>{t("Funzione della parete")}</Label>
        <Select value={funzioneIncerta ? "da_verificare" : muro.tipo}
          onValueChange={(tipo: TipoMuro | "da_verificare") => azioni.funzioneParete(muro.id, tipo)}>
          <SelectTrigger aria-label={t("Funzione della parete")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="da_verificare">{t("Da riscontrare")}</SelectItem>
            {TIPI_MURO.map(tipo => <SelectItem key={tipo} value={tipo}>{t(etichette[tipo])}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>}
      <div className="flex flex-wrap gap-2 pt-1">
        {stimata && (
          <Button size="sm" variant="outline" onClick={() => azioni.conferma({ tipo: "muro", id: muro.id })}>
            <Check /> {t("Misura controllata")}
          </Button>
        )}
        {puoEliminare && !(vista === "progetto" && muro.stato === "esistente" && funzioneIncerta)
          && <BottoneElimina vista={vista} stato={muro.stato} cosa={t("la parete")} onClick={() => azioni.elimina({ tipo: "muro", id: muro.id })} />}
      </div>
      {!essenziale && misurabile && <SagomaParete key={muro.id} lunghezza={lunghezzaMuro(muro)} onApplica={(p, forma, fronte) => azioni.curvaParete(muro.id, p, forma, fronte)} />}
    </div>
  );
}

function SagomaParete({ lunghezza, onApplica }: { lunghezza: number; onApplica: (cm: number, forma: FormaParete, fronte: number) => void }) {
  const t = useT();
  const [forma, setForma] = useState<FormaParete>("arco");
  const [profondita, setProfondita] = useState("0,50");
  const [fronte, setFronte] = useState(() => (lunghezza / 200).toFixed(2).replace(".", ","));
  const [verso, setVerso] = useState(1);
  const cm = leggiMisura(profondita) ?? 0, larghezza = leggiMisura(fronte) ?? 0;
  const a = { x: 0, y: 0 }, b = { x: lunghezza, y: 0 };
  const punti = puntiSagomaParete(a, b, cm * verso, forma, larghezza);
  const valida = punti.length > 0 && (forma !== "arco" || cm <= lunghezza / 2);
  const margine = lunghezza * 0.08;
  const altezza = Math.max(lunghezza * 0.23, Math.abs(punti[0]?.y ?? 0), ...punti.map(p => Math.abs(p.y)));
  return <div className="space-y-2 rounded-md border p-2">
    <Label className="text-xs" htmlFor="pl-forma">{t("Forma della parete")}</Label>
    <Select value={forma} onValueChange={v => setForma(v as FormaParete)}>
      <SelectTrigger id="pl-forma"><SelectValue /></SelectTrigger><SelectContent>
        <SelectItem value="arco">{t("Arco")}</SelectItem>
        <SelectItem value="bovindo">{t("Bovindo a lati obliqui")}</SelectItem>
        <SelectItem value="nicchia">{t("Nicchia rettangolare")}</SelectItem>
      </SelectContent>
    </Select>
    <div className="grid grid-cols-2 gap-2">
      <div><Label htmlFor="pl-prof" className="text-xs">{t("Profondità (m)")}</Label><Input id="pl-prof" value={profondita} onChange={e => setProfondita(e.target.value)} /></div>
      {forma !== "arco" && <div><Label htmlFor="pl-fronte" className="text-xs">{t("Fronte (m)")}</Label><Input id="pl-fronte" value={fronte} onChange={e => setFronte(e.target.value)} /></div>}
    </div>
    {valida ? <svg aria-label={t("Anteprima della parete")} role="img" className="h-20 w-full text-primary" viewBox={[-margine, -altezza-margine, lunghezza+2*margine, 2*(altezza+margine)].join(" ")}>
      <line x1={0} y1={0} x2={lunghezza} y2={0} stroke="currentColor" opacity=".4" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      <polyline points={[a,...punti,b].map(p => p.x + "," + p.y).join(" ")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg> : <p className="text-xs text-muted-foreground">{forma === "arco" ? t("Inserisci una profondità positiva, fino a metà parete.") : t("Inserisci una profondità positiva e un fronte più corto della parete.")}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => setVerso(-verso)}>{t("Inverti verso")}</Button>
      <Button size="sm" variant="secondary" disabled={!valida} onClick={() => onApplica(cm * verso, forma, larghezza)}>{t("Applica forma")}</Button>
    </div>
  </div>;
}

const NOMI_APERTURA: Record<TipoApertura, string> = { porta: "Porta", finestra: "Finestra", portafinestra: "Portafinestra", varco: "Passaggio senza porta" };

function DettaglioApertura({ vista, apertura: a, azioni, essenziale, puoEliminare }: { vista: Vista; apertura: Apertura; azioni: AzioniPannello; essenziale?: boolean; puoEliminare?: boolean }) {
  const tr = useT();
  const misurabile = modificabile(a.stato, vista);
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label>{tr("Cos'è")}</Label>
        <Select value={a.tipo} onValueChange={(v) => azioni.modificaApertura(a.id, { tipo: v as TipoApertura })} disabled={!misurabile}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(NOMI_APERTURA) as TipoApertura[]).map((t) => (
              <SelectItem key={t} value={t}>
                {tr(NOMI_APERTURA[t])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {a.tipo !== "varco" && (
        <div className="grid grid-cols-[1fr_auto] items-start gap-2">
          <div className="space-y-1">
            <Label>{tr("Come si apre")}</Label>
            <Select
              value={sistemaDi(a)}
              onValueChange={(v) => {
                const s = v as SistemaApertura;
                azioni.modificaApertura(a.id, { sistema: s, manovra: manovraDi(s), ...(s === "scorrevole_scomparsa" ? { ante: 1 } : {}) });
              }}
              disabled={!misurabile}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {sistemiAmmessi(a.tipo).map((s) => <SelectItem key={s} value={s}>{NOMI_SISTEMA[s]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {sistemaDi(a) !== "scorrevole_scomparsa" && (
            <div className="space-y-1">
              <Label>{tr("Ante")}</Label>
              <div className="flex gap-1">
                {[1, 2, 3, 4].map((n) => (
                  <Button key={n} type="button" size="sm" variant={anteDi(a) === n ? "default" : "outline"} className="h-10 w-8 px-0" disabled={!misurabile} onClick={() => azioni.modificaApertura(a.id, { ante: n })}>{n}</Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {a.tipo !== "varco" && !essenziale && <MisureControtelaio a={a} />}
      {oscuranteAmmessi(a.tipo).length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>{tr("Oscurante")}</Label>
              <Select
                value={oscuranteDi(a) ?? "nessuno"}
                onValueChange={(v) => azioni.modificaApertura(a.id, { oscurante: v === "nessuno" ? undefined : (v as TipoOscurante) })}
                disabled={!misurabile}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="nessuno">{tr("Nessuno")}</SelectItem>
                  {oscuranteAmmessi(a.tipo).map((o) => <SelectItem key={o} value={o}>{NOMI_OSCURANTE[o]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {eAvvolgibile(oscuranteDi(a)) && (
              <div className="space-y-1">
                <Label>{tr("Cassonetto")}</Label>
                <Select
                  value={cassonettoDi(a) ?? "monoblocco"}
                  onValueChange={(v) => azioni.modificaApertura(a.id, { cassonetto: v as TipoCassonetto })}
                  disabled={!misurabile}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TIPI_CASSONETTO.map((c) => <SelectItem key={c} value={c}>{NOMI_CASSONETTO[c]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {eAvvolgibile(oscuranteDi(a)) && (
            <div className="grid grid-cols-2 items-end gap-2">
              <CampoMisura
                etichetta={tr("Altezza cassonetto (cm)")}
                valore={a.altezzaCassonetto ?? altezzaCassonettoConsigliata(a.altezza, oscuranteDi(a) ?? "tapparella")}
                centimetri
                disabled={!misurabile}
                onConferma={(cm) => azioni.modificaApertura(a.id, { altezzaCassonetto: cm })}
              />
              <label className="flex h-9 items-center gap-2 text-sm">
                <Switch checked={!!a.motore} onCheckedChange={(v) => azioni.modificaApertura(a.id, { motore: v })} disabled={!misurabile} />
                {tr("Motore")}
              </label>
            </div>
          )}
          {oscuranteDi(a) && !essenziale && <MisureOscuranteRiga a={a} />}
          <div className="space-y-1">
            <Label>{tr("Zanzariera")}</Label>
            <Select
              value={zanzarieraDi(a) ?? "nessuna"}
              onValueChange={(v) => azioni.modificaApertura(a.id, { zanzariera: v === "nessuna" ? undefined : (v as TipoZanzariera) })}
              disabled={!misurabile && !(vista === "progetto" && a.stato === "esistente")}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nessuna">{tr("Nessuna")}</SelectItem>
                {TIPI_ZANZARIERA.map((z) => <SelectItem key={z} value={z}>{NOMI_ZANZARIERA[z]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {zanzarieraDi(a) && !essenziale && <MisureZanzarieraRiga a={a} />}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <CampoMisura
          etichetta={tr("Larghezza (cm)")}
          valore={a.larghezza}
          centimetri
          disabled={!misurabile}
          stimata={a.origine === "stimata"}
          onConferma={(cm) => azioni.modificaApertura(a.id, { larghezza: cm })}
        />
        <CampoMisura
          etichetta={tr("Altezza (cm)")}
          valore={a.altezza}
          centimetri
          disabled={!misurabile}
          stimata={a.origine === "stimata"}
          onConferma={(cm) => azioni.modificaApertura(a.id, { altezza: cm })}
        />
        {a.tipo === "finestra" && !essenziale && (
          <CampoMisura
            etichetta={tr("Da terra (cm)")}
            valore={a.davanzale}
            centimetri
            disabled={!misurabile}
            onConferma={(cm) => azioni.modificaApertura(a.id, { davanzale: cm })}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        {a.versoDaVerificare && <p className="w-full text-xs text-amber-800">{tr("Verso di apertura da verificare sul documento o sul posto.")}</p>}
        {a.tipo !== "finestra" && (
          <Button size="sm" variant="outline" onClick={() => azioni.giraApertura(a.id)} disabled={!misurabile}>
            <RotateCw /> {a.versoDaVerificare ? tr("Imposta il verso") : tr("Gira il verso")}
          </Button>
        )}
        {a.origine === "stimata" && (
          <Button size="sm" variant="outline" onClick={() => azioni.conferma({ tipo: "apertura", id: a.id })}>
            <Check /> {tr("Misura controllata")}
          </Button>
        )}
        {puoEliminare && (
          <BottoneElimina vista={vista} stato={a.stato} cosa={a.tipo === "finestra" ? tr("la finestra") : tr("la porta")} onClick={() => azioni.elimina({ tipo: "apertura", id: a.id })} />
        )}
      </div>
    </div>
  );
}

/** Foro, controtelaio e anta, di massima: servono per ordinare il controtelaio prima della posa. */
function MisureControtelaio({ a }: { a: Apertura }) {
  const t = useT();
  const m = misureSerramento(a);
  const cm = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });
  return (
    <div className="space-y-0.5 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      <p><span className="font-medium text-foreground">{m.controtelaioSpeciale ? t("Controtelaio per scorrevole a scomparsa:") : t("Controtelaio:")}</span> {cm(m.controtelaio.larghezza)} × {cm(m.controtelaio.altezza)} cm</p>
      <p>{t("Serramento: {larghezza} × {altezza} cm · anta {anta} cm", { larghezza: cm(m.telaio.larghezza), altezza: cm(m.telaio.altezza), anta: cm(m.anta) })}{anteDi(a) > 1 ? ` ${t("({n} ante)", { n: anteDi(a) })}` : ""}</p>
      {m.tascaScomparsa > 0 && <p>{t("Serve un tratto di muro libero di almeno {tascaScomparsa} cm a fianco, senza porte né impianti.", { tascaScomparsa: String(cm(m.tascaScomparsa) ?? "") })}</p>}
    </div>
  );
}

function MisureZanzarieraRiga({ a }: { a: Apertura }) {
  const t = useT();
  const z = misureZanzariera(a);
  if (!z) return null;
  const cm = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });
  return (
    <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">{t("Zanzariera:")}</span> {t("telo {larghezza} × {altezza} cm ({mq} m²)", { larghezza: cm(z.larghezza), altezza: cm(z.altezza), mq: cm(z.superficieMq) })}{z.ante > 1 ? ` · ${t("{n} ante", { n: z.ante })}` : ""} · {t("guide e telaio {metri} m", { metri: cm(z.guideMl) })}
    </div>
  );
}

function MisureOscuranteRiga({ a }: { a: Apertura }) {
  const t = useT();
  const o = misureOscurante(a);
  if (!o) return null;
  const cm = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });
  return (
    <div className="space-y-0.5 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      {o.cassonetto && (
        <p>
          <span className="font-medium text-foreground">{t("Cassonetto:")}</span> {t("{larghezza} × {altezza} cm, profondo {profondita} cm", { larghezza: cm(o.cassonetto.larghezza), altezza: cm(o.cassonetto.altezza), profondita: cm(o.cassonetto.profondita) })}
          {o.cassonetto.tipo === "monoblocco" ? ` · ${t("sta nel vano: il serramento resta alto {altezza} cm", { altezza: String(cm(misureSerramento(a).telaio.altezza) ?? "") })}` : ` · ${t("serve muro libero sopra il vano: {spazioSopra} cm", { spazioSopra: String(cm(o.spazioSopra) ?? "") })}`}
        </p>
      )}
      <p>
        {o.avvolgibile
          ? t("Telo {larghezza} × {altezza} cm ({mq} m²) · guide {metri} m", { larghezza: cm(o.telo.larghezza), altezza: cm(o.telo.altezza), mq: cm(o.superficieMq), metri: cm(o.guideMl * 2) }) + (o.motore ? ` · ${t("motorizzata")}` : "")
          : t(o.ante === 1 ? "{n} anta da {larghezza} cm ({mq} m²)" : "{n} ante da {larghezza} cm ({mq} m²)", { n: o.ante, larghezza: cm(a.larghezza / o.ante), mq: cm(o.superficieMq) })}
      </p>
    </div>
  );
}

function PosizionePrecisaElemento({ centro, onApplica }: { centro: { x: number; y: number }; onApplica: (p: { x: number; y: number }) => void }) {
  const t = useT();
  const [bozza, setBozza] = useState<{ x: string; y: string } | null>(null);
  const [errore, setErrore] = useState(false);
  return <div className="space-y-2">
    <Button type="button" variant="outline" size="sm" aria-expanded={!!bozza} onClick={() => {
      setBozza(bozza ? null : { x: String(centro.x), y: String(0 - centro.y) }); setErrore(false);
    }}>{t("Posizione precisa")}</Button>
    {bozza && <section aria-label={t("Posizione precisa dell’elemento")} className="space-y-2 rounded border p-2">
      <p className="text-xs text-muted-foreground">{t("Centro del simbolo in cm, Y verso l’alto della tavola. Precisione 0,01 cm; posizione da verificare sul posto.")}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">{t("Centro X (cm)")}<Input inputMode="decimal" value={bozza.x} onChange={e => setBozza({ ...bozza, x: e.target.value })} /></label>
        <label className="text-xs">{t("Centro Y (cm)")}<Input inputMode="decimal" value={bozza.y} onChange={e => setBozza({ ...bozza, y: e.target.value })} /></label>
      </div>
      {errore && <p role="alert" className="text-xs text-destructive">{t("Inserisci coordinate numeriche valide per il disegno.")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => {
          const x = Number(bozza.x.replace(",", ".")), y = Number(bozza.y.replace(",", "."));
          if (!bozza.x.trim() || !bozza.y.trim() || !Number.isFinite(x) || !Number.isFinite(y)
            || !Number.isFinite(Math.fround(x / 100)) || !Number.isFinite(Math.fround(y / 100))) { setErrore(true); return; }
          onApplica({ x, y: 0 - y }); setBozza(null); setErrore(false);
        }}>{t("Applica posizione")}</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => { setBozza(null); setErrore(false); }}>{t("Annulla posizione")}</Button>
      </div>
    </section>}
  </div>;
}

function BottoneElimina({ vista, stato, cosa, onClick }: { vista: Vista; stato: Muro["stato"]; cosa: string; onClick: () => void }) {
  const t = useT();
  if (vista === "progetto" && stato === "da_demolire") {
    return (
      <Button size="sm" variant="outline" onClick={onClick}>
        <Undo2 /> {t("Non demolire")}
      </Button>
    );
  }
  return (
    <Button size="sm" variant="ghost" className="text-destructive" onClick={onClick}>
      <Trash2 /> {vista === "progetto" && stato === "esistente" ? t("Demolisci {cosa}", { cosa: String(cosa ?? "") }) : t("Elimina {cosa}", { cosa: String(cosa ?? "") })}
    </Button>
  );
}

/** Casella di una misura: si scrive «4,20» e si conferma con Invio o uscendo. */
export function CampoMisura({
  etichetta,
  valore,
  onConferma,
  disabled,
  stimata,
  centimetri,
}: {
  etichetta: string;
  valore: number | undefined;
  onConferma: (cm: number) => void;
  disabled?: boolean;
  stimata?: boolean;
  centimetri?: boolean;
}) {
  const t = useT();
  const scritto = valore === undefined ? "" : centimetri ? scriviCentimetri(valore) : scriviMetri(valore);
  const [bozza, setBozza] = useState<{ base: string; testo: string; errore: boolean } | null>(null);
  const attiva = bozza?.base === scritto ? bozza : null;
  const testo = attiva?.testo ?? scritto;
  const errore = attiva?.errore === true;
  const applica = () => {
    if (testo === scritto) { setBozza(null); return; }
    const cm = centimetri ? leggiMisura(`${testo.replace(",", ".")} cm`) ?? leggiMisura(testo) : leggiMisura(testo);
    if (!cm) {
      setBozza({ base: scritto, testo, errore: true });
      return;
    }
    setBozza(null);
    if (cm !== valore) onConferma(cm);
  };
  return (
    <div className="space-y-1">
      <span className="text-xs text-muted-foreground">{etichetta}</span>
      <Input
        inputMode="decimal"
        value={testo}
        disabled={disabled}
        placeholder={valore === undefined ? t("Da rilevare") : undefined}
        aria-label={etichetta}
        aria-invalid={errore}
        className={`h-9 tabular-nums ${stimata ? "border-dashed border-primary/40 italic text-primary" : ""} ${errore ? "border-destructive" : ""}`}
        onChange={(e) => setBozza({ base: scritto, testo: e.target.value, errore: false })}
        onBlur={applica}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === "Escape") { e.preventDefault(); setBozza(null); }
        }}
      />
      {errore && <span className="text-xs text-destructive">{t("Scrivi una misura, es. {esempio}", { esempio: centimetri ? "90" : "4,20" })}</span>}
    </div>
  );
}

function etichettaDestinazione(d: Destinazione, nome: string) {
  if (d === "altro") return "";
  const etichetta = DESTINAZIONI.find((x) => x.valore === d)?.etichetta ?? "";
  return nome.toLowerCase().startsWith(etichetta.split(" /")[0].toLowerCase()) ? "" : etichetta;
}
