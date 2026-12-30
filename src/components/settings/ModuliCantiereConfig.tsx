import "./ModuliCantiereConfig.css";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";
import { RILEVAZIONI_MEZZI } from "@/lib/campo/rilevazioniMezzi";
import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Impostazioni → Rapportini e presenze: quali parti del rapportino usa l'azienda, i suoi campi e i modelli di verbale.
 * La pagina integrata permette di provare il modulo anche da telefono.
 *
 * Un campo che ha già dati non cambia tipo e, eliminandolo, si archivia: i documenti scritti restano leggibili.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAssegnazioniModuli, useModuliAzienda, useSalvaModulo, useUsoModulo, type ModuloAzienda, type TipoModulo } from "@/hooks/useModuliCantiere";
import { AssegnazioniModulo, ElencoModuli } from "@/components/settings/ModuliCantiereElenco";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { RimandoRegistroCampi } from "@/components/settings/RimandoRegistroCampi";
import { TraduzioniModuloConfig } from "@/components/settings/TraduzioniModuloConfig";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { presetPerSettore, type PresetModulo } from "@/lib/campo/moduliPreset";
import { useLibreriaModuli } from "@/hooks/useLibreriaModuli";
import { AnteprimaModuloDialog, VistaModulo } from "@/components/settings/AnteprimaModuloDialog";
import { NOMI_BLOCCHI } from "@/lib/campo/anteprimaModulo";
import {
  BLOCCHI_STANDARD, AVANZAMENTO_COME_OGGI, MATERIALI_COME_OGGI, MAX_UNITA_MATERIALE, SCHEMA_COME_OGGI, SORGENTI_MATERIALE, UNITA_MATERIALE_STANDARD,
  campiPerContesto, chiaveDaEtichetta, validaModifica, validaSchema,
  type BloccoStandard, type CampoModulo, type ConfigMateriali, type ModuloSchema, type SorgenteMateriale, type TipoCampo,
} from "../../../supabase/functions/_shared/moduliCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useLingueAzienda } from "@/lib/campo/lingua/useLingueAzienda";
import type { Lingua } from "@/lib/campo/lingua/lingue";

const PARTI: Record<BloccoStandard, { nome: string; conseguenza?: string }> = {
  fasi: { nome: NOMI_BLOCCHI.fasi, conseguenza: "Avanzamento fasi e cronoprogramma non si aggiornano più dai rapportini." },
  avanzamento: { nome: NOMI_BLOCCHI.avanzamento, conseguenza: "La percentuale di avanzamento non si aggiorna più dai rapportini." },
  materiali: { nome: NOMI_BLOCCHI.materiali, conseguenza: "Il consumo materiali della commessa non si aggiorna più dai rapportini." },
  mezzi: { nome: NOMI_BLOCCHI.mezzi, conseguenza: "Le giornate e i costi dei mezzi non si registrano più dai rapportini." },
  foto: { nome: NOMI_BLOCCHI.foto },
  straordinario: { nome: NOMI_BLOCCHI.straordinario },
};
const TIPI: Array<{ value: TipoCampo; label: string }> = [
  { value: "text", label: "Testo" }, { value: "textarea", label: "Testo lungo" }, { value: "number", label: "Numero" },
  { value: "date", label: "Data" }, { value: "select", label: "Una scelta" }, { value: "multiselect", label: "Più scelte" }, { value: "boolean", label: "Sì/No" },
];
const SELECT = "h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm text-foreground disabled:opacity-60";

function Scelta<T extends string>({ etichetta, aria, value, opzioni, disabled, onChange }: {
  etichetta: string; aria: string; value: T; opzioni: Array<[T, string]>; disabled?: boolean; onChange: (v: T) => void;
}) {
  const t = useT();
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">{etichetta}
      <UniformSelect aria-label={aria} className={SELECT} value={value} disabled={disabled} onChange={e => onChange(e.target.value as T)}>
        {opzioni.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
      </UniformSelect>
    </label>
  );
}

