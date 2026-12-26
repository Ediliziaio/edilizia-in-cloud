import { QualitaRender } from "@/components/render/QualitaRender";
import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { DEFAULT_PISCINE_CONFIG } from "./defaultPiscineConfig";
import { conDimensione, conTipo, misuraDaInput } from "./aggiornaConfigPiscina";
import { MiniaturaPiscina, OpzioneConFoto, fotoOpzionePiscina } from "./fotoOpzioniPiscina";
import {
  RIVESTIMENTI_ESTERNI_PISCINA,
  SUPERFICI_RIPRISTINO_PISCINA,
} from "../../../shared/render-piscine/types.ts";
import { vascaRialzata } from "../../../shared/render-piscine/piscineCoerenza.ts";
import { avvisiConfigurazionePiscina } from "../../../shared/render-piscine/piscineValidation.ts";
import type {
  AccessorioPiscina,
  AreaPerimetralePiscina,
  ColoreAcquaPiscina,
  ConfigurazionePiscine,
  DimensioneApparentePiscina,
  FormaPiscina,
  ProfonditaApparentePiscina,
  RivestimentoEsternoPiscina,
  RivestimentoInternoPiscina,
  SistemaAccessoPiscina,
  SistemaBordoPiscina,
  SuperficieRipristinoPiscina,
  TipoCopingPiscina,
  TipoPiscina,
} from "@/modules/render-piscine/lib/types";
import { DettagliTelefono } from "@/components/render/DettagliTelefono";
import { ACCESSI, ACCESSORI, ACQUA, COPING, FORME, OPERAZIONI, RIPRISTINO_LABEL, RIVESTIMENTI, TIPI, ZONE } from "./opzioniPiscine";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const BORDI: { value: SistemaBordoPiscina; label: string }[] = [
  { value: "skimmer", label: "Skimmer premium" },
  { value: "sfioro", label: "Sfioro" },
  { value: "infinity_edge", label: "Infinity edge" },
  { value: "sfioro_nascosto", label: "Sfioro nascosto" },
];

const AREE: { value: AreaPerimetralePiscina; label: string }[] = [
  { value: "mantieni_esistente", label: "Mantieni esistente" },
  { value: "deck_wpc", label: "Deck WPC" },
  { value: "solarium_gres", label: "Solarium gres" },
  { value: "pietra_naturale", label: "Pietra naturale" },
  { value: "prato_raccordato", label: "Prato raccordato" },
  { value: "ghiaia_drenante", label: "Ghiaia drenante" },
];

/** Pareti della vasca rialzata: compare solo se la vasca è rialzata. */
const RIVESTIMENTI_ESTERNI_LABEL: Record<RivestimentoEsternoPiscina, string> = {
  doghe_legno_wpc: "Doghe legno/WPC",
  pietra_naturale: "Pietra naturale",
  gres_effetto_pietra: "Gres effetto pietra",
  intonaco_liscio: "Intonaco liscio",
};

/** Nome dell'opzione scelta, per il bottone della tendina (le voci hanno anche la miniatura). */
function etichetta<T extends string>(opzioni: { value: T; label: string }[], valore: T | undefined): string {
  return opzioni.find((item) => item.value === valore)?.label ?? String(valore ?? "");
}

/** Valore del select che vuol dire «non specificato» (Radix non accetta il valore vuoto). */
const NON_SPECIFICATO = "non_specificato";

const formattaMisura = (n: number | undefined) => (n === undefined ? "" : String(n).replace(".", ","));

/**
 * Misura in metri, scritta all'italiana («8,5»). Il testo resta quello digitato (la
 * virgola a metà non sparisce); il config riceve il numero, o niente se il campo è vuoto.
 */
