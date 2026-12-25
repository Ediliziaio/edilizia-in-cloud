import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, AlertTriangle, ChevronDown } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectGroup, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { contiDellAzienda, contoDellIban, nomeConto } from "@/lib/fatturazione/contiAzienda";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CalendarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { format, parseISO, addDays, differenceInCalendarDays, isMatch } from "date-fns";
import { METODI_PAGAMENTO_SDI } from "@/types/fatturazione";
import { numeriIlleggibili, numeroDelCampo } from "@/lib/fatturazione/numeriIlleggibili";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { IbanAddebitoCliente } from "@/components/fatturazione/IbanAddebitoCliente";
import { eAddebitoSulCliente } from "@/lib/fatturazione/addebitoCliente";
import type { ScadenzaPagamento } from "@/types/fatturazione";
import type { Action, EditorState } from "./useEditorState";
import { scadenze30_30_40, dataScadenzaDaGiorni } from "@/lib/fatturazione/scadenzeFattura";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<Action>;
  disabled?: boolean;
}

const PAYMENT_GROUPS = {
  Bancari: ["MP05", "MP12", "MP09", "MP10", "MP11", "MP19", "MP20", "MP21", "MP16"],
  Contanti: ["MP01", "MP02", "MP03"],
  Elettronici: ["MP08", "MP23"],
  Altri: ["MP04", "MP06", "MP07", "MP13", "MP14", "MP15", "MP17", "MP18", "MP22"],
};

const PRESET_DAYS: { label: string; days: number[] }[] = [
  { label: "30gg", days: [30] },
  { label: "60gg", days: [60] },
  { label: "30/60", days: [30, 60] },
  { label: "60/90", days: [60, 90] },
  { label: "30/60/90", days: [30, 60, 90] },
];

// IBAN italiano: IT + 2 cifre di controllo + CIN (lettera) + ABI (5 cifre) + CAB (5 cifre) +
// numero di conto (12 caratteri, anche con lettere: alcune banche e Poste li usano).
// Prima il conto doveva essere tutto numerico e un IBAN valido veniva segnato errato.
function validateIBAN(iban: string): boolean {
  return /^IT\d{2}[A-Z]\d{10}[A-Z0-9]{12}$/.test(pulisciIban(iban));
}

/** Senza spazi, tabulazioni e a capo (si incollano dall'home banking), in maiuscolo. */
const pulisciIban = (v: string): string => String(v ?? "").replace(/\s+/g, "").toUpperCase();

function GiorniScadenza({ base, data, numero, disabled, cambia }: {
  base: string; data: string; numero: number; disabled?: boolean; cambia: (data: string) => void;
}) {
  const t = useT();
  const calcolati = typeof base === "string" && typeof data === "string" && isMatch(base, "yyyy-MM-dd") && isMatch(data, "yyyy-MM-dd")
    ? String(differenceInCalendarDays(parseISO(data), parseISO(base))) : "";
  const fonte = `${base}|${data}`;
  const [bozza, setBozza] = useState<{ fonte: string; valore: string } | null>(null);
  const giorni = bozza?.fonte === fonte ? bozza.valore : calcolati;
  return <Input type="number" min="0" max="3650" step="1" value={giorni}
    disabled={disabled} className="h-8 w-20 text-xs" placeholder={t("Giorni")}
    aria-label={t("Giorni dalla fattura per la rata {numero}", { numero })}
    title={t("Giorni dalla data fattura")}
    onChange={e => {
      const valore = e.target.value;
      setBozza({ fonte, valore });
      const nuovaData = valore.trim() ? dataScadenzaDaGiorni(base, Number(valore)) : null;
      if (nuovaData) cambia(nuovaData);
    }}
    onBlur={() => setBozza(null)} />;
}