/** Esportato anche per la libreria di settore dell'area superadmin (AdminSettingsModuliCantiere). */
export function EditorCampi({ evidenzia, tipoModulo, campi, uso, bloccato, onChange }: {
  evidenzia?: (key: string) => void; tipoModulo: TipoModulo; campi: CampoModulo[]; uso: Record<string, number>; bloccato: boolean; onChange: (c: CampoModulo[]) => void;
}) {
  const tr = useT();
  const origine = useRef<string | null>(null);
  const [destinazione, setDestinazione] = useState<string | null>(null);
  const fineTrascinamento = () => { origine.current = null; setDestinazione(null); };
  const [apertoCampo, setApertoCampo] = useState<string | null>(null);
  const attivi = campi.filter(c => !c.archiviato);
  const archiviati = campi.filter(c => c.archiviato);
  const delRapportino = tipoModulo === "rapportino";
  const riscrivi = (nuoviAttivi: CampoModulo[]) => onChange([...nuoviAttivi, ...archiviati]);
  // Cambiato il nome italiano, le sue traduzioni non valgono più e si tolgono: tradurrebbero un'altra cosa.
  // Opzioni e voci non hanno bisogno di questo: le loro traduzioni sono legate al testo, quindi decadono da sé.
  const cambia = (i: number, parte: Partial<CampoModulo>) => riscrivi(attivi.map((c, k) => k === i ? { ...c, ...parte } : c));
  const sposta = (i: number, d: number) => {
    const n = [...attivi]; const [c] = n.splice(i, 1); n.splice(i + d, 0, c); riscrivi(n);
  };
  const elimina = (i: number) => {
    const c = attivi[i];
    const n = uso[c.chiave] ?? 0;
    if (n > 0) {
      if (!window.confirm(tr("{n} documenti contengono «{etichetta}». Non si compilerà più, ma quei dati restano. Continuare?", { n: String(n ?? ""), etichetta: String(c.etichetta ?? "") }))) return;
      onChange([...attivi.filter((_, k) => k !== i), ...archiviati, { ...c, archiviato: true }]);
    } else onChange([...attivi.filter((_, k) => k !== i), ...archiviati]);
  };
  const aggiungi = () => { const chiave = `nuovo_${campi.reduce((max, c) => Math.max(max, Number(c.chiave.replace("nuovo_", "")) || 0), 0) + 1}`;
    setApertoCampo(chiave); return riscriviNuovo(chiave); };
  const riscriviNuovo = (chiave: string) => riscrivi([...attivi, {
    // La chiave vera si fissa al salvataggio, dal nome scritto: qui serve solo a riconoscere il campo nuovo.
    chiave, etichetta: "", tipo: "text", obbligatorio: false,
    chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: delRapportino ? "interno" : "cliente",
  }]);
  // Con trenta campi la pagina era un muro: ogni campo teneva aperte sette tendine. Fuori restano il nome, il tipo e
  // l'obbligo — quello che si guarda — e le altre scelte si aprono sul campo che si sta cambiando, riassunte in una riga.
  const riassunto = (c: CampoModulo): string => [
    delRapportino && c.livello === "fase" ? tr("per ogni fase") : null,
    delRapportino && c.livello === "riga_materiale" ? tr("su ogni materiale") : null,
    delRapportino && c.chi === "capo" ? tr("solo il capo") : null,
    delRapportino && c.ditte === "dipendenti" ? tr("solo dipendenti") : null,
    delRapportino && c.ditte === "subappaltatori" ? tr("solo subappaltatori") : null,
    delRapportino && c.quando === "giornaliero" ? tr("ogni giorno") : null,
    delRapportino && c.quando === "fine_lavori" ? tr("a fine lavori") : null,
    c.tipo === "number" && c.unita ? c.unita : null,
    c.stampa === "cliente" ? tr("anche per il cliente") : c.stampa === "mai" ? tr("non stampato") : null,
  ].filter(Boolean).join(" · ");
  return (
    <div className="space-y-3">
      {attivi.map((c, i) => {
        const n = i + 1;
        const aperto = apertoCampo === c.chiave;
        const usato = uso[c.chiave] ?? 0;
        return (
          <div key={c.chiave} className="space-y-2 rounded-lg border p-3"
            data-evidenza={destinazione === c.chiave || undefined}
            onFocusCapture={() => evidenzia?.("campo-" + c.chiave)}
            onDragOver={e => {
              if (bloccato || !origine.current) return;
              e.preventDefault();
              setDestinazione(c.chiave);
            }}
            onDrop={e => {
              const da = attivi.findIndex(a => a.chiave === origine.current);
              fineTrascinamento();
              if (bloccato || da < 0 || da === i) return;
              e.preventDefault();
              sposta(da, i - da);
              evidenzia?.("campo-" + attivi[da].chiave);
            }}>
            <div className="flex flex-wrap items-end gap-2">
              {!bloccato && <span draggable title={tr("Trascina per spostare il campo")} className="cursor-grab py-2 text-muted-foreground"
                onDragStart={e => {
                  origine.current = c.chiave;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("application/x-campo-modulo", c.chiave);
                }} onDragEnd={fineTrascinamento}><GripVertical className="h-5 w-5" /></span>}
              <label className="grid min-w-48 flex-1 gap-1 text-xs text-muted-foreground">{tr("Nome")}
                <Input aria-label={tr("Nome del campo {n}", { n: String(n ?? "") })} value={c.etichetta} maxLength={80} disabled={bloccato} onChange={e => cambia(i, { etichetta: e.target.value, etichette: undefined })} className="h-9" />
              </label>
              <div className="w-36"><Scelta etichetta={tr("Tipo")} aria={tr("Tipo del campo {n}", { n: String(n) })} value={c.tipo} disabled={bloccato || usato > 0}
                opzioni={TIPI.map(t => [t.value, t.label])} onChange={tipo => cambia(i, { tipo })} /></div>
              <div className="flex h-9 items-center gap-2">
                <Switch id={`obbligatorio-${c.chiave}`} aria-label={tr("Obbligatorio, campo {n}", { n: String(n ?? "") })} checked={c.obbligatorio} disabled={bloccato} onCheckedChange={obbligatorio => cambia(i, { obbligatorio })} />
                <Label htmlFor={`obbligatorio-${c.chiave}`} className="text-xs font-normal">{tr("Obbligatorio")}</Label>
              </div>
              {!bloccato && <div className="ml-auto flex gap-1">
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={tr("Sposta su il campo {n}", { n: String(n ?? "") })} disabled={i === 0} onClick={() => sposta(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={tr("Sposta giù il campo {n}", { n: String(n ?? "") })} disabled={i === attivi.length - 1} onClick={() => sposta(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-rose-600" aria-label={tr("Elimina il campo {n}", { n: String(n ?? "") })} onClick={() => elimina(i)}><Trash2 className="h-4 w-4" /></Button>
              </div>}
            </div>
            {usato > 0 && <p className="text-xs text-muted-foreground">{usato === 1
              ? tr("Il tipo non si cambia: un documento contiene già questo campo.")
              : tr("Il tipo non si cambia: {usato} documenti contengono già questo campo.", { usato: String(usato) })}</p>}
            {(c.tipo === "select" || c.tipo === "multiselect") && (
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("Opzioni, separate da virgola")}
                <Input aria-label={tr("Opzioni del campo {n}", { n: String(n ?? "") })} defaultValue={(c.opzioni ?? []).join(", ")} disabled={bloccato}
                  onChange={e => cambia(i, { opzioni: e.target.value.split(",").map(o => o.trim()).filter(Boolean) })} className="h-9" />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs"
                aria-expanded={aperto} aria-label={tr("Altre scelte del campo {n}", { n: String(n) })}
                onClick={() => setApertoCampo(aperto ? null : c.chiave)}>
                {aperto ? <ChevronDown className="mr-1 h-3.5 w-3.5" /> : <ChevronRight className="mr-1 h-3.5 w-3.5" />}
                {tr("Altre scelte")}
              </Button>
              {!aperto && riassunto(c) && <span className="text-xs text-muted-foreground">{riassunto(c)}</span>}
            </div>
            {aperto && <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
              {c.tipo === "number" && <label className="grid gap-1 text-xs text-muted-foreground">{tr("Unità")}
                <Input aria-label={tr("Unità del campo {n}", { n: String(n ?? "") })} value={c.unita ?? ""} maxLength={12} disabled={bloccato} onChange={e => cambia(i, { unita: e.target.value || undefined })} className="h-9" />
              </label>}
              {delRapportino && <>
                <Scelta etichetta={tr("Chi lo compila")} aria={tr("Chi lo compila, campo {n}", { n: String(n) })} value={c.chi} disabled={bloccato} opzioni={[["tutti", "Tutti"], ["capo", "Solo il capo"]]} onChange={chi => cambia(i, { chi })} />
                <Scelta etichetta={tr("Quali ditte")} aria={tr("Quali ditte, campo {n}", { n: String(n) })} value={c.ditte} disabled={bloccato} opzioni={[["tutti", "Tutte"], ["dipendenti", "Dipendenti"], ["subappaltatori", "Subappaltatori"]]} onChange={ditte => cambia(i, { ditte })} />
                <Scelta etichetta={tr("Quando")} aria={tr("Quando, campo {n}", { n: String(n) })} value={c.quando} disabled={bloccato} opzioni={[["sempre", "Sempre"], ["giornaliero", "Ogni giorno"], ["fine_lavori", "A fine lavori"]]} onChange={quando => cambia(i, { quando })} />
                <Scelta etichetta={tr("Dove")} aria={tr("Dove, campo {n}", { n: String(n) })} value={c.livello} disabled={bloccato || usato > 0}
                  opzioni={[["rapportino", "Sul rapportino"], ["fase", "Per ogni fase"], ["riga_materiale", "Su ogni materiale"]]} onChange={livello => cambia(i, { livello })} />
              </>}
              <Scelta etichetta={tr("Nel PDF")} aria={tr("Nel PDF, campo {n}", { n: String(n) })} value={c.stampa} disabled={bloccato} opzioni={[["mai", "Mai"], ["interno", "Solo interno"], ["cliente", "Anche per il cliente"]]} onChange={stampa => cambia(i, { stampa })} />
            </div>}
          </div>
        );
      })}
      {!bloccato && <Button type="button" variant="outline" size="sm" onClick={aggiungi}><Plus className="mr-1.5 h-4 w-4" />{tr("Aggiungi un campo")}</Button>}
      {archiviati.length > 0 && (
        <section role="region" aria-label={tr("Archiviati")} className="rounded-lg border bg-muted/30 p-3">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">{tr("Archiviati")}</p>
          <ul className="divide-y">
            {archiviati.map(c => (
              <li key={c.chiave} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <span>{c.etichetta}</span>
                {!bloccato && <Button type="button" variant="ghost" size="sm" className="h-8" aria-label={tr("Riattiva {etichetta}", { etichetta: String(c.etichetta ?? "") })}
                  onClick={() => onChange([...attivi, { ...c, archiviato: undefined }, ...archiviati.filter(a => a.chiave !== c.chiave)])}>{tr("Riattiva")}</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const SORGENTI: Record<SorgenteMateriale, { nome: string; aiuto: string }> = {
  computo: { nome: "Articoli del computo", aiuto: "I materiali della commessa, quelli del computo metrico." },
  magazzino: { nome: "Consegnati dal magazzino", aiuto: "Il materiale già scaricato su questa commessa." },
  libero: { nome: "Altro materiale, scritto a mano", aiuto: "Testo libero, proposto dal listino prodotti." },
};

/**
 * Le scelte sul blocco materiali. Senza toccare niente resta MATERIALI_COME_OGGI: tutte le provenienze, le unità di
 * sempre e nessun obbligo, cioè come si lavorava prima.
 */
function EditorMateriali({ config, bloccato, onChange }: {
  config: ConfigMateriali; bloccato: boolean; onChange: (c: ConfigMateriali) => void;
}) {
  const tr = useT();
  const [nuova, setNuova] = useState("");
  const proprie = config.unita.length > 0;
  const togliSorgente = (s: SorgenteMateriale) => config.sorgenti.filter(x => x !== s);
  const aggiungiUnita = () => {
    const u = nuova.trim().slice(0, 12);
    if (!u || config.unita.includes(u) || config.unita.length >= MAX_UNITA_MATERIALE) return;
    onChange({ ...config, unita: [...config.unita, u] });
    setNuova("");
  };
  return (
    <fieldset className="grid gap-3 rounded-lg border px-3 pb-3 pt-1">
      <legend className="px-1 text-sm font-medium">{tr("Come si compilano i materiali")}</legend>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">{tr("Da dove l’operaio li sceglie")}</p>
        {SORGENTI_MATERIALE.map(s => {
          const acceso = config.sorgenti.includes(s);
          // Spegnere l'ultima provenienza lascerebbe un blocco che non si può compilare.
          const ultima = acceso && config.sorgenti.length === 1;
          return (
            <label key={s} className="flex min-h-10 items-center justify-between gap-3 text-sm">
              <span>{tr(SORGENTI[s].nome)}<span className="block text-xs text-muted-foreground">{tr(SORGENTI[s].aiuto)}</span></span>
              <Switch aria-label={tr(SORGENTI[s].nome)} checked={acceso} disabled={bloccato || ultima}
                onCheckedChange={v => onChange({ ...config, sorgenti: v ? [...SORGENTI_MATERIALE].filter(x => x === s || config.sorgenti.includes(x)) : togliSorgente(s) })} />
            </label>
          );
        })}
      </div>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {proprie ? tr("Unità ammesse: solo queste.") : tr("Unità ammesse: quelle di sempre ({elenco}). Aggiungine una per decidere tu l’elenco.", { elenco: [...UNITA_MATERIALE_STANDARD].join(", ") })}
        </p>
        {proprie && <ul className="flex flex-wrap gap-1.5">
          {config.unita.map(u => (
            <li key={u} className="flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1 text-sm">
              {u}
              {!bloccato && <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-rose-600" aria-label={tr("Togli l’unità {u}", { u })}
                onClick={() => onChange({ ...config, unita: config.unita.filter(x => x !== u) })}><Trash2 className="h-3.5 w-3.5" /></Button>}
            </li>
          ))}
        </ul>}
        {!bloccato && <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={tr("Unità di misura nuova")} value={nuova} maxLength={12} className="h-9 w-32"
            placeholder={tr("es. ml")} onChange={e => setNuova(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); aggiungiUnita(); } }} />
          <Button type="button" variant="outline" size="sm" disabled={!nuova.trim()} onClick={aggiungiUnita}>
            <Plus className="mr-1.5 h-4 w-4" />{tr("Aggiungi unità")}
          </Button>
          {!proprie && <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, unita: [...UNITA_MATERIALE_STANDARD] })}>
            {tr("Parti dalle unità di sempre")}
          </Button>}
          {proprie && <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, unita: [] })}>
            {tr("Torna alle unità di sempre")}
          </Button>}
        </div>}
      </div>
      <div className="grid gap-x-6 gap-y-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
        <label className="flex min-h-10 items-center justify-between gap-3 text-sm">
          {tr("Quantità obbligatoria")}
          <Switch aria-label={tr("Quantità obbligatoria")} checked={config.quantita_obbligatoria} disabled={bloccato}
            onCheckedChange={quantita_obbligatoria => onChange({ ...config, quantita_obbligatoria })} />
        </label>
        <label className="flex min-h-10 items-center justify-between gap-3 text-sm">
          {tr("Fase obbligatoria")}
          <Switch aria-label={tr("Fase obbligatoria")} checked={config.fase_obbligatoria} disabled={bloccato}
            onCheckedChange={fase_obbligatoria => onChange({ ...config, fase_obbligatoria })} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">{tr("La fase si chiede solo quando il rapportino dichiara più di una fase: con una sola, il materiale va lì da sé.")}</p>
    </fieldset>
  );
}

function Anteprima({ schema, lingue }: { schema: ModuloSchema; lingue: readonly Lingua[] }) {
  const t = useT();
  const [ruolo, setRuolo] = useState<"operaio" | "capo">("operaio");
  const [lingua, setLingua] = useState("it");
  const [valori, setValori] = useState<Record<string, unknown>>({});
  const tutti = campiPerContesto(schema, { ruolo, momento: "giornaliero", subappaltatore: false, soloOre: false });
  // Qui si vede il rapportino: i campi di fase e quelli della riga di materiale compaiono dentro le loro righe.
  const campi = tutti.filter(c => c.livello === "rapportino");
  const diRiga = tutti.filter(c => c.livello === "riga_materiale");
  const parti = BLOCCHI_STANDARD.filter(b => schema.blocchi[b]).map(b => t(PARTI[b].nome));
  return (
    <section role="region" aria-label={t("Anteprima del modulo")} className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("Anteprima")}</span>
        <div className="ml-auto flex gap-1 rounded-lg bg-muted p-1" role="group">
          {(["operaio", "capo"] as const).map(r => (
            <Button key={r} type="button" size="sm" className="h-7" variant={ruolo === r ? "secondary" : "ghost"} aria-pressed={ruolo === r} onClick={() => setRuolo(r)}>
              {r === "operaio" ? t("Vista operaio") : t("Vista capo")}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("Ore, descrizione")}{parti.length ? `, ${parti.join(", ").toLowerCase()}` : ""}.</p>
      {lingue.length > 0 && (
        <label className="grid max-w-56 gap-1 text-xs text-muted-foreground">{t("Come la vede chi lavora in")}
          <UniformSelect aria-label={t("Lingua dell’anteprima")} className={SELECT} value={lingua} onChange={e => setLingua(e.target.value)}>
            <option value="it">{t("Italiano")}</option>
            {lingue.map(l => <option key={l.codice} value={l.codice}>{l.nomeItaliano}</option>)}
          </UniformSelect>
        </label>
      )}
      <CampiModulo campi={campi} lingua={lingua} valori={valori} onChange={(k, v) => setValori(p => ({ ...p, [k]: v }))} />
      {diRiga.length > 0 && (
        <div className="space-y-1.5 rounded-md border bg-background p-2">
          <p className="text-xs font-medium">{t("Su ogni riga di materiale")}</p>
          <CampiModulo campi={diRiga} lingua={lingua} valori={valori} onChange={(k, v) => setValori(p => ({ ...p, [k]: v }))} />
        </div>
      )}
    </section>
  );
}

/** Le chiavi dei campi nuovi nascono dal nome al salvataggio; quelle esistenti non cambiano mai. */
function fissaChiavi(s: ModuloSchema): ModuloSchema {
  const usate = s.campi.filter(c => !c.chiave.startsWith("nuovo_")).map(c => c.chiave);
  return {
    ...s,
    campi: s.campi.map(c => {
      const etichetta = c.etichetta.trim();
      if (!c.chiave.startsWith("nuovo_")) return { ...c, etichetta };
      const chiave = chiaveDaEtichetta(etichetta, usate);
      usate.push(chiave);
      return { ...c, etichetta, chiave };
    }),
  };
}

const erroreSalvataggio = (e: unknown) => {
  const x = e as { code?: string; message?: string } | null;
  if (x?.code === "42501") return "Non hai il permesso di cambiare queste scelte: le cambia chi ha «Configurazione Ordini» in modifica.";
  if (x?.code === "22023" && x.message) return x.message;
  return "Non sono riuscito a salvare. Riprova tra poco.";
};

interface Bozza { id: string | null; nome: string; schema: ModuloSchema; attivo: boolean }

/** Quello che la pagina deve sapere per salvare tutto con il suo unico bottone. */
export interface ModuloGuida extends Bozza {
  modelli: PresetModulo[];
  aggiorna: (schema: ModuloSchema) => boolean;
}

export interface StatoModulo {
  guida?: () => ModuloGuida | null;
  prepara: () => import("@/hooks/useRegoleCampo").ModelloDaSalvare | null;
  confermato: (id: string) => void;
  modificato: boolean; inCorso: boolean; salva: () => Promise<boolean>; annulla: () => void }

export function ModuliCantiereConfig({ tipo, regole, evidenziate, onStato, bloccatoDaPagina = false }: { tipo: TipoModulo; regole?: RegoleCampo; bloccatoDaPagina?: boolean; evidenziate?: Record<string, boolean>; onStato?: (stato: StatoModulo) => void }) {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const permessi = usePermissions();
  const mobile = useIsMobile();
  const companyId = effectiveCompany?.id;
  const accessoOrdini = !permessi.isLoading && (role === "company_admin" || role === "super_admin" || !!permessi.canEditSettingsOrders);
  const puoModificare = accessoOrdini && !azioneNegata(permessi, "can_view_settings_orders.5", false);
  const { data: moduli = [], isLoading, isError, refetch } = useModuliAzienda(companyId, tipo);
  const { data: uso = {}, isLoading: caricaUso, isError: erroreUso, refetch: rileggiUso } = useUsoModulo(companyId, tipo);
  const { data: assegnazioni = [] } = useAssegnazioniModuli(companyId, tipo);
  const { data: lingueAzienda = [] } = useLingueAzienda(companyId);
  // I modelli di partenza: dalla libreria di piattaforma, quelli del settore dichiarato in anagrafica in testa.
  const { data: libreria = [] } = useLibreriaModuli(tipo);
  const modelli = useMemo(() => presetPerSettore(libreria, effectiveCompany?.sector), [libreria, effectiveCompany?.sector]);
  const [parametri, setParametri] = useSearchParams();
  const salva = useSalvaModulo(companyId);
  const [evidenza, evidenzia] = useState<string>();
  const pannello = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = pannello.current;
    const riga = box?.querySelector('[data-evidenza="true"]');
    if (!box || !riga || box.scrollHeight <= box.clientHeight) return;
    const area = box.getBoundingClientRect();
    const campo = riga.getBoundingClientRect();
    if (campo.bottom > area.bottom || campo.top < area.top + (box.querySelector(".modulo-testata")?.clientHeight ?? 0)) {
      box.scrollTop += campo.top - area.top - box.clientHeight / 2;
    }
  }, [evidenza]);
  const [bozza, setBozza] = useState<Bozza | null>(null);
  const [apertoId, setApertoId] = useState<string | null>(null);
  useSettingsDraftGuard(!onStato && (bozza != null || salva.isPending));
  const salvaOra = useRef<() => Promise<boolean>>(async () => true);
  const guidaOra = useRef<ModuloGuida | null>(null);
  const preparaOra = useRef<StatoModulo["prepara"]>(() => null);
  const modificato = bozza != null;
  useEffect(() => {
    onStato?.({ guida: () => guidaOra.current, prepara: () => preparaOra.current(), confermato: id => { setApertoId(id); setBozza(null); }, modificato, inCorso: salva.isPending, salva: () => salvaOra.current(), annulla: () => setBozza(null) });
  }, [onStato, modificato, salva.isPending]);

  // Quale modulo si sta modificando. Per il rapportino, finché nessuno ne apre un altro, è il predefinito: con un solo
  // modulo è esattamente quello che si apriva prima del 08/12/2026.
  const scelto = moduli.find(m => m.id === apertoId);
  const aperto = bozza?.id === null ? undefined : tipo === "rapportino" ? (scelto ?? moduli.find(m => m.predefinito) ?? (moduli[0] as ModuloAzienda | undefined)) : scelto;
  const base: Bozza | null = useMemo(() => {
    if (aperto) return { id: aperto.id, nome: aperto.nome, schema: aperto.schema, attivo: aperto.attivo };
    return tipo === "rapportino" ? { id: null, nome: "Rapportino", schema: SCHEMA_COME_OGGI, attivo: true } : null;
  }, [aperto, tipo]);
  const corrente = bozza ?? base;
  // Il diniego di «Configurare rapportini» non impedisce di consultare i modelli già accessibili.
  const aperturaBloccata = !accessoOrdini || salva.isPending || bloccatoDaPagina || !!caricaUso || !!erroreUso;
  const bloccato = !puoModificare || aperturaBloccata;

  useEffect(() => {
    if (!corrente || tipo !== "rapportino" || bloccato || isLoading || isError) {
      guidaOra.current = null;
      return;
    }
    guidaOra.current = {
      ...corrente, modelli,
      aggiorna(schema) {
        const ora = guidaOra.current;
        if (!ora || ora.id !== corrente.id || ora.schema !== corrente.schema || ora.nome !== corrente.nome ||
            ora.attivo !== corrente.attivo || JSON.stringify(ora.modelli) !== JSON.stringify(modelli)) return false;
        if (schema !== corrente.schema) setBozza({ ...corrente, schema });
        return true;
      },
    };
    return () => { guidaOra.current = null; };
  }, [corrente, tipo, bloccato, isLoading, isError, modelli]);

  const cambiaSchema = (parte: Partial<ModuloSchema>) => { if (corrente && !bloccato) setBozza({ ...corrente, schema: { ...corrente.schema, ...parte } }); };

  const prendiPreset = (p: PresetModulo) => {
    if (!corrente) return;
    const prima = corrente.schema.campi;
    if (prima.some(c => !c.archiviato) && !window.confirm(t("Il modello sostituisce parti e campi di questa bozza. Continuare?"))) return;
    const nuove = new Set(p.schema.campi.map(c => c.chiave));
    const daTenere = prima.filter(c => (uso[c.chiave] ?? 0) > 0 && !nuove.has(c.chiave)).map(c => ({ ...c, archiviato: true }));
    setBozza({ ...corrente, schema: { ...p.schema, rilevazioni_mezzi: corrente.schema.rilevazioni_mezzi, campi: [...p.schema.campi, ...daTenere] } });
  };

  // Un modulo nuovo accanto a quelli che ci sono: resta una bozza finché non si salva.
  const puoAprire = () => !aperturaBloccata && (!bozza || window.confirm(t("Scartare le modifiche non salvate a questo modello?")));
  const nuovoDaPreset = (p: PresetModulo) => {
    if (!puoModificare || !puoAprire()) return;
    setApertoId(null);
    setBozza({ id: null, nome: p.nome, schema: p.schema, attivo: true });
  };
  const duplica = (m: ModuloAzienda) => {
    if (!puoModificare || !puoAprire()) return;
    setApertoId(null);
    setBozza({ id: null, nome: `${m.nome} (copia)`.slice(0, 80), schema: m.schema, attivo: true });
  };
  const elenco = moduli.length > 0 && (
    <>
      <ElencoModuli tipo={tipo} moduli={moduli} assegnazioni={assegnazioni} companyId={companyId} apertoId={aperto?.id ?? null}
        puoModificare={puoModificare} bloccato={bloccato} preset={modelli}
        onApri={id => { if (!puoAprire()) return; setBozza(null); setApertoId(id); }} onNuovo={nuovoDaPreset} onDuplica={duplica} />
      {bozza?.id === null && <p className="text-xs text-orange-700 dark:text-orange-400">{t("Modulo nuovo, non ancora salvato.")}</p>}
    </>
  );

  // Arrivo dalla proposta («Parti dal modello Serramenti»): il modello si carica nella bozza, non si
  // salva. Nessuna squadra cambia modulo finché il titolare non preme Salva.
  const chiesto = parametri.get("modello");
  useEffect(() => {
    if (!chiesto || !corrente || bloccato || isLoading || isError || bozza) return;
    const m = modelli.find(x => x.id === chiesto);
    if (!m) return;
    const nuove = new Set(m.schema.campi.map(c => c.chiave));
    const daTenere = corrente.schema.campi.filter(c => (uso[c.chiave] ?? 0) > 0 && !nuove.has(c.chiave)).map(c => ({ ...c, archiviato: true }));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sincronizza la bozza col parametro `?modello=` all'arrivo, una volta sola (vedi sotto)
    setBozza({ ...corrente, schema: { ...m.schema, rilevazioni_mezzi: corrente.schema.rilevazioni_mezzi, campi: [...m.schema.campi, ...daTenere] } });
    const resto = new URLSearchParams(parametri);
    resto.delete("modello");
    setParametri(resto, { replace: true });
    // Una volta sola, all'arrivo: le dipendenze mutevoli (bozza, uso) non devono rilanciarlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chiesto, modelli.length, bloccato, isLoading, isError]);

  const prepara: StatoModulo["prepara"] = () => {
    if (!corrente || bloccato) return null;
    const schema = fissaChiavi(corrente.schema);
    const errori = [
      ...(corrente.nome.trim() ? [] : [t("Dai un nome al modello.")]),
      ...validaSchema(schema),
      ...validaModifica(aperto?.schema ?? SCHEMA_COME_OGGI, schema, uso),
    ];
    if (errori.length) { toast.error(t(errori[0])); return null; }
    return { id: corrente.id, tipo, nome: corrente.nome.trim(), schema, attivo: corrente.attivo };
  };
  const conferma = async (): Promise<boolean> => {
    const payload = prepara();
    if (!payload) return false;
    try {
      const id = await salva.mutateAsync(payload);
      if (!id) throw new Error("Conferma assente");
      setApertoId(id);
      setBozza(null);
      if (!onStato) toast.success(t("Modello salvato"));
      return true;
    } catch (e) { toast.error(t(erroreSalvataggio(e))); return false; }
  };
  useEffect(() => { salvaOra.current = conferma; preparaOra.current = prepara; });

  if ((mobile && !onStato) || !companyId) return null;
  if (isLoading) return null;
  if (isError) {
    return <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">
      {t("Non riesco a leggere i modelli.")}<Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>
    </AlertDescription></Alert>;
  }

  // Dentro la pagina delle regole il bottone è quello della pagina.
  const barraSalva = !onStato && puoModificare && (bozza != null) && (
    <div className="flex items-center justify-end gap-2">
      <Button type="button" size="sm" variant="ghost" onClick={() => setBozza(null)} disabled={salva.isPending}>{t("Annulla")}</Button>
      <Button type="button" size="sm" onClick={() => void conferma()} disabled={salva.isPending}><Save className="mr-1.5 h-4 w-4" />{t("Salva")}</Button>
    </div>
  );

  const aziendaProva = !permessi.isLoading && permessi.canViewOrders ? companyId : undefined;
  const confronto = tipo === "rapportino" && bozza && base && bozza.id === base.id ? base.schema : undefined;
  const anteprima = onStato && corrente && <aside ref={pannello} aria-label={t("Anteprima")} className="modulo-risultato min-w-0 rounded-xl border bg-muted/30">
    <div className="modulo-testata flex items-center justify-between gap-2 border-b bg-background px-4 py-3">
      <div className="min-w-0">
        <h3 className="truncate text-sm font-semibold">{corrente.nome || t("Anteprima")}</h3>
        <span className="text-xs text-muted-foreground">{t("Dati di esempio")}</span>
      </div>
      <span className={tipo === "rapportino" ? "modulo-espandi" : undefined}><AnteprimaModuloDialog regole={regole} attivo={corrente.attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={confronto} tipo={tipo} schema={corrente.schema} nome={corrente.nome} /></span>
    </div>
    <div className="p-3">
      <VistaModulo regole={regole} attivo={corrente.attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={confronto} evidenza={evidenza} key={corrente.id ?? "nuovo"} schema={corrente.schema} nome={corrente.nome} tipo={tipo} />
    </div>
  </aside>;
  const griglia = onStato ? "modulo-con-anteprima" : "";
  const avvisoUso = erroreUso && <Alert variant="destructive"><AlertDescription>
    {t("Non riesco a verificare quali campi sono già in uso.")} <Button type="button" variant="outline" onClick={() => rileggiUso()}>{t("Riprova")}</Button>
  </AlertDescription></Alert>;
  if (tipo === "rapportino" && corrente) {
    return (
      <div className={onStato ? "modulo-spazio" : undefined}>
      <div className={griglia}>
        {onStato && <div className="modulo-apri flex items-center justify-between gap-2 border-b bg-background py-2">
          <span className="truncate text-sm font-semibold">{corrente.nome}</span>
          <AnteprimaModuloDialog regole={regole} attivo={corrente.attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={confronto} tipo={tipo} schema={corrente.schema} nome={corrente.nome} />
        </div>}
        <div className="min-w-0 space-y-4">
        {avvisoUso}
        <SezioneImpostazione id="parti" titolo={t("Parti del rapportino")} evidenziata={evidenziate?.parti}
          descrizione={t("Scegli cosa può compilare la squadra. I dati già registrati restano disponibili.")}>
          <div className="modulo-opzioni space-y-3 p-4">
            {elenco}
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-0 flex-1 sm:min-w-56 gap-1 text-xs text-muted-foreground">{t("Nome del modulo")}
                <Input aria-label={t("Nome del modulo")} value={corrente.nome} maxLength={80} disabled={bloccato} onChange={e => setBozza({ ...corrente, nome: e.target.value })} className="h-9" />
              </label>
              <label className="flex h-9 items-center gap-2 text-xs">{t("Modulo attivo")}
                <Switch aria-label={t("Modulo attivo")} checked={corrente.attivo} disabled={bloccato} onCheckedChange={attivo => setBozza({ ...corrente, attivo })} />
              </label>
            </div>
            {aperto && <AssegnazioniModulo companyId={companyId} modulo={aperto} assegnazioni={assegnazioni} bloccato={bloccato} />}
            {puoModificare && <div className="flex flex-wrap items-center gap-2">
              <details className="min-w-0 flex-1" open={!onStato}>
                <summary className="cursor-pointer py-2 text-sm font-medium">{t("Sostituisci i campi con un modello pronto")}</summary>
                <div className="flex flex-wrap gap-2 pb-2">
              {modelli.map(p => <Button key={p.id} type="button" variant="outline" size="sm" className="h-8"
                title={p.descrizione} aria-label={t("Parti dal modello {nome}", { nome: t(p.nome) })} disabled={bloccato} onClick={() => prendiPreset(p)}>{t(p.nome)}</Button>)}
                </div>
              </details>
              {!onStato && <span className="ml-auto"><AnteprimaModuloDialog regole={regole} attivo={corrente.attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={confronto} tipo={tipo} schema={corrente.schema} nome={corrente.nome} /></span>}
            </div>}
            <ul className="grid gap-x-6 [grid-template-columns:repeat(auto-fit,minmax(min(100%,max(13rem,45%)),1fr))]">
              <li className="flex min-h-11 items-center justify-between gap-3 border-b text-sm"><span>{t("Ore")}</span><span className="text-xs text-muted-foreground">{t("Sempre")}</span></li>
              <li className="flex min-h-11 items-center justify-between gap-3 border-b text-sm"><span>{t("Descrizione dei lavori")}</span><span className="text-xs text-muted-foreground">{t("Sempre")}</span></li>
              {(Object.keys(PARTI) as BloccoStandard[]).map(b => (
                <li key={b} onFocusCapture={() => evidenzia("parte-" + b)} className="border-b py-2">
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>{t(PARTI[b].nome)}</span>
                    <Switch aria-label={t(PARTI[b].nome)} checked={corrente.schema.blocchi[b]} disabled={bloccato}
                      onCheckedChange={v => { evidenzia("parte-" + b); cambiaSchema({ blocchi: { ...corrente.schema.blocchi, [b]: v } }); }} />
                  </label>
                  {!corrente.schema.blocchi[b] && PARTI[b].conseguenza && <p className="mt-1 text-xs text-orange-700 dark:text-orange-400">{t(PARTI[b].conseguenza)}</p>}
                </li>
              ))}
            </ul>
            {corrente.schema.blocchi.materiali && <EditorMateriali config={corrente.schema.materiali ?? MATERIALI_COME_OGGI} bloccato={bloccato}
              onChange={materiali => cambiaSchema({ materiali })} />}
            {/* Dichiarare quanto si è fatto non è obbligatorio: c'è chi segna una volta a settimana e chi
                fa scrivere i metri quadri tutti i giorni. L'azienda decide quale delle due è. */}
            {corrente.schema.blocchi.avanzamento && (
              <fieldset className="grid gap-1 rounded-lg border px-3 pb-3 pt-1">
                <legend className="px-1 text-sm font-medium">{t("Quanto si è fatto delle lavorazioni")}</legend>
                <label className="flex min-h-10 items-center justify-between gap-3 text-sm">
                  <span>
                    {t("Obbligatorio dichiararlo")}
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {t("Chi dice di aver lavorato su una lavorazione deve anche dire quanto, su almeno una delle sue voci. Dove non c'è niente da misurare non si chiede.")}
                    </span>
                  </span>
                  <Switch aria-label={t("Obbligatorio dichiarare quanto si è fatto")} disabled={bloccato}
                    checked={(corrente.schema.avanzamento ?? AVANZAMENTO_COME_OGGI).quantita_obbligatoria}
                    onCheckedChange={quantita_obbligatoria => cambiaSchema({ avanzamento: { quantita_obbligatoria } })} />
                </label>
              </fieldset>
            )}
            {corrente.schema.blocchi.mezzi && <fieldset className="grid gap-x-6 gap-y-2 rounded-lg border px-3 pb-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))]">
              <legend className="px-1 text-sm font-medium">{t("Rilevazioni dei mezzi da cantiere")}</legend>
              {RILEVAZIONI_MEZZI.map(campo => <label key={campo.chiave} className="flex min-h-10 items-center justify-between gap-3 text-sm">
                {t(campo.etichetta)}
                <Switch aria-label={t(campo.etichetta)} disabled={bloccato} checked={corrente.schema.rilevazioni_mezzi?.[campo.chiave] === true}
                  onCheckedChange={v => cambiaSchema({ rilevazioni_mezzi: { ...corrente.schema.rilevazioni_mezzi, [campo.chiave]: v } })} />
              </label>)}
            </fieldset>}

          </div>
        </SezioneImpostazione>
        <SezioneImpostazione id="campi-propri" titolo={t("Campi propri")} evidenziata={evidenziate?.["campi-propri"]}
          descrizione={t("I dati che servono alla tua azienda, in app, dall’ufficio e nel PDF.")}>
          <div className="space-y-4 p-4">
            <RimandoRegistroCampi etichette={corrente.schema.campi.filter(c => !c.archiviato).map(c => c.etichetta)} />
            <EditorCampi evidenzia={evidenzia} tipoModulo="rapportino" campi={corrente.schema.campi} uso={uso} bloccato={bloccato} onChange={campi => cambiaSchema({ campi })} />
            <Anteprima schema={corrente.schema} lingue={lingueAzienda} />
          </div>
        </SezioneImpostazione>
        <SezioneImpostazione id="lingue-campi" titolo={t("Campi propri nelle lingue del cantiere")} evidenziata={evidenziate?.["lingue-campi"]}
          descrizione={t("L’app degli operai è tradotta; i campi che aggiungi tu no, finché non li traduci qui.")}>
          <div className="p-4">
            <TraduzioniModuloConfig companyId={companyId} schema={corrente.schema} bloccato={bloccato} onChange={cambiaSchema} />
          </div>
        </SezioneImpostazione>
        {barraSalva && <div className="sticky bottom-2 z-10 rounded-lg border bg-card/95 p-2 shadow-sm backdrop-blur">{barraSalva}</div>}
        </div>
        {anteprima}
      </div>
      </div>
    );
  }

  return (
    <SezioneImpostazione id="verbali" titolo={t("Verbali di collaudo")} evidenziata={evidenziate?.verbali}
      descrizione={t("Modelli di partenza: controllali e adattali al tuo lavoro. Il verbale non è un documento a norma di per sé.")}>
      <div className="space-y-4 p-4">
        {elenco || (
          <div className="flex flex-wrap items-center gap-2">
            {puoModificare && modelli.map(p => (
              <Button key={p.id} type="button" size="sm" className="h-8" variant="ghost" title={p.descrizione}
                aria-label={t("Nuovo verbale da {nome}", { nome: t(p.nome) })}
                disabled={bloccato} onClick={() => nuovoDaPreset(p)}><Plus className="mr-1 h-3.5 w-3.5" />{t(p.nome)}</Button>
            ))}
          </div>
        )}
        {avvisoUso}
        {corrente && (
          <div className={onStato ? "modulo-spazio" : undefined}><div className={griglia}>
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-0 flex-1 sm:min-w-56 gap-1 text-xs text-muted-foreground">{t("Nome del modello")}
                <Input aria-label={t("Nome del modello")} value={corrente.nome} maxLength={80} disabled={bloccato} onChange={e => setBozza({ ...corrente, nome: e.target.value })} className="h-9" />
              </label>
              <label className="flex h-9 items-center gap-2 text-xs">{t("Modello attivo")}
                <Switch aria-label={t("Modello attivo")} checked={corrente.attivo} disabled={bloccato} onCheckedChange={attivo => setBozza({ ...corrente, attivo })} />
              </label>
              <label className="flex h-9 items-center gap-2 text-xs">{t("Compilabile dal capo in cantiere")}
                <Switch aria-label={t("Compilabile dal capo in cantiere")} checked={corrente.schema.dal_cantiere === true} disabled={bloccato} onCheckedChange={dal_cantiere => cambiaSchema({ dal_cantiere })} />
              </label>
              <AnteprimaModuloDialog regole={regole} attivo={corrente.attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={confronto} tipo={tipo} schema={corrente.schema} nome={corrente.nome} />
            </div>
            {aperto && <AssegnazioniModulo companyId={companyId} modulo={aperto} assegnazioni={assegnazioni} bloccato={bloccato} />}
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t("Voci da controllare")}</p>
              {(corrente.schema.voci ?? []).map((v, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input aria-label={t("Voce {i}", { i: i + 1 })} value={v} maxLength={160} disabled={bloccato} className="h-9 min-w-0"
                    onChange={e => cambiaSchema({ voci: (corrente.schema.voci ?? []).map((x, k) => k === i ? e.target.value : x) })} />
                  {!bloccato && [-1, 1].map(d => (
                    <Button type="button" key={d} variant="ghost" size="icon" className="h-9 w-9 shrink-0"
                      aria-label={t(d < 0 ? "Sposta su la voce {i}" : "Sposta giù la voce {i}", {i:i+1})}
                      disabled={i+d < 0 || i+d >= (corrente.schema.voci?.length ?? 0)}
                      onClick={() => {
                        const voci = [...(corrente.schema.voci ?? [])];
                        [voci[i],voci[i+d]] = [voci[i+d],voci[i]];
                        cambiaSchema({voci});
                      }}>{d < 0 ? <ArrowUp className="h-4 w-4"/> : <ArrowDown className="h-4 w-4"/>}</Button>
                  ))}
                  {!bloccato && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-rose-600" aria-label={t("Togli la voce {i}", { i: i + 1 })}
                    onClick={() => cambiaSchema({ voci: (corrente.schema.voci ?? []).filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></Button>}
                </div>
              ))}
              {!bloccato && <Button type="button" variant="outline" size="sm" onClick={() => cambiaSchema({ voci: [...(corrente.schema.voci ?? []), ""] })}><Plus className="mr-1.5 h-4 w-4" />{t("Aggiungi una voce")}</Button>}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t("Dati del collaudo")}</p>
              <RimandoRegistroCampi etichette={corrente.schema.campi.filter(c => !c.archiviato).map(c => c.etichetta)} />
              <EditorCampi tipoModulo="verbale" campi={corrente.schema.campi} uso={uso} bloccato={bloccato} onChange={campi => cambiaSchema({ campi })} />
            </div>
            <TraduzioniModuloConfig companyId={companyId} schema={corrente.schema} bloccato={bloccato} onChange={cambiaSchema} />
            {barraSalva}
          </div>
          {anteprima}
          </div></div>
        )}
      </div>
    </SezioneImpostazione>
  );
}