function CampoMisura({ id, label, valore, onCambia, placeholder, disabled }: {
  id: string;
  label: string;
  valore: number | undefined;
  onCambia: (valore: number | undefined) => void;
  placeholder: string;
  disabled?: boolean;
}) {
  const [testo, setTesto] = useState(formattaMisura(valore));
  const [ultimo, setUltimo] = useState(valore);
  // Il valore è cambiato da fuori (nuovo render): il testo si riallinea.
  if (valore !== ultimo) {
    setUltimo(valore);
    if (misuraDaInput(testo) !== valore) setTesto(formattaMisura(valore));
  }
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="max-md:text-[11px]">{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        value={testo}
        onChange={(e) => {
          setTesto(e.target.value);
          onCambia(misuraDaInput(e.target.value));
        }}
        placeholder={placeholder}
        disabled={disabled}
        className="max-md:placeholder:text-[13px]"
      />
    </div>
  );
}

interface Props {
  value: ConfigurazionePiscine;
  onChange: (value: ConfigurazionePiscine) => void;
  disabled?: boolean;
  /** Una sezione sola del percorso guidato. Senza, il modulo intero. */
  sezione?: string;
}

export function PiscineConfigForm({ value, onChange, disabled, sezione }: Props) {
  const t = useT();
  const mostra = (id: string) => !sezione || sezione === id;
  const set = <K extends keyof ConfigurazionePiscine>(key: K, next: ConfigurazionePiscine[K]) =>
    onChange({ ...value, [key]: next });

  const setInserimento = <K extends keyof ConfigurazionePiscine["inserimento"]>(key: K, next: ConfigurazionePiscine["inserimento"][K]) =>
    onChange({ ...value, inserimento: { ...(value.inserimento ?? DEFAULT_PISCINE_CONFIG.inserimento), [key]: next } });

  const setPiscina = <K extends keyof ConfigurazionePiscine["piscina"]>(key: K, next: ConfigurazionePiscine["piscina"][K]) =>
    onChange({ ...value, piscina: { ...value.piscina, [key]: next } });

  const setFiniture = <K extends keyof ConfigurazionePiscine["finiture"]>(key: K, next: ConfigurazionePiscine["finiture"][K]) =>
    onChange({ ...value, finiture: { ...value.finiture, [key]: next } });

  const setComfort = <K extends keyof ConfigurazionePiscine["comfort"]>(key: K, next: ConfigurazionePiscine["comfort"][K]) =>
    onChange({ ...value, comfort: { ...value.comfort, [key]: next } });

  // Scelte che si contraddicono (tipologia/forma, rivestimento/acqua…): il render le
  // risolve da solo, qui si dice come.
  const avvisi = avvisiConfigurazionePiscina(value);

  const toggleAccessorio = (accessorio: AccessorioPiscina) => {
    const current = value.comfort.accessori ?? [];
    setComfort("accessori", current.includes(accessorio)
      ? current.filter((item) => item !== accessorio)
      : [...current, accessorio]);
  };

  return (
    <div className="space-y-6 max-md:space-y-4">
      {mostra("riepilogo") && <>
      <QualitaRender value={value.qualita_render} onChange={(qualita_render) => onChange({ ...value, qualita_render })} />
      </>}

      {mostra("intervento") && <>
      <section className="space-y-3">
        <Label className="text-sm font-semibold max-md:text-[13px]">{t("Tipo intervento")}</Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 max-sm:grid-cols-2 max-sm:gap-1.5">
          {OPERAZIONI.map((item) => {
            const selected = value.operazione === item.value;
            return (
              <Card
                key={item.value}
                className={`cursor-pointer transition-all ${selected ? "ring-2 ring-primary border-primary bg-primary/5" : "border-slate-300 shadow-sm hover:border-primary/60 hover:shadow"} ${disabled ? "opacity-50 pointer-events-none" : ""}`}
                onClick={() => !disabled && set("operazione", item.value)}
              >
                <CardContent className="p-3 space-y-1 max-md:p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold max-md:text-[13px] max-md:leading-tight">{t(item.label)}</span>
                    {selected && <Badge className="text-[10px] px-1.5 py-0 max-md:hidden">{t("Attivo")}</Badge>}
                  </div>
                  <p className="text-[10px] text-muted-foreground leading-tight max-md:hidden">{t(item.desc)}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
        {value.operazione === "remove_existing_pool" && (
          <div className="space-y-2">
            <Label className="max-md:text-[11px]">{t("Al posto della piscina")}</Label>
            <Select
              value={value.finiture.superficie_ripristino ?? NON_SPECIFICATO}
              onValueChange={(v) => setFiniture("superficie_ripristino", v === NON_SPECIFICATO ? undefined : v as SuperficieRipristinoPiscina)}
              disabled={disabled}
            >
              <SelectTrigger>
                <SelectValue>{value.finiture.superficie_ripristino ? t(RIPRISTINO_LABEL[value.finiture.superficie_ripristino]) : t("Come il resto della foto")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NON_SPECIFICATO}>{t("Come il resto della foto")}</SelectItem>
                {SUPERFICI_RIPRISTINO_PISCINA.map((item) => <SelectItem key={item} value={item}><OpzioneConFoto dimensione="superficie_ripristino" valore={item} label={t(RIPRISTINO_LABEL[item])} /></SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </section>
      </>}

      {mostra("zona") && <>
      <section className="space-y-3">
        <Label className="text-sm font-semibold max-md:text-[13px]">{t("Area di inserimento")}</Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 max-sm:grid-cols-2 max-sm:gap-1.5">
          {ZONE.map((item) => {
            const selected = value.inserimento.zona === item.value;
            return (
              <Card
                key={item.value}
                className={`cursor-pointer transition-all ${selected ? "ring-2 ring-primary border-primary bg-primary/5" : "border-slate-300 shadow-sm hover:border-primary/60 hover:shadow"} ${disabled ? "opacity-50 pointer-events-none" : ""}`}
                onClick={() => !disabled && setInserimento("zona", item.value)}
              >
                <CardContent className="p-3 space-y-1 max-md:p-2.5">
                  <span className="text-xs font-semibold max-md:text-[13px] max-md:leading-tight">{t(item.label)}</span>
                  <p className="text-[10px] text-muted-foreground leading-tight max-md:hidden">{t(item.desc)}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <Textarea
          value={value.inserimento.posizione_descrittiva ?? ""}
          onChange={(e) => setInserimento("posizione_descrittiva", e.target.value)}
          placeholder={t("Es. nel prato davanti al patio, lasciando libero il passaggio verso la porta-finestra")}
          disabled={disabled}
          className="max-md:min-h-[64px] max-md:placeholder:text-[13px]"
        />
      </section>
      </>}

      {mostra("vasca") && <>
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:grid-cols-2 max-md:gap-2">
        {/* Telefono: la tipologia a tutta riga (a metà il nome si tagliava). */}
        <div className="space-y-2 max-md:col-span-2">
          <Label className="max-md:text-[11px]">{t("Tipologia piscina")}</Label>
          <Select value={value.piscina.tipo} onValueChange={(v) => onChange(conTipo(value, v as TipoPiscina))} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(TIPI, value.piscina.tipo))}</SelectValue></SelectTrigger>
            <SelectContent>{TIPI.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="tipo" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Forma")}</Label>
          <Select value={value.piscina.forma} onValueChange={(v) => setPiscina("forma", v as FormaPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{FORME.map((item) => <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Dimensione apparente")}</Label>
          {/* Un solo onChange: con due setter di fila il secondo cancellava il primo e la dimensione restava «Media». */}
          <Select value={value.piscina.dimensione_apparente} onValueChange={(v) => onChange(conDimensione(value, v as DimensioneApparentePiscina))} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="compatta">{t("Compatta")}</SelectItem>
              <SelectItem value="media">{t("Media")}</SelectItem>
              <SelectItem value="ampia">{t("Ampia")}</SelectItem>
              <SelectItem value="stretta_lunga">{t("Stretta e lunga")}</SelectItem>
              <SelectItem value="su_misura">{t("Su misura")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {/* Misure reali (facoltative): se ci sono, contano più della dimensione apparente. */}
        <CampoMisura
          id="piscina-lunghezza"
          label={t("Lunghezza (m)")}
          valore={value.piscina.lunghezza_m}
          onCambia={(v) => setPiscina("lunghezza_m", v)}
          placeholder={t("Es. 8")}
          disabled={disabled}
        />
        <CampoMisura
          id="piscina-larghezza"
          label={t("Larghezza (m)")}
          valore={value.piscina.larghezza_m}
          onCambia={(v) => setPiscina("larghezza_m", v)}
          placeholder={t("Es. 4")}
          disabled={disabled}
        />
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Sistema acqua")}</Label>
          <Select value={value.piscina.sistema_bordo} onValueChange={(v) => setPiscina("sistema_bordo", v as SistemaBordoPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(BORDI, value.piscina.sistema_bordo))}</SelectValue></SelectTrigger>
            <SelectContent>{BORDI.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="sistema_bordo" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Profondità percepita")}</Label>
          <Select value={value.inserimento.profondita_apparente} onValueChange={(v) => setInserimento("profondita_apparente", v as ProfonditaApparentePiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="bassa_relax">{t("Bassa relax")}</SelectItem>
              <SelectItem value="standard">{t("Standard")}</SelectItem>
              <SelectItem value="profonda">{t("Profonda")}</SelectItem>
              <SelectItem value="variabile">{t("Variabile")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Quota bordo")}</Label>
          <Select value={value.inserimento.quota_bordo} onValueChange={(v) => setInserimento("quota_bordo", v as ConfigurazionePiscine["inserimento"]["quota_bordo"])} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="a_filo_terreno">{t("A filo terreno")}</SelectItem>
              <SelectItem value="leggermente_rialzata">{t("Leggermente rialzata")}</SelectItem>
              <SelectItem value="semi_incassata">{t("Semi-incassata")}</SelectItem>
              <SelectItem value="fuori_terra">{t("Fuori terra")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {(vascaRialzata(value.piscina.tipo, value.inserimento.quota_bordo) || value.finiture.rivestimento_esterno) && (
          <div className="space-y-2">
            <Label className="max-md:text-[11px]">{t("Rivestimento esterno vasca")}</Label>
            <Select
              value={value.finiture.rivestimento_esterno ?? NON_SPECIFICATO}
              onValueChange={(v) => setFiniture("rivestimento_esterno", v === NON_SPECIFICATO ? undefined : v as RivestimentoEsternoPiscina)}
              disabled={disabled}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NON_SPECIFICATO}>{t("Non specificato")}</SelectItem>
                {RIVESTIMENTI_ESTERNI_PISCINA.map((item) => <SelectItem key={item} value={item}>{t(RIVESTIMENTI_ESTERNI_LABEL[item])}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </section>
      </>}

      {mostra("finiture") && <>
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:grid-cols-2 max-md:gap-2">
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Rivestimento interno")}</Label>
          <Select value={value.finiture.rivestimento_interno} onValueChange={(v) => setFiniture("rivestimento_interno", v as RivestimentoInternoPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(RIVESTIMENTI, value.finiture.rivestimento_interno))}</SelectValue></SelectTrigger>
            <SelectContent>{RIVESTIMENTI.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="rivestimento" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Colore acqua percepito")}</Label>
          <Select value={value.piscina.colore_acqua} onValueChange={(v) => setPiscina("colore_acqua", v as ColoreAcquaPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(ACQUA, value.piscina.colore_acqua))}</SelectValue></SelectTrigger>
            <SelectContent>{ACQUA.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="colore_acqua" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Bordo piscina / coping")}</Label>
          <Select value={value.finiture.coping} onValueChange={(v) => setFiniture("coping", v as TipoCopingPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(COPING, value.finiture.coping))}</SelectValue></SelectTrigger>
            <SelectContent>{COPING.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="coping" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Area perimetrale")}</Label>
          <Select value={value.finiture.area_perimetrale} onValueChange={(v) => setFiniture("area_perimetrale", v as AreaPerimetralePiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(AREE, value.finiture.area_perimetrale))}</SelectValue></SelectTrigger>
            <SelectContent>{AREE.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="area_perimetrale" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
      </section>
      </>}

      {avvisi.length > 0 && (mostra("vasca") || mostra("finiture") || mostra("riepilogo")) && (
        <div role="status" className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200 space-y-1 max-md:text-[13px]">
          {avvisi.map((avviso) => <p key={avviso}>{avviso}</p>)}
        </div>
      )}

      {mostra("extra") && <>
      {/* Telefono: accesso, luci, arredo e note tecniche hanno già valori sensati: riga chiusa. */}
      <DettagliTelefono titolo={t("Accesso, luci e arredo")} aperto={!!sezione}>
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:grid-cols-2 max-md:gap-2">
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Accesso vasca")}</Label>
          <Select value={value.comfort.accesso} onValueChange={(v) => setComfort("accesso", v as SistemaAccessoPiscina)} disabled={disabled}>
            <SelectTrigger><SelectValue>{t(etichetta(ACCESSI, value.comfort.accesso))}</SelectValue></SelectTrigger>
            <SelectContent>{ACCESSI.map((item) => <SelectItem key={item.value} value={item.value}><OpzioneConFoto dimensione="accesso" valore={item.value} label={t(item.label)} /></SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Illuminazione")}</Label>
          <Select value={value.comfort.illuminazione} onValueChange={(v) => setComfort("illuminazione", v as ConfigurazionePiscine["comfort"]["illuminazione"])} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="nessuna">{t("Nessuna")}</SelectItem>
              <SelectItem value="subacquea_soft">{t("Subacquea soft")}</SelectItem>
              <SelectItem value="perimetrale_calda">{t("Perimetrale calda")}</SelectItem>
              <SelectItem value="subacquea_e_perimetrale">{t("Subacquea + perimetrale")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Arredo circostante")}</Label>
          <Select value={value.comfort.arredo} onValueChange={(v) => setComfort("arredo", v as ConfigurazionePiscine["comfort"]["arredo"])} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="mantieni">{t("Mantieni esistente")}</SelectItem>
              <SelectItem value="aggiungi_minimo">{t("Aggiungi minimo")}</SelectItem>
              <SelectItem value="rimuovi_superfluo">{t("Rimuovi superfluo")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="max-md:text-[11px]">{t("Note tecniche")}</Label>
          <Input value={value.inserimento.interferenze_note ?? ""} onChange={(e) => setInserimento("interferenze_note", e.target.value)} placeholder={t("Es. non toccare ulivo a sinistra")} disabled={disabled} className="max-md:placeholder:text-[13px]" />
        </div>
      </section>
      </DettagliTelefono>

      <section className="space-y-3">
        <Label className="text-sm font-semibold max-md:text-[13px]">{t("Accessori")}</Label>
        {/* Card con la foto che il motore allega (40 px); senza foto resta il solo nome. */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ACCESSORI.map((item) => {
            const selected = value.comfort.accessori.includes(item.value);
            const foto = fotoOpzionePiscina("accessori", item.value);
            return (
              <button
                type="button"
                key={item.value}
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => toggleAccessorio(item.value)}
                className={`flex min-h-[52px] items-center gap-2 rounded-lg border p-1.5 text-left text-xs font-medium leading-tight transition-colors max-md:text-[13px] ${selected ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "hover:border-primary/60"}`}
              >
                {foto && <MiniaturaPiscina foto={foto} alt={t(item.label)} />}
                <span className="min-w-0">{t(item.label)}</span>
              </button>
            );
          })}
        </div>
      </section>
      </>}

      {mostra("riepilogo") && <>
      <section className="space-y-2">
        <Label className="max-md:text-[13px] max-md:font-semibold">{t("Note aggiuntive")}</Label>
        <Textarea
          value={value.note_libere ?? ""}
          onChange={(e) => set("note_libere", e.target.value)}
          placeholder={t("Es. acqua molto naturale, non alterare siepe, lascia libero il passaggio verso il patio")}
          disabled={disabled}
          rows={3}
          className="max-md:placeholder:text-[13px]"
        />
      </section>
      </>}

    </div>
  );
}
