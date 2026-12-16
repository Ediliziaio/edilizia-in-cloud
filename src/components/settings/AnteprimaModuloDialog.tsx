import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * «Come viene»: il modulo in anteprima, su dati finti, prima di accenderlo per tutte le squadre.
 * Tre viste, telefono, ufficio e stampa, e la possibilità di cambiare chi compila e quando,
 * perché `chi` e `quando` decidono quali campi si vedono.
 *
 * Non scrive niente: i valori sono finti e restano in questo componente (vedi `anteprimaModulo.ts`).
 */
import { EffettiRapportino } from "./EffettiRapportino";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";
import { ArrivoRapportino } from "@/components/orders/ArrivoRapportino";
import type { ArrivoRapportino as Viaggio } from "@/lib/campo/arrivoRapportino";
import { PRESET_RAPPORTINO, type PresetModulo } from "@/lib/campo/moduliPreset";
import { ProvaComputo } from "./ProvaComputo";
import { acceptanceDaModello } from "../../../supabase/functions/collaudo-commessa/model";
import { useEffect, useId, useMemo, useState } from "react";
import { Eye, Smartphone, FileText, Monitor, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  esempioRapportino, materialeEsempio, FASI_ANTEPRIMA, NOMI_BLOCCHI, campiFuoriDallaStampa, datiFintiModulo, righeAnteprimaPdf, valoriFintiModulo,
} from "@/lib/campo/anteprimaModulo";
import {
  BLOCCHI_STANDARD, campiPerContesto, valoreInTesto, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";

type Vista = "telefono" | "ufficio" | "pdf";
type Ruolo = "operaio" | "capo";
type Momento = "giornaliero" | "fine_lavori";

const scenari = {
  standard: ["Modulo aziendale", esempioRapportino.descrizione],
  ore: ["Solo ore", "Assistenza alla squadra · giornata a ore"],
  computo: ["Computo metrico", "Massetto e posa pavimento al primo piano."],
  fasi: ["Fasi e sottofasi", "Pavimenti · preparazione del fondo e posa."],
  materiali: ["Materiali di magazzino", "Prelievo e utilizzo di collante per la posa."],
  extra: ["Lavori extra", "Ripristino del sottofondo fuori computo, da approvare."],
  serramenti: ["Installazione serramenti", "Montaggio di 4 finestre su misura e regolazione delle ante."],
  assistenza: ["Manutenzione e assistenza", "Sostituzione della guarnizione e verifica della tenuta."],
  trasporto: ["Trasporto", "Consegna dal deposito al cantiere."],
  commessa: ["Commessa reale · sola lettura", ""],
};
type Scenario = keyof typeof scenari;
type Parametri = { regole?: RegoleCampo; attivo?: boolean; modelli?: PresetModulo[]; aziendaProva?: string; precedente?: ModuloSchema; evidenza?: string; schema: ModuloSchema; nome?: string; tipo?: "rapportino" | "verbale" };
type Contesto = Parametri & {
  scenario: Scenario; viaggi: Viaggio[]; setViaggi: (valore: Viaggio[]) => void;
  prova: typeof esempioRapportino;
  setProva: (p: typeof esempioRapportino) => void;
  ruolo: Ruolo; momento: Momento; modifiche: Record<string, unknown>; cambia: (k:string,v:unknown)=>void };

function Controlli({ schema }: Parametri) {
  return <ul className="space-y-2 text-sm">{acceptanceDaModello("2027-03-18", schema).checks.map(({label:voce}, i) =>
    <li key={i} className="flex gap-2 border-b pb-2"><span aria-hidden="true">□</span>{voce}</li>)}</ul>;
}

// Identificativi locali compatibili con la validazione dei viaggi di Campo.
const furgoneProva = "00000000-0000-4000-8000-000000000001";
const autocarroProva = "00000000-0000-4000-8000-000000000002";

function Telefono({ viaggi, setViaggi, scenario, aziendaProva, prova, setProva, evidenza, schema, tipo, ruolo, momento, ufficio, modifiche, cambia }: Contesto & { ufficio: boolean }) {
  const t = useT();
  const campi = useMemo(() => tipo === "verbale" ? schema.campi.filter(c => !c.archiviato) : campiPerContesto(schema, { ruolo, momento, subappaltatore: false, soloOre: scenario === "ore" }), [schema, ruolo, momento, tipo, scenario]);
  const soloOre = scenario === "ore";
  const computo = scenario === "computo" || scenario === "commessa" || scenario === "fasi";
  const fasi = schema.blocchi.fasi && !soloOre && scenario !== "commessa" && tipo !== "verbale" ? FASI_ANTEPRIMA : [];
  const valori = {...datiFintiModulo(campi, fasi), ...modifiche};
  const generali = campi.filter(c => c.livello !== "fase" && c.livello !== "riga_materiale");
  const perFase = campi.filter(c => c.livello === "fase");
  if (tipo === "verbale" && !ufficio && !schema.dal_cantiere) return <p className="text-sm">{t("Questo verbale si compila solo in ufficio.")}</p>;
  const parti = BLOCCHI_STANDARD.filter(b => schema.blocchi[b] && (!soloOre || b === "straordinario") && !(scenario === "trasporto" && b === "mezzi") && !(computo && (b === "fasi" || b === "avanzamento")));
  const materiale = materialeEsempio(schema);
  const dettagli = {
    extra: ["Fuori computo", "Ripristino · 4 m² · da approvare"],
    materiali: ["Origine del materiale", "Magazzino centrale · prelievo di prova"],
  };
  const dettaglio = Object.hasOwn(dettagli,scenario) ? dettagli[scenario as keyof typeof dettagli] : undefined;
  const esempi = {
    fasi: fasi.map(f => f.nome).join(" · "),
    avanzamento: "65%",
    materiali: materiale.nome + " · " + materiale.quantita + " " + materiale.unita,
    mezzi: [t("Sollevatore"), schema.rilevazioni_mezzi?.ore && "2 h",
      schema.rilevazioni_mezzi?.consumo && t("8 L consumati"), schema.rilevazioni_mezzi?.litri && t("20 L riforniti")].filter(Boolean).join(" · "),
    foto: t("Nessuna foto"),
    straordinario: "0 h",
  };
  return (
    <div className="modulo-foglio mx-auto w-full max-w-sm space-y-3 rounded-2xl border bg-background p-3 shadow-sm">
      {ufficio && <p className="text-xs font-medium text-muted-foreground">{t("Operatore di esempio · Bozza")}</p>}
      {tipo === "verbale" ? <><strong>{acceptanceDaModello("2027-03-18", schema).title}</strong><Controlli schema={schema} /></> : <>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Rapportino di oggi")}</p>
      {computo && (schema.blocchi.fasi && schema.blocchi.avanzamento
        ? <ProvaComputo fasi={scenario === "fasi"} key={scenario} companyId={scenario === "commessa" ? aziendaProva : undefined} />
        : <p className="text-sm text-amber-700">{t("Attiva Fasi e lavorazioni e Avanzamento per provare le misure.")}</p>)}
      {scenario === "trasporto" && (schema.blocchi.mezzi ?
        <ArrivoRapportino valore={viaggi} onChange={setViaggi}
          mezzi={[{id:furgoneProva,nome:t("Furgone")},{id:autocarroProva,nome:t("Autocarro")}]} suggeriti={[furgoneProva,autocarroProva]} />
        : <p className="text-sm">{t("Attiva Mezzi e attrezzi per registrare il trasporto.")}</p>)}
      <ul className="space-y-1 text-sm">
        <li className="flex items-center justify-between border-b py-1"><span>{t("Ore")}</span>
          {ufficio ? <span>{prova.ore}</span> :
            <input aria-label={t("Ore di prova")} type="number" inputMode="decimal" min={0} max={24} step="any"
              className="w-20 rounded-md border bg-background p-2 text-right" value={prova.ore}
              onChange={e => setProva({ ...prova, ore: e.target.value })} />}
        </li>
        <li className="border-b py-1"><span>{t("Descrizione dei lavori")}</span>
          {ufficio ? <p className="text-sm text-muted-foreground">{prova.descrizione}</p> :
            <textarea aria-label={t("Lavori di prova")} rows={2} maxLength={500}
              className="mt-1 w-full resize-y rounded-md border bg-background p-2 text-sm" value={prova.descrizione}
              onChange={e => setProva({ ...prova, descrizione: e.target.value })} />}
        </li>
        {dettaglio && (scenario !== "materiali" || schema.blocchi.materiali) &&
          <li className="border-b py-2"><strong>{t(dettaglio[0])}</strong><p className="text-xs">{t(dettaglio[1])}</p></li>}
        {parti.map(b => (
          <li key={b} data-evidenza={evidenza === "parte-" + b || undefined} className="flex items-baseline justify-between gap-3 border-b py-1">
            <span>{t(NOMI_BLOCCHI[b])}</span>
            <span className="max-w-[55%] text-right text-xs text-muted-foreground">{esempi[b]}</span>
          </li>
        ))}
      </ul></>}
      {soloOre ? null : campi.length === 0
        ? <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
            {t("Nessun campo proprio da compilare in questa vista.")}</p>
        : ufficio ? <dl className="text-sm">{valoriFintiModulo(schema,ruolo,fasi,momento,modifiche,tipo === "verbale").map(v =>
          <div data-evidenza={evidenza === "campo-" + v.chiave || undefined} key={v.chiave + (v.phase_id ?? "")} className="border-b py-2">
            <dt>{v.etichetta} {v.fase_nome}</dt><dd className="font-medium">{valoreInTesto(v)}</dd>
          </div>)}</dl> : <>
          {generali.map(c => <div key={c.chiave} data-evidenza={evidenza === "campo-" + c.chiave || undefined}>
              <CampiModulo campi={[c]} valori={valori} onChange={cambia} />
            </div>)}
          {!!perFase.length && fasi.map(f => <div key={f.id}>
            <p className="text-sm font-semibold">{f.nome}</p>
            {perFase.map(c => <div key={c.chiave} data-evidenza={evidenza === "campo-" + c.chiave || undefined}>
              <CampiModulo phaseId={f.id} campi={[c]} valori={valori} onChange={cambia} />
            </div>)}
          </div>)}
        </>}
    </div>
  );
}

function Stampa({ prova, schema, tipo, ruolo, momento, modifiche }: Contesto) {
  const t = useT();
  const [preferenza, setDocumento] = useState<"interno" | "cliente">("interno");
  const soloCliente = tipo === "verbale" || momento === "fine_lavori";
  const documento = soloCliente ? "cliente" : preferenza;
  const righe = useMemo(() => righeAnteprimaPdf(schema, documento, schema.blocchi.fasi && tipo !== "verbale" ? FASI_ANTEPRIMA : [], ruolo, momento, modifiche, tipo === "verbale"), [schema, documento, ruolo, momento, modifiche, tipo]);
  const [file, mostra] = useState<{ righe: typeof righe; url?: string; errore?: boolean }>();
  useEffect(() => {
    let attivo = true;
    let url: string | undefined;
    const timer = setTimeout(async () => {
      try {
        const { pdfDimostrativo } = await import("@/lib/campo/pdfDimostrativo");
        const { bytes } = await pdfDimostrativo(schema, tipo === "verbale", momento === "fine_lavori", righe.flatMap(r => r.valori), prova);
        if (!attivo) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type:"application/pdf"}));
        mostra({righe,url});
      } catch {
        if (attivo) mostra({righe, errore:true});
      }
    }, 350);
    return () => { attivo = false; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [schema, tipo, momento, righe, prova]);
  const nascosti = campiFuoriDallaStampa(schema);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {soloCliente ? <p className="text-sm">{t("Copia per il cliente")}</p> :
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Documento")}>
          {(["interno", "cliente"] as const).map(d => (
            <Button key={d} type="button" size="sm" className="h-7" variant={documento === d ? "secondary" : "ghost"}
              aria-pressed={documento === d} onClick={() => setDocumento(d)}>
              {d === "interno" ? t("Copia interna") : t("Copia per il cliente")}
            </Button>
          ))}
        </div>}
        {nascosti > 0 && <p className="text-xs text-muted-foreground">
          {t(nascosti === 1 ? "{n} campo non esce mai dal gestionale." : "{n} campi non escono mai dal gestionale.", { n: nascosti })}</p>}
      </div>
      <p className="text-xs text-muted-foreground">{t("Facsimile con intestazione di esempio e grafica standard.")}</p>
      {file?.righe !== righe ? <p role="status">{t("Preparazione PDF…")}</p> : file.url ?
        <div className="space-y-2">
          <div className="flex flex-wrap gap-3 text-sm font-medium underline">
            <a href={file.url} target="_blank" rel="noopener noreferrer">{t("Apri per stampare")}</a>
            <a href={file.url} download={tipo+"-esempio.pdf"}>{t("Scarica PDF di prova")}</a>
          </div>
          <iframe title={t("PDF dimostrativo")} src={file.url} className="h-96 w-full rounded border" />
        </div> : <p role="alert">{t("PDF non disponibile. Resta visibile il riepilogo dei campi.")}</p>}
      <div className="mx-auto w-full max-w-xl space-y-3 rounded-lg border bg-white p-4 text-slate-900 shadow-sm dark:bg-slate-50">
        <div className="flex items-baseline justify-between border-b pb-2">
          <p className="text-sm font-bold uppercase tracking-wide">{tipo === "verbale" ? acceptanceDaModello("2027-03-18", schema).title : t("Rapportino di cantiere")}</p>
          <p className="text-xs">18/03/2027</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div><dt className="font-semibold">{t("Commessa")}</dt><dd>{t("Esempio di cantiere")}</dd></div>
          {tipo !== "verbale" && <div><dt className="font-semibold">{t("Ore")}</dt><dd className="tabular-nums">{prova.ore}</dd></div>}
        </dl>
        {tipo === "verbale" ? <Controlli schema={schema} /> : <div className="text-xs"><p className="font-semibold">{t("Lavori svolti")}</p>
          <p>{prova.descrizione}</p></div>}
        {righe.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-xs">
            {t("In questo documento non escono campi propri.")}</p>
        ) : righe.map((r, i) => (
          <section key={r.fase ?? `generali-${i}`} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide">{r.fase ? t("Fase: {nome}", { nome: r.fase }) : tipo === "verbale" ? t("Dati del collaudo") : t("Dati del rapportino")}</p>
            <table className="w-full text-xs">
              <tbody>
                {r.valori.map(v => (
                  <tr key={`${v.chiave}-${v.phase_id ?? ""}`} className="border-b last:border-b-0">
                    <th scope="row" className="w-1/2 py-1 text-left font-normal">{v.etichetta}</th>
                    <td className="py-1 text-right tabular-nums">{valoreInTesto(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </div>
  );
}

export function ProvaGuidata({ schema, regole, settore }: {
  schema: ModuloSchema; regole: RegoleCampo; settore?: string;
}) {
  const t = useT();
  const scenario = settore === "trasporti" ? "trasporto" : "standard";
  const [viaggi, setViaggi] = useState<Viaggio[]>([]);
  const lavori: Record<string, string> = {
    serramenti: scenari.serramenti[1],
    manutenzioni: scenari.assistenza[1],
    trasporti: scenari.trasporto[1],
    fotovoltaico: "Installazione dei moduli e verifica delle stringhe.",
    impianti: "Collegamento e prova dell’impianto.",
  };
  const [prova, setProva] = useState({ ...esempioRapportino, descrizione: t(lavori[settore ?? ""] ?? "Lavori completati come da programma.") });
  const [modifiche, aggiorna] = useState<Record<string, unknown>>({});
  return <div className="modulo-documento">
    <p className="text-sm font-semibold">{t(regole.chiCompila === "ognuno" ? "Anteprima operaio" : "Anteprima responsabile")}</p>
    <Telefono tipo="rapportino" schema={schema} scenario={scenario} viaggi={viaggi} setViaggi={setViaggi}
      prova={prova} setProva={setProva} ruolo={regole.chiCompila === "ognuno" ? "operaio" : "capo"}
      momento="giornaliero" modifiche={modifiche} cambia={(k,v) => aggiorna(m => ({...m,[k]:v}))} ufficio={false} />
  </div>;
}

export function AnteprimaModuloDialog({ regole, attivo, modelli, aziendaProva, precedente, schema, nome, tipo }: Parametri) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8">
          <Eye className="mr-1.5 h-4 w-4" />{t("Prova il modulo")}
        </Button>
      </DialogTrigger>
      <DialogContent className="modulo-dialog max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{nome ? t("Anteprima di «{nome}»", { nome }) : t("Anteprima del modulo")}</DialogTitle>
          <DialogDescription>
            {t("Prova il modulo con dati di esempio. Le modifiche qui non vengono salvate.")}
          </DialogDescription>
        </DialogHeader>
        <VistaModulo regole={regole} attivo={attivo} modelli={modelli} aziendaProva={aziendaProva} precedente={precedente} schema={schema} nome={nome} tipo={tipo} />
      </DialogContent>
    </Dialog>
  );
}

export function VistaModulo({ regole, attivo = true, modelli, aziendaProva, schema: bozza, precedente, evidenza, nome, tipo = "rapportino" }: Parametri) {
  const t = useT();
  const [confrontata, confronta] = useState<ModuloSchema>();
  const prima = !!precedente && confrontata === bozza;
  const [viaggi, setViaggi] = useState<Viaggio[]>([]);
  const [provaSettore, setProvaSettore] = useState(false);
  const [scelta, scegli] = useState<Scenario>("standard");
  const scenario = scelta === "commessa" && !aziendaProva ? "standard" : scelta;
  const modelloId = scenario === "serramenti" ? "serramenti" : scenario === "assistenza" ? "impianti" : undefined;
  const modello = modelloId && (modelli ?? PRESET_RAPPORTINO).find(m => m.id === modelloId);
  const corrente = prima ? precedente : bozza;
  const schema = useMemo(() => provaSettore && modello
    ? {...corrente, campi: modello.schema.campi} : corrente, [corrente, modello, provaSettore]);
  const [prova, setProva] = useState(esempioRapportino);
  const oreValide = prova.ore !== "" && Number(prova.ore) >= 0 && Number(prova.ore) <= 24;
  const [vista, setVista] = useState<Vista>("telefono");
  const [ruolo, setRuolo] = useState<Ruolo>("operaio");
  const [momento, setMomento] = useState<Momento>("giornaliero");
  const [modifiche, aggiorna] = useState<Record<string,unknown>>({});
  function confrontaVersione(versione?: ModuloSchema) {
    if (provaSettore) {
      setProvaSettore(false);
      aggiorna({});
    }
    confronta(versione);
  }
  const cambia = (k:string, v:unknown) => aggiorna(m => ({...m,[k]:v}));
  const contesto = { viaggi, setViaggi, scenario, aziendaProva, prova, setProva, evidenza, schema, nome, tipo, modifiche, cambia, ruolo: tipo === "verbale" ? "capo" as const : ruolo, momento: tipo === "verbale" ? "fine_lavori" as const : momento };
  const ripristina = (prova !== esempioRapportino || Object.keys(modifiche).length > 0) &&
    <Button type="button" className="modulo-reset" size="sm" variant="ghost" onClick={() => {
      aggiorna({});
      scegli("standard");
      setProvaSettore(false);
      setViaggi([]);
      setRuolo("operaio");
      setMomento("giornaliero");
      setProva(esempioRapportino);
    }}><RotateCcw aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />{t("Ripristina esempio")}</Button>;
  const scenarioId = useId();
  return <div className="modulo-prova break-words" data-vista={vista}>
      <div className="modulo-strumenti">
        {tipo === "rapportino" && <EffettiRapportino schema={corrente} attivo={attivo} regole={regole} />}
        {precedente && <div role="group" aria-label={t("Confronta configurazioni")} className="flex gap-1">
          <Button type="button" className="flex-1" size="sm" variant={prima ? "default" : "outline"}
            aria-pressed={prima} onClick={() => confrontaVersione(bozza)}>{t("Prima")}</Button>
          <Button type="button" className="flex-1" size="sm" variant={prima ? "outline" : "default"}
            aria-pressed={!prima} onClick={() => confrontaVersione(undefined)}>{t("Bozza")}</Button>
        </div>}
        {tipo === "rapportino" && <div className="modulo-scelta">
          <label htmlFor={scenarioId} className="text-xs font-medium text-muted-foreground">{t("Scenario di prova")}</label>
          {ripristina}
          <UniformSelect id={scenarioId} className="modulo-scenario mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground"
            value={scenario} onChange={e => {
              const next = e.target.value as Scenario;
              scegli(next);
              setProvaSettore(next === "serramenti" || next === "assistenza");
              setViaggi(next === "trasporto" ? [{mezzoId:furgoneProva,partenza:"Deposito",km:"18"}] : []);
              setProva(next === "standard" ? esempioRapportino : {...esempioRapportino, descrizione:t(scenari[next][1])});
              aggiorna({});
              setVista("telefono");
              if (["computo","fasi","commessa"].includes(next)) setRuolo("capo");
            }}>
            {Object.entries(scenari).filter(([id]) => id !== "commessa" || aziendaProva).map(([id,[label]]) =>
              <option key={id} value={id}>{t(label)}</option>)}
          </UniformSelect>
        </div>}
        {modello && <label className="flex items-start gap-2 rounded-md border bg-background p-2 text-xs">
          <input type="checkbox" checked={provaSettore} onChange={e => {setProvaSettore(e.target.checked); aggiorna({});}} />
          {t("Prova i campi del modello «{nome}» senza modificare la bozza.", {nome: modello.nome})}
        </label>}
        <div className="modulo-viste flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Vista")}>
            <Button type="button" size="sm" className="h-7" variant={vista === "telefono" ? "secondary" : "ghost"}
              aria-pressed={vista === "telefono"} onClick={() => setVista("telefono")}>
              <Smartphone className="mr-1.5 h-3.5 w-3.5" />{t("Sul telefono")}
            </Button>
            <Button type="button" size="sm" className="h-7" variant={vista === "ufficio" ? "secondary" : "ghost"}
              aria-pressed={vista === "ufficio"} onClick={() => setVista("ufficio")}><Monitor aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />{t("In ufficio")}</Button>
            <Button type="button" size="sm" className="h-7" variant={vista === "pdf" ? "secondary" : "ghost"}
              aria-pressed={vista === "pdf"} onClick={() => setVista("pdf")}>
              <FileText className="mr-1.5 h-3.5 w-3.5" />{t("Nel PDF")}
            </Button>
          </div>
          {tipo === "rapportino" && <>
            {vista !== "ufficio" && <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Chi compila")}>
              {(["operaio", "capo"] as const).map(r => (
                <Button key={r} type="button" size="sm" className="h-7" variant={ruolo === r ? "secondary" : "ghost"}
                  aria-pressed={ruolo === r} onClick={() => setRuolo(r)}>
                  {r === "operaio" ? t("Operaio") : t("Capocantiere")}
                </Button>
              ))}
            </div>}
            <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Quando")}>
              {(["giornaliero", "fine_lavori"] as const).map(m => (
                <Button key={m} type="button" size="sm" className="h-7" variant={momento === m ? "secondary" : "ghost"}
                  aria-pressed={momento === m} onClick={() => setMomento(m)}>
                  {m === "giornaliero" ? t("Ogni giorno") : t("A fine lavori")}
                </Button>
              ))}
            </div>
          </>}
        </div>
        {tipo === "verbale" && ripristina}
      </div>
      <div className="modulo-documento">
        {!oreValide && <p role="alert" className="text-sm text-destructive">
          {t("Inserisci da 0 a 24 ore nella vista telefono.")}
          {vista !== "telefono" && <button className="ml-2 underline" type="button" onClick={() => setVista("telefono")}>{t("Correggi ore")}</button>}
        </p>}
        {vista === "pdf" && scenario !== "standard" && <p className="text-xs">{t("PDF del modello aziendale. Le misure simulate e la commessa selezionata restano fuori dal documento.")}</p>}
        {vista === "pdf" ? oreValide && <Stampa {...contesto} /> : <Telefono {...contesto} ufficio={vista === "ufficio"} />}
      </div>
    </div>;
}
