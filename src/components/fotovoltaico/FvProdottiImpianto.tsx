/**
 * I tre prodotti dell'impianto, uno per riga: pannelli, inverter, batteria.
 *
 * Prima c'erano due riquadri scollegati: due cursori da trascinare a sinistra e tre menu senza ricerca né
 * prezzi a destra. Il cursore dell'accumulo aggiungeva 800 € per ogni kWh senza dirlo a nessuno, e di
 * inverter e batterie se ne poteva mettere uno solo.
 */
import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BatteryCharging, Check, ChevronsUpDown, Cpu, Minus, PanelTop, Plus, X } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  type ArticoloFv, capacitaBatterieFv, completaArticoloFv, type DettaglioComponenteFv, EURO_PER_KWH_ACCUMULO_GENERICO,
  quantitaComponenteFv, WATT_PANNELLO_SENZA_DATI,
} from "@/lib/fotovoltaico/componentiConfigurazione";
import { suggerimentoPannelliFv } from "@/lib/fotovoltaico/suggerimentoPannelli";
import { FvCard } from "@/lib/fotovoltaico/wizardUI";
import { formatDecimalIT, parseDecimalIT } from "@/lib/parseDecimalIT";
import { formattaEuro } from "@/lib/preventivatore/anteprima";
import { cn } from "@/lib/utils";
import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";

type Tipo = "pannello" | "inverter" | "accumulo";
type Aggiorna = <K extends keyof WizardData>(k: K, v: WizardData[K]) => void;

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numero = (n: number, decimali = 2) => n.toLocaleString(intlCampo(), { maximumFractionDigits: decimali });

/** La caratteristica che conta: W del pannello, kW dell'inverter, kWh della batteria. */
function misura(tipo: Tipo, a: ArticoloFv): string | null {
  const v = num(tipo === "pannello" ? a.potenza_w : tipo === "inverter" ? a.potenza_kw : a.capacita_kwh);
  return v > 0 ? `${numero(v)} ${tipo === "pannello" ? "W" : tipo === "inverter" ? "kW" : "kWh"}` : null;
}