export function EditorPagamentoSection({ state, dispatch, disabled }: Props) {
  const t = useT();
  const { data: azienda } = useAnagraficaAzienda();
  const scadenze = state.scadenze_pagamento ?? [];
  // Il menu mostra «Bonifico» quando il metodo non è scelto: i «Dettagli bancari» devono
  // comparire anche allora. Prima, con il metodo vuoto (tutte le bozze nuove), non c'era
  // modo di inserire l'IBAN e Fabio (Renova) non lo trovava.
  const pagamentoDdtDaDefinire = (state.righe || []).some(r => r.origine_ddt_id) && !state.metodo_pagamento_codice;
  const metodoEffettivo = pagamentoDdtDaDefinire ? "" : state.metodo_pagamento_codice ?? "MP05";
  const isBonifico = metodoEffettivo === "MP05";
  // RiBa, RID, SDD, domiciliazioni: l'importo è addebitato sul conto del CLIENTE, e l'IBAN che
  // serve è il suo. Fino al 02/12/2026 scegliendo «MP12 – RIBA» il campo IBAN spariva del tutto.
  const addebito = eAddebitoSulCliente(metodoEffettivo);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Bozza nuova: metodo e coordinate bancarie dell'azienda (Impostazioni → Pagamenti) già
  // compilati, una volta sola. Prima la fattura nasceva senza metodo e senza IBAN anche se
  // l'azienda li aveva impostati, e l'IBAN non finiva nell'XML.
  const precompilato = useRef(false);
  useEffect(() => {
    if (precompilato.current || disabled || !azienda || !state._initialized || state.stato !== "bozza" || pagamentoDdtDaDefinire) return;
    precompilato.current = true;
    const campi: Record<string, unknown> = {};
    if (!state.metodo_pagamento_codice) campi.metodo_pagamento_codice = (azienda as { metodo_pagamento_default?: string | null }).metodo_pagamento_default || "MP05";
    const metodo = String(campi.metodo_pagamento_codice ?? state.metodo_pagamento_codice ?? "MP05");
    if (metodo === "MP05" && !state.iban_pagamento && azienda.iban_principale) {
      campi.iban_pagamento = pulisciIban(azienda.iban_principale);
      if (azienda.bic_swift) campi.bic_pagamento = String(azienda.bic_swift).trim();
      if (azienda.nome_banca) campi.nome_banca = String(azienda.nome_banca).trim();
      campi.intestatario_conto = String(azienda.intestatario_conto ?? azienda.ragione_sociale ?? "").trim();
    }
    if (Object.keys(campi).length > 0) dispatch({ type: "SET_PAGAMENTO", fields: campi });
  }, [azienda, state._initialized, state.stato, state.metodo_pagamento_codice, state.iban_pagamento, disabled, dispatch, pagamentoDdtDaDefinire]);

  function setField(field: string, value: unknown) {
    dispatch({ type: "SET_PAGAMENTO", fields: { [field]: value } });
  }

  // I conti dell'azienda fra cui scegliere: il principale e gli altri scritti in Impostazioni
  // (19/11/2026). Prima l'unico modo di usare un'altra banca era riscrivere l'IBAN a mano.
  const conti = contiDellAzienda(azienda as Parameters<typeof contiDellAzienda>[0]);
  const contoScelto = contoDellIban(conti, state.iban_pagamento);
  function scegliConto(iban: string) {
    const c = contoDellIban(conti, iban);
    if (!c) return;
    dispatch({
      type: "SET_PAGAMENTO",
      fields: {
        iban_pagamento: c.iban,
        bic_pagamento: String(c.bic ?? "").trim(),
        nome_banca: String(c.banca ?? c.nome ?? "").trim(),
      },
    });
  }

  function cambiaMetodo(value: string) {
    const metodo = value as ScadenzaPagamento["metodo_pagamento"];
    const versoBonifico = addebito && metodo === "MP05";
    const esceDaAddebito = addebito && !eAddebitoSulCliente(metodo);
    // Una vecchia fattura RiBa poteva conservare il debitore nei campi di
    // accredito. Per un nuovo bonifico usiamo un conto aziendale riconosciuto.
    const conto = esceDaAddebito
      ? (versoBonifico ? contoScelto ?? conti[0] : undefined)
      : undefined;
    dispatch({
      type: "SET_METODO_PAGAMENTO",
      metodo,
      conto: esceDaAddebito ? {
        iban_pagamento: conto?.iban ?? "",
        bic_pagamento: conto?.bic ?? "",
        nome_banca: conto?.banca ?? "",
        intestatario_conto: conto ? azienda?.intestatario_conto ?? azienda?.ragione_sociale ?? "" : "",
      } : undefined,
    });
  }

  function autoFillBanca() {
    if (azienda) {
      dispatch({
        type: "SET_PAGAMENTO",
        fields: {
          iban_pagamento: pulisciIban(azienda.iban_principale ?? ""),
          bic_pagamento: String(azienda.bic_swift ?? "").trim(),
          nome_banca: String(azienda.nome_banca ?? "").trim(),
          intestatario_conto: String(azienda.intestatario_conto ?? azienda.ragione_sociale ?? "").trim(),
        },
      });
    }
  }

  function applyPreset(days: number[]) {
    const baseDate = state.data_emissione ? parseISO(state.data_emissione) : new Date();
    const totale = state.totale_da_pagare ?? 0;
    const importoPerRata = Math.round((totale / days.length) * 100) / 100;

    const newScadenze: ScadenzaPagamento[] = days.map((d, i) => ({
      numero_rata: i + 1,
      data_scadenza: format(addDays(baseDate, d), "yyyy-MM-dd"),
      importo: i === days.length - 1
        ? Math.round((totale - importoPerRata * (days.length - 1)) * 100) / 100
        : importoPerRata,
      metodo_pagamento: (state.metodo_pagamento_codice ?? "MP05") as ScadenzaPagamento["metodo_pagamento"],
      pagato: false,
    }));
    dispatch({ type: "SET_SCADENZE", scadenze: newScadenze });
  }

  function addScadenza() {
    const baseDate = state.data_emissione ? parseISO(state.data_emissione) : new Date();
    dispatch({
      type: "ADD_SCADENZA",
      scadenza: {
        numero_rata: scadenze.length + 1,
        data_scadenza: format(addDays(baseDate, 30), "yyyy-MM-dd"),
        importo: Math.max(0, Math.round(((state.totale_da_pagare ?? 0) - scadenze.reduce((s, r) => s + (r.importo || 0), 0)) * 100) / 100),
        metodo_pagamento: (state.metodo_pagamento_codice ?? "MP05") as ScadenzaPagamento["metodo_pagamento"],
        pagato: false,
      },
    });
  }

  function distribuisciAutomaticamente() {
    const totale = state.totale_da_pagare ?? 0;
    if (scadenze.length === 0) return;
    const cents = Math.round(totale * 100);
    const quota = Math.floor(cents / scadenze.length);
    const resto = cents % scadenze.length;
    const newScadenze = scadenze.map((s, i) => ({
      ...s,
      importo: (quota + (i < resto ? 1 : 0)) / 100,
    }));
    dispatch({ type: "SET_SCADENZE", scadenze: newScadenze });
  }

  const nettoCents = Math.round(Number(state.totale_da_pagare ?? 0) * 100);
  const sumCents = scadenze.reduce((s, sc) => s + Math.round(Number(sc.importo) * 100), 0);
  const rataZero = nettoCents > 0 && scadenze.some(sc => Math.round(Number(sc.importo) * 100) === 0);
  // Con un numero che non si legge il totale è parziale: «Ripartisci in parti uguali» rifarebbe le rate su quello.
  const mismatch = scadenze.length > 0 && !numeriIlleggibili(state).length && (sumCents !== nettoCents || rataZero);
  const ibanValue = state.iban_pagamento ?? "";
  const ibanValid = !ibanValue || validateIBAN(ibanValue);

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <Label className="text-sm font-semibold text-foreground">{t("Metodo di pagamento")}</Label>

      {/* Metodo pagamento */}
      <div className="flex flex-wrap items-center gap-2">
      <Select
        value={metodoEffettivo}
        onValueChange={cambiaMetodo}
        disabled={disabled}
      >
        <SelectTrigger aria-label={t("Metodo di pagamento")} className="h-9 text-sm sm:h-8 sm:w-64 sm:text-xs">
          <SelectValue placeholder={t("Scegli il metodo di pagamento")} />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(PAYMENT_GROUPS).map(([group, codes]) => (
            <SelectGroup key={group}>
              <SelectLabel className="text-[11px] font-semibold">{group}</SelectLabel>
              {codes.map((code) => (
                <SelectItem key={code} value={code} className="text-xs">
                  {code} – {METODI_PAGAMENTO_SDI[code as keyof typeof METODI_PAGAMENTO_SDI]}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>

      {/* Scadenze preset chips */}
      {!disabled && (
        <div className="flex gap-1 flex-wrap">
          {PRESET_DAYS.map((p) => (
            <Button type="button" key={p.label} variant="outline" size="sm" className="h-8 px-2.5 text-xs" disabled={pagamentoDdtDaDefinire} onClick={() => applyPreset(p.days)}>
              {t(p.label)}
            </Button>
          ))}
          <Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" disabled={pagamentoDdtDaDefinire} onClick={() => dispatch({
            type: "SET_SCADENZE",
            scadenze: scadenze30_30_40(
              state.totale_da_pagare ?? 0,
              state.data_emissione ? parseISO(state.data_emissione) : new Date(),
              metodoEffettivo as ScadenzaPagamento["metodo_pagamento"],
            ),
          })}>30% / 30% / 40%</Button>
        </div>
      )}
      </div>
      {pagamentoDdtDaDefinire && <p className="text-xs text-muted-foreground">{t("Scegli il metodo di pagamento. Dai DDT non è stata importata una condizione condivisa.")}</p>}

      {!disabled && state.data_emissione && <p className="text-xs text-muted-foreground">
        {t("Scadenze calcolate dalla data fattura: {data}", { data: format(parseISO(state.data_emissione), "dd/MM/yyyy") })}
      </p>}

      {/* Scadenze rows */}
      {scadenze.length > 0 && (
        <div className="space-y-1">
          {scadenze.map((sc, i) => (
            <div key={sc.numero_rata} className="flex flex-wrap items-center gap-1 text-xs">
              {state.data_emissione && <GiorniScadenza base={state.data_emissione} data={sc.data_scadenza} numero={i + 1} disabled={disabled}
                cambia={data => dispatch({ type: "UPDATE_SCADENZA", index: i, scadenza: { data_scadenza: data } })} />}
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" aria-label={t("Data scadenza rata {numero}", { numero: i + 1 })} variant="outline" className="h-8 w-32 justify-start text-left text-xs font-normal px-2" disabled={disabled}>
                    <CalendarIcon className="mr-0.5 h-3.5 w-3.5" />
                    {isMatch(sc.data_scadenza || "", "yyyy-MM-dd") ? format(parseISO(sc.data_scadenza), "dd/MM/yyyy", { locale: dateFnsCampo() }) : t("Data")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={isMatch(sc.data_scadenza || "", "yyyy-MM-dd") ? parseISO(sc.data_scadenza) : undefined}
                    onSelect={(d) => d && dispatch({ type: "UPDATE_SCADENZA", index: i, scadenza: { data_scadenza: format(d, "yyyy-MM-dd") } })}
                    autoFocus
                    className="p-3 pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
              <div className="w-24">
                <CampoDecimale
                  aria-label={t("Importo rata {numero}", { numero: i + 1 })}
                  value={sc.importo}
                  onCommit={(...letto) => dispatch({ type: "UPDATE_SCADENZA", index: i, scadenza: { importo: numeroDelCampo(...letto) } })}
                  className="h-8 text-xs text-right px-2"
                  disabled={disabled}
                />
              </div>
              {!disabled && (
                <Button type="button" variant="ghost" size="icon" aria-label={t("Rimuovi la scadenza")} className="h-7 w-7" onClick={() => dispatch({ type: "REMOVE_SCADENZA", index: i })}>
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              )}
              <div className="flex w-full items-center gap-2 pb-1 md:w-auto md:min-w-[14rem] md:flex-1 md:pb-0">
                <select className="h-8 min-w-0 flex-1 rounded-md border bg-background px-1 text-xs"
                  aria-label={t("Metodo di pagamento") + " · " + (i + 1)}
                  disabled={disabled} value={sc.metodo_pagamento || metodoEffettivo}
                  onChange={e => dispatch({ type: "UPDATE_SCADENZA", index: i, scadenza: {
                    metodo_pagamento: e.target.value as ScadenzaPagamento["metodo_pagamento"],
                    iban: undefined, istituto_finanziario: undefined,
                  } })}>
                  <option value="" disabled>{t("Scegli il metodo di pagamento")}</option>
                  {Object.entries(METODI_PAGAMENTO_SDI).map(([code, nome]) =>
                    <option key={code} value={code}>{code} – {nome}</option>)}
                </select>
                <label className="flex items-center gap-1">
                  <input type="checkbox" disabled={disabled} checked={sc.anticipo_xml === true}
                    aria-label={t("Anticipo") + " · " + (i + 1)}
                    onChange={e => dispatch({ type: "UPDATE_SCADENZA", index: i, scadenza: { anticipo_xml: e.target.checked } })} />
                  {t("Anticipo")}
                </label>
              </div>
            </div>
          ))}
          {mismatch && (
            <div className="flex items-center gap-1 text-xs text-orange-700 bg-orange-50 dark:text-orange-300 dark:bg-orange-500/10 rounded px-1.5 py-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{rataZero ? t("Rata a zero. Verifica gli importi.") : t("Somma ≠ totale")}</span>
              {!disabled && nettoCents >= scadenze.length && (
                <button type="button" className="ml-auto underline text-xs" onClick={distribuisciAutomaticamente}>{t("Ripartisci in parti uguali")}</button>
              )}
            </div>
          )}
        </div>
      )}

      {!disabled && (
        <Button type="button" variant="ghost" size="sm" className="text-xs h-7 px-2" onClick={addScadenza}>
          <Plus className="h-3.5 w-3.5 mr-0.5" />
          {t("Scadenza")}
        </Button>
      )}

      {/* RiBa, RID, SDD: il conto addebitato è quello del cliente */}
      {addebito && (
        <div className="rounded border bg-muted/30 p-2">
          <IbanAddebitoCliente
            metodo={metodoEffettivo}
            anagraficaId={state.anagrafica_id}
            iban={state.cliente_snapshot?.coordinate_addebito?.iban}
            bic={state.cliente_snapshot?.coordinate_addebito?.bic}
            azienda={azienda}
            precompila={state._precompilaCoordinateAddebito}
            onCambia={(coordinate, automatico) => dispatch({
              type: "SET_COORDINATE_ADDEBITO", clienteId: state.anagrafica_id, coordinate, automatico,
            })}
            disabled={disabled || !state.cliente_snapshot}
          />
        </div>
      )}

      {/* IBAN details (collapsible, only for bonifico) */}
      {isBonifico && (
        <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
          <CollapsibleTrigger asChild>
            <button className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${detailsOpen ? "rotate-180" : ""}`} />
              {t("Dettagli bancari")}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-1.5 pt-1">
            {azienda?.iban_principale && !disabled && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={autoFillBanca}>
                {t("Auto-compila da azienda")}
              </Button>
            )}
            {conti.length > 1 && (
              <div>
                <Label className="text-[11px] text-muted-foreground" htmlFor="conto-fattura">{t("Conto su cui incassare")}</Label>
                <select
                  id="conto-fattura"
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  value={contoScelto?.iban ?? ""}
                  onChange={(e) => scegliConto(e.target.value)}
                  disabled={disabled}
                >
                  {!contoScelto && <option value="">{t("IBAN scritto a mano")}</option>}
                  {conti.map((c) => (
                    <option key={c.iban} value={c.iban}>
                      {nomeConto(c)} · ···{c.ultime}{c.principale ? ` ${t("· principale")}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <Label className="text-[11px] text-muted-foreground">IBAN</Label>
              <Input
                value={ibanValue}
                onChange={(e) => setField("iban_pagamento", pulisciIban(e.target.value))}
                className={cn("h-8 text-xs font-mono", !ibanValid && "border-destructive")}
                placeholder={t("IT60X0542811101...")}
                disabled={disabled}
              />
              {!ibanValid && <p className="mt-0.5 text-[11px] text-destructive">{t("IBAN non valido: 27 caratteri, IT + 2 cifre + lettera + 22 tra cifre e lettere.")}</p>}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <Label className="text-[11px] text-muted-foreground">BIC</Label>
                <Input
                  value={state.bic_pagamento ?? ""}
                  onChange={(e) => setField("bic_pagamento", e.target.value.toUpperCase())}
                  className="h-8 text-xs font-mono"
                  disabled={disabled}
                />
              </div>
              <div>
                <Label className="text-[11px] text-muted-foreground">{t("Banca")}</Label>
                <Input
                  value={state.nome_banca ?? ""}
                  onChange={(e) => setField("nome_banca", e.target.value)}
                  className="h-8 text-xs"
                  disabled={disabled}
                />
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