function SceltaProdotto({ tipo, articoli, scelto, segnaposto, disabled, onScegli }: {
  tipo: Tipo; articoli: ArticoloFv[]; scelto?: ArticoloFv; segnaposto: string; disabled: boolean; onScegli: (a: ArticoloFv) => void;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const dati = scelto && [scelto.marca_fv ?? scelto.marca, misura(tipo, scelto)].filter(Boolean).join(" · ");
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-haspopup="listbox"
          className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-left hover:border-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-60">
          <span className="min-w-0 flex-1">
            {scelto
              ? <>
                <span className="line-clamp-2 break-words text-sm font-semibold leading-tight text-slate-900">{String(scelto.descrizione ?? "")}</span>
                {dati && <span className="mt-0.5 block text-xs text-slate-500">{dati}</span>}
              </>
              : <span className="text-sm text-slate-500">{segnaposto}</span>}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(30rem,calc(100vw-2rem))] p-0">
        <Command>
          <CommandInput placeholder={t("Cerca per nome, marca o codice")} />
          <CommandList>
            <CommandEmpty>
              {articoli.length ? t("Nessun risultato") : t("Nel listino non c'è ancora nessun prodotto di questo tipo.")}
              <Link to="/azienda/marketing/fotovoltaico/componenti" className="mt-2 block text-sm font-semibold text-orange-700 underline">
                {t("Apri il listino del fotovoltaico")}
              </Link>
            </CommandEmpty>
            <CommandGroup>
              {articoli.map((a) => (
                <CommandItem key={String(a.id)}
                  value={[a.descrizione, a.marca_fv, a.marca, a.modello_fv, a.codice, misura(tipo, a), a.id].filter(Boolean).join(" ")}
                  onSelect={() => { onScegli(a); setAperto(false); }} className="gap-2">
                  <Check className={cn("h-4 w-4 shrink-0 text-emerald-600", a.id !== scelto?.id && "opacity-0")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium">{String(a.descrizione ?? "")}</span>
                    <span className="block text-xs text-slate-500">
                      {[a.marca_fv ?? a.marca, misura(tipo, a)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-sm font-semibold tabular-nums", !(num(a.prezzo_vendita) > 0) && "text-xs font-medium text-orange-700")}>
                    {num(a.prezzo_vendita) > 0 ? formattaEuro(num(a.prezzo_vendita), 2) : t("Senza prezzo")}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function Quantita({ id, etichetta, valore, disabled, onChange }: {
  id?: string; etichetta: string; valore: number; disabled: boolean; onChange: (n: number) => void;
}) {
  const t = useT();
  const bottone = "grid h-10 w-10 shrink-0 place-items-center text-slate-600 hover:bg-orange-50 hover:text-orange-700 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent";
  return (
    <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-orange-400">
      <button type="button" className={bottone} aria-label={`${t("Diminuisci")} · ${etichetta}`} disabled={disabled || valore <= 1} onClick={() => onChange(valore - 1)}>
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input id={id} type="number" inputMode="numeric" min={1} step={1} aria-label={etichetta} disabled={disabled}
        value={valore || ""}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(Math.min(9999, Math.max(0, Math.trunc(Number(e.target.value) || 0))))}
        onBlur={() => { if (valore < 1) onChange(1); }}
        className="h-10 w-14 border-x border-slate-200 bg-transparent text-center text-base font-bold tabular-nums text-slate-900 outline-none [appearance:textfield] disabled:text-slate-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
      <button type="button" className={bottone} aria-label={`${t("Aumenta")} · ${etichetta}`} disabled={disabled} onClick={() => onChange(valore + 1)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Un numero col formato italiano: si scrive libero e si legge uscendo dal campo. */
function CampoNumero({ etichetta, valore, disabled, onSalva, className }: {
  etichetta: string; valore: number; disabled: boolean; onSalva: (n: number) => boolean | void; className?: string;
}) {
  const scritto = valore > 0 ? formatDecimalIT(valore) : "";
  return (
    <Input key={scritto} aria-label={etichetta} inputMode="decimal" defaultValue={scritto} placeholder="0,00" disabled={disabled}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={(e) => {
        const n = Math.max(0, parseDecimalIT(e.target.value));
        const preso = n === valore || onSalva(n) !== false;
        e.target.value = preso && n > 0 ? formatDecimalIT(n) : scritto;
      }}
      className={cn("h-10 bg-white text-right tabular-nums", className)} />
  );
}

const GRIGLIA = "xl:grid xl:grid-cols-[minmax(0,1fr)_8.75rem_7.5rem_6.5rem] xl:items-center xl:gap-3";

export function FvProdottiImpianto({ data, update, pannelli, inverter, accumuli, disabled, legatoAlDisegno, puoScendereSottoListino }: {
  data: WizardData;
  update: Aggiorna;
  pannelli: ArticoloFv[];
  inverter: ArticoloFv[];
  accumuli: ArticoloFv[];
  disabled: boolean;
  /** Col tetto disegnato i pannelli si contano nel disegno. */
  legatoAlDisegno: boolean;
  /** Chi non approva gli sconti non scende sotto il listino da qui: c'è lo sconto, con le sue regole. */
  puoScendereSottoListino: boolean;
}) {
  const t = useT();
  const [sottoListino, setSottoListino] = useState<string | null>(null);
  const dettagli = data.dettagli_componenti ?? {};
  const cerca = (elenco: ArticoloFv[], id: string | null) => {
    const a = id ? elenco.find((x) => x.id === id) : undefined;
    return a && completaArticoloFv(a, dettagli);
  };
  const pannello = cerca(pannelli, data.pannello_id);
  const inv = cerca(inverter, data.inverter_id);
  const batteria = cerca(accumuli, data.accumulo_id);

  const watt = num(pannello?.potenza_w) || WATT_PANNELLO_SENZA_DATI;
  const potenza = (moduli: number, w: number) => Math.round((moduli * w) / 10) / 100;
  const cambiaPannelli = (moduli: number) => {
    update("numero_pannelli_scelti", moduli);
    update("potenza_kwp", potenza(moduli, watt));
  };
  const scrivi = (id: string, patch: DettaglioComponenteFv) => {
    const nuovi = { ...dettagli, [id]: { ...dettagli[id], ...patch } };
    update("dettagli_componenti", nuovi);
    return nuovi;
  };
  const togliBatteria = () => {
    update("accumulo_id", null);
    update("con_accumulo", false);
    update("capacita_accumulo_kwh", 0);
  };
  const scriviPrezzo = (a: ArticoloFv, prezzo: number) => {
    const id = String(a.id), listino = num(a.prezzo_listino ?? a.prezzo_vendita);
    const vietato = !puoScendereSottoListino && listino > 0 && prezzo > 0 && prezzo < listino;
    setSottoListino(vietato ? id : null);
    if (vietato) return false;
    // Lo stesso prezzo del listino, o il campo svuotato, vuol dire «quello del listino».
    scrivi(id, { prezzo: prezzo > 0 && prezzo !== listino ? prezzo : undefined });
  };

  const nInverter = quantitaComponenteFv(dettagli, data.inverter_id);
  const nBatterie = quantitaComponenteFv(dettagli, data.accumulo_id);
  const kwhTotali = data.con_accumulo ? data.capacita_accumulo_kwh : 0;
  // Bozze di prima e kit tolti: una capacità senza modello, col prezzo stimato.
  const batteriaStimata = data.con_accumulo && !batteria && kwhTotali > 0;
  const prezzoStimato = batteriaStimata ? kwhTotali * EURO_PER_KWH_ACCUMULO_GENERICO : 0;
  const totale = (a: ArticoloFv | undefined, n: number) => (a ? num(a.prezzo_vendita) * n : 0);
  const totaleProdotti = totale(pannello, data.numero_pannelli_scelti) + totale(inv, nInverter) + totale(batteria, nBatterie) + prezzoStimato;

  const consiglio = suggerimentoPannelliFv(data, pannello ? [pannello] : []).quantita;
  const capienza = num(data.numero_pannelli_max);
  const kwInverter = num(inv?.potenza_kw) * nInverter;
  const consumoGiorno = num(data.consumo_annuo_kwh) / 365;

  const avviso = (testo: ReactNode, chiave?: string) => (
    <p key={chiave} role="status" className="flex items-start gap-1.5 text-xs text-orange-800">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="min-w-0">{testo}</span>
    </p>
  );
  const collegamento = "font-semibold text-orange-700 underline underline-offset-2 disabled:no-underline disabled:opacity-60";

  const riga = (r: {
    tipo: Tipo; icona: ReactNode; titolo: string; scelta: ReactNode; articolo?: ArticoloFv; quantita: ReactNode; pezzi: number;
    totale?: number; togli?: () => void; sotto?: ReactNode;
  }) => {
    const a = r.articolo, listino = num(a?.prezzo_listino);
    return (
      <li key={r.tipo} className="py-3 first:pt-0 last:pb-0" aria-label={r.titolo}>
        <div className={GRIGLIA}>
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              {r.icona}{r.titolo}
              {r.togli && !disabled && (
                <button type="button" onClick={r.togli} aria-label={`${t("Togli")} · ${r.titolo}`}
                  className="-my-1 ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-medium text-slate-500 hover:bg-red-50 hover:text-red-700">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />{t("Togli")}
                </button>
              )}
            </div>
            {r.scelta}
          </div>
          {(a || r.tipo === "pannello" || !!r.totale) && (
            <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2 xl:contents">
              <div className="xl:self-end">{r.quantita}</div>
              <div className="min-w-[6.5rem] max-w-[10rem] flex-1 xl:max-w-none xl:self-end">
                {a && <CampoNumero etichetta={`${t("Prezzo unitario")} · ${r.titolo}`} valore={num(a.prezzo_vendita)} disabled={disabled}
                  className={cn(!(num(a.prezzo_vendita) > 0) && "border-orange-400 bg-orange-50")} onSalva={(n) => scriviPrezzo(a, n)} />}
              </div>
              <p className="ml-auto flex h-10 items-center justify-end text-sm font-bold tabular-nums text-slate-900 xl:self-end">
                {(r.totale ?? totale(a, r.pezzi)) > 0 ? formattaEuro(r.totale ?? totale(a, r.pezzi), 2) : "—"}
              </p>
            </div>
          )}
        </div>
        <div className="mt-1.5 space-y-1 text-xs text-slate-600 empty:hidden">
          {a && listino > 0 && listino !== num(a.prezzo_vendita) && (
            <p>
              {t("Nel listino costa {prezzo}.", { prezzo: formattaEuro(listino, 2) })}{" "}
              <button type="button" disabled={disabled} className={collegamento} onClick={() => scriviPrezzo(a, 0)}>{t("Rimetti quello")}</button>
            </p>
          )}
          {a && !(num(a.prezzo_vendita) > 0) && avviso(t("Nel listino manca il prezzo: scrivilo qui, vale solo per questo preventivo."))}
          {a && sottoListino === a.id && avviso(t("Per scendere sotto il listino usa lo sconto nella fase Finanza."))}
          {r.sotto}
        </div>
      </li>
    );
  };

  /** Il dato tecnico che nel listino manca: si scrive qui, vale per questo preventivo. */
  const datoMancante = (testo: string, etichetta: string, unita: string, valore: number, salva: (n: number) => void) => (
    <div className="flex flex-wrap items-center gap-2">
      {avviso(testo)}
      <span className="inline-flex items-center gap-1.5">
        <CampoNumero etichetta={etichetta} valore={valore} disabled={disabled} onSalva={salva} className="h-9 w-24" /> {unita}
      </span>
    </div>
  );
  const nelListino = (elenco: ArticoloFv[], id: string | null) => {
    const a = id ? elenco.find((x) => x.id === id) : undefined;
    return a && completaArticoloFv(a);
  };
  const wattMancanti = !!pannello && (!(num(pannello.potenza_w) > 0) || num(dettagli[String(pannello.id)]?.watt) > 0);
  const kwhMancanti = !!batteria && (!(num(batteria.capacita_kwh) > 0) || num(dettagli[String(batteria.id)]?.kwh) > 0);

  return (
    <FvCard title={t("Pannelli, inverter e batteria")} action={<span className="font-medium text-slate-500">{t("Prezzi IVA esclusa")}</span>}>
      <div className={cn("hidden border-b border-slate-200 pb-2 text-xs font-semibold text-slate-500", GRIGLIA)} aria-hidden="true">
        <span>{t("Prodotto")}</span><span className="text-center">{t("Quantità")}</span><span className="text-right">{t("Prezzo unitario")}</span><span className="text-right">{t("Totale")}</span>
      </div>
      <ul className="divide-y divide-slate-100 xl:pt-3">
        {riga({
          tipo: "pannello", icona: <PanelTop className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />, titolo: t("Pannelli"),
          articolo: pannello, pezzi: data.numero_pannelli_scelti,
          scelta: <SceltaProdotto tipo="pannello" articoli={pannelli} scelto={pannello} segnaposto={t("Scegli il pannello")} disabled={disabled}
            onScegli={(a) => {
              const nuovo = completaArticoloFv(a, dettagli);
              update("pannello_id", String(a.id));
              update("potenza_kwp", potenza(data.numero_pannelli_scelti, num(nuovo.potenza_w) || WATT_PANNELLO_SENZA_DATI));
            }} />,
          quantita: <Quantita id="fv-numero-pannelli" etichetta={t("Numero pannelli")} valore={data.numero_pannelli_scelti}
            disabled={disabled || legatoAlDisegno} onChange={cambiaPannelli} />,
          sotto: <>
            {wattMancanti && pannello && datoMancante(
              t("Nel listino manca la potenza del pannello: senza, il calcolo usa {watt} W.", { watt: String(WATT_PANNELLO_SENZA_DATI) }),
              t("Potenza di un pannello in watt"), "W", num(dettagli[String(pannello.id)]?.watt),
              (n) => { scrivi(String(pannello.id), { watt: n || undefined }); update("potenza_kwp", potenza(data.numero_pannelli_scelti, n || WATT_PANNELLO_SENZA_DATI)); })}
            {legatoAlDisegno
              ? <p>{t("Quantità collegata al disegno: aggiungi o rimuovi i pannelli nella tavola.")}</p>
              : <>
                {consiglio != null && consiglio <= 2000 && consiglio !== data.numero_pannelli_scelti && (
                  <p>
                    {t("Per coprire i consumi di un anno ne servono circa {quantita}.", { quantita: numero(consiglio, 0) })}{" "}
                    {!disabled && <button type="button" className={collegamento} onClick={() => cambiaPannelli(consiglio)}>{t("Usa {quantita} pannelli", { quantita: numero(consiglio, 0) })}</button>}
                  </p>
                )}
                {!(capienza > 0)
                  ? <p>{t("Capienza del tetto da verificare sul posto.")}</p>
                  : (data.numero_pannelli_scelti > capienza
                  ? avviso(t("Capienza indicata: {numero_pannelli_max} pannelli. Da confermare sul posto.", { numero_pannelli_max: numero(capienza, 0) }))
                  : <p>{t("Capienza indicata: {numero_pannelli_max} pannelli. Da confermare sul posto.", { numero_pannelli_max: numero(capienza, 0) })}</p>)}
              </>}
          </>,
        })}
        {riga({
          tipo: "inverter", icona: <Cpu className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />, titolo: t("Inverter"),
          articolo: inv, pezzi: nInverter,
          scelta: <SceltaProdotto tipo="inverter" articoli={inverter} scelto={inv} segnaposto={t("Scegli l'inverter")} disabled={disabled}
            onScegli={(a) => update("inverter_id", String(a.id))} />,
          quantita: <Quantita etichetta={t("Numero inverter")} valore={nInverter} disabled={disabled}
            onChange={(n) => { if (inv) scrivi(String(inv.id), { quantita: Math.max(1, n) }); }} />,
          sotto: inv && (kwInverter > 0
            ? data.potenza_kwp > kwInverter * 1.5 && avviso(t("Inverter piccolo per questi pannelli: {kw} kW per {kwp} kWp. Verifica la scheda tecnica.", { kw: numero(kwInverter), kwp: numero(data.potenza_kwp) }))
            : avviso(t("Nel listino manca la potenza dell'inverter: verifica la scheda tecnica."))),
        })}
        {riga({
          tipo: "accumulo", icona: <BatteryCharging className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />, titolo: t("Batteria (facoltativa)"),
          articolo: batteria, pezzi: nBatterie, totale: batteriaStimata ? prezzoStimato : undefined, togli: batteria || data.con_accumulo ? togliBatteria : undefined,
          scelta: <SceltaProdotto tipo="accumulo" articoli={accumuli} scelto={batteria}
            segnaposto={batteriaStimata ? t("Scegli il modello da {kwh} kWh", { kwh: numero(kwhTotali) }) : t("Nessuna batteria · scegli se serve")} disabled={disabled}
            onScegli={(a) => {
              update("accumulo_id", String(a.id));
              update("con_accumulo", true);
              update("capacita_accumulo_kwh", capacitaBatterieFv(a, dettagli));
            }} />,
          quantita: batteria && <Quantita etichetta={t("Numero batterie")} valore={nBatterie} disabled={disabled}
            onChange={(n) => {
              const pezzi = Math.max(1, n), nuovi = scrivi(String(batteria.id), { quantita: pezzi });
              update("capacita_accumulo_kwh", capacitaBatterieFv(batteria, nuovi) || Math.round((kwhTotali / nBatterie) * pezzi * 100) / 100);
            }} />,
          sotto: <>
            {batteriaStimata && avviso(t("Prezzo stimato, non del tuo listino: {prezzo}. Scegli un modello per mettere il tuo.", { prezzo: formattaEuro(prezzoStimato, 2) }))}
            {kwhMancanti && batteria && datoMancante(
              t("Nel listino manca la capacità della batteria: scrivila qui."), t("Capacità di una batteria in kWh"), "kWh", num(dettagli[String(batteria.id)]?.kwh),
              (n) => { const nuovi = scrivi(String(batteria.id), { kwh: n || undefined }); update("capacita_accumulo_kwh", capacitaBatterieFv(nelListino(accumuli, data.accumulo_id), nuovi)); })}
            {!data.con_accumulo && consumoGiorno > 0 && accumuli.length > 0 && (
              <p>{t("Indicazione dai consumi: circa {kwh} kWh, metà di quello che il cliente usa in un giorno.", { kwh: numero(consumoGiorno / 2, 0) })}</p>
            )}
          </>,
        })}
      </ul>
      <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
        <div className="flex items-baseline gap-1.5"><dt className="text-slate-600">{t("Potenza")}</dt><dd className="font-bold tabular-nums text-slate-900">{numero(data.potenza_kwp)} kWp</dd></div>
        <div className="flex items-baseline gap-1.5"><dt className="text-slate-600">{t("Accumulo")}</dt><dd className="font-bold tabular-nums text-slate-900">{kwhTotali > 0 ? `${numero(kwhTotali)} kWh` : "—"}</dd></div>
        <div className="flex items-baseline gap-1.5 sm:ml-auto"><dt className="text-slate-600">{t("Totale prodotti")}</dt><dd className="text-base font-extrabold tabular-nums text-orange-700">{formattaEuro(totaleProdotti, 2)}</dd></div>
      </dl>
    </FvCard>
  );
}
