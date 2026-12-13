/**
 * «Come viene»: il modulo in anteprima, su dati finti, prima di accenderlo per tutte le squadre.
 * Tre viste, telefono, ufficio e stampa, e la possibilità di cambiare chi compila e quando,
 * perché `chi` e `quando` decidono quali campi si vedono.
 *
 * Non scrive niente: i valori sono finti e restano in questo componente (vedi `anteprimaModulo.ts`).
 */
import { acceptanceDaModello } from "../../../supabase/functions/collaudo-commessa/model";
import { useEffect, useMemo, useState } from "react";
import { Eye, Smartphone, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  FASI_ANTEPRIMA, NOMI_BLOCCHI, campiFuoriDallaStampa, datiFintiModulo, righeAnteprimaPdf, valoriFintiModulo,
} from "@/lib/campo/anteprimaModulo";
import {
  BLOCCHI_STANDARD, campiPerContesto, valoreInTesto, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";

type Vista = "telefono" | "ufficio" | "pdf";
type Ruolo = "operaio" | "capo";
type Momento = "giornaliero" | "fine_lavori";

type Parametri = { schema: ModuloSchema; nome?: string; tipo?: "rapportino" | "verbale" };
type Contesto = Parametri & { ruolo: Ruolo; momento: Momento; modifiche: Record<string, unknown>; cambia: (k:string,v:unknown)=>void };

function Controlli({ schema }: Parametri) {
  return <ul className="space-y-2 text-sm">{acceptanceDaModello("2027-03-18", schema).checks.map(({label:voce}, i) =>
    <li key={i} className="flex gap-2 border-b pb-2"><span aria-hidden="true">□</span>{voce}</li>)}</ul>;
}

function Telefono({ schema, tipo, ruolo, momento, ufficio, modifiche, cambia }: Contesto & { ufficio: boolean }) {
  const t = useT();
  const campi = useMemo(() => tipo === "verbale" ? schema.campi.filter(c => !c.archiviato) : campiPerContesto(schema, { ruolo, momento, subappaltatore: false, soloOre: false }), [schema, ruolo, momento, tipo]);
  const fasi = schema.blocchi.fasi && tipo !== "verbale" ? FASI_ANTEPRIMA : [];
  const valori = {...datiFintiModulo(campi, fasi), ...modifiche};
  const generali = campi.filter(c => c.livello !== "fase" && c.livello !== "riga_materiale");
  const perFase = campi.filter(c => c.livello === "fase");
  if (tipo === "verbale" && !ufficio && !schema.dal_cantiere) return <p className="text-sm">{t("Questo verbale si compila solo in ufficio.")}</p>;
  const parti = BLOCCHI_STANDARD.filter(b => schema.blocchi[b]);
  const esempi = {
    fasi: t("Posa"),
    avanzamento: "65%",
    materiali: schema.materiali?.unita.length ? "3 " + schema.materiali.unita[0] : t("Collante · 3 sacchi"),
    mezzi: [t("Sollevatore"), schema.rilevazioni_mezzi?.ore && "2 h",
      schema.rilevazioni_mezzi?.consumo && t("8 L consumati"), schema.rilevazioni_mezzi?.litri && t("20 L riforniti")].filter(Boolean).join(" · "),
    foto: t("2 foto"),
    straordinario: "0 h",
  };
  return (
    <div className="mx-auto w-full max-w-sm space-y-3 rounded-2xl border bg-background p-3 shadow-sm">
      {ufficio && <p className="text-xs font-medium text-muted-foreground">{t("Operatore di esempio · Bozza")}</p>}
      {tipo === "verbale" ? <><strong>{acceptanceDaModello("2027-03-18", schema).title}</strong><Controlli schema={schema} /></> : <>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Rapportino di oggi")}</p>
      <ul className="space-y-1 text-sm">
        <li className="flex justify-between border-b py-1"><span>{t("Ore")}</span><span className="tabular-nums text-muted-foreground">8</span></li>
        <li className="border-b py-1"><span>{t("Descrizione dei lavori")}</span>
          <p className="text-xs text-muted-foreground">{t("Esempio: posa completata al primo piano.")}</p></li>
        {parti.map(b => (
          <li key={b} className="flex items-baseline justify-between gap-3 border-b py-1">
            <span>{t(NOMI_BLOCCHI[b])}</span>
            <span className="max-w-[55%] text-right text-xs text-muted-foreground">{esempi[b]}</span>
          </li>
        ))}
      </ul></>}
      {campi.length === 0
        ? <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
            {t("Nessun campo proprio da compilare in questa vista.")}</p>
        : ufficio ? <dl className="text-sm">{valoriFintiModulo(schema,ruolo,fasi,momento,modifiche,tipo === "verbale").map(v =>
          <div key={v.chiave + (v.phase_id ?? "")} className="border-b py-2">
            <dt>{v.etichetta} {v.fase_nome}</dt><dd className="font-medium">{valoreInTesto(v)}</dd>
          </div>)}</dl> : <>
          <CampiModulo campi={generali} valori={valori} onChange={cambia} />
          {!!perFase.length && fasi.map(f => <div key={f.id}>
            <p className="text-sm font-semibold">{f.nome}</p>
            <CampiModulo phaseId={f.id} campi={perFase} valori={valori} onChange={cambia} />
          </div>)}
        </>}
    </div>
  );
}

function Stampa({ schema, tipo, ruolo, momento, modifiche }: Contesto) {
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
        const { bytes } = await pdfDimostrativo(schema, tipo === "verbale", momento === "fine_lavori", righe.flatMap(r => r.valori));
        if (!attivo) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type:"application/pdf"}));
        mostra({righe,url});
      } catch {
        if (attivo) mostra({righe, errore:true});
      }
    }, 350);
    return () => { attivo = false; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [schema, tipo, momento, righe]);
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
          {tipo !== "verbale" && <div><dt className="font-semibold">{t("Ore")}</dt><dd className="tabular-nums">8</dd></div>}
        </dl>
        {tipo === "verbale" ? <Controlli schema={schema} /> : <div className="text-xs"><p className="font-semibold">{t("Lavori svolti")}</p>
          <p>{t("Esempio: posa completata al primo piano.")}</p></div>}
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

export function AnteprimaModuloDialog({ schema, nome, tipo }: Parametri) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8">
          <Eye className="mr-1.5 h-4 w-4" />{t("Prova il modulo")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{nome ? t("Anteprima di «{nome}»", { nome }) : t("Anteprima del modulo")}</DialogTitle>
          <DialogDescription>
            {t("Dati finti, nessuna scrittura: serve a vedere com'è prima di accenderlo per tutte le squadre.")}
          </DialogDescription>
        </DialogHeader>
        <VistaModulo schema={schema} nome={nome} tipo={tipo} />
      </DialogContent>
    </Dialog>
  );
}

export function VistaModulo({ schema, nome, tipo = "rapportino" }: Parametri) {
  const t = useT();
  const [vista, setVista] = useState<Vista>("telefono");
  const [ruolo, setRuolo] = useState<Ruolo>("operaio");
  const [momento, setMomento] = useState<Momento>("giornaliero");
  const [modifiche, aggiorna] = useState<Record<string,unknown>>({});
  const cambia = (k:string, v:unknown) => aggiorna(m => ({...m,[k]:v}));
  const contesto = { schema, nome, tipo, modifiche, cambia, ruolo: tipo === "verbale" ? "capo" as const : ruolo, momento: tipo === "verbale" ? "fine_lavori" as const : momento };
  return <div className="space-y-3 break-words">
        <div className="modulo-viste flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Vista")}>
            <Button type="button" size="sm" className="h-7" variant={vista === "telefono" ? "secondary" : "ghost"}
              aria-pressed={vista === "telefono"} onClick={() => setVista("telefono")}>
              <Smartphone className="mr-1.5 h-3.5 w-3.5" />{t("Sul telefono")}
            </Button>
            <Button type="button" size="sm" className="h-7" variant={vista === "ufficio" ? "secondary" : "ghost"}
              aria-pressed={vista === "ufficio"} onClick={() => setVista("ufficio")}>{t("In ufficio")}</Button>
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
        {Object.keys(modifiche).length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => aggiorna({})}>{t("Ripristina esempio")}</Button>}
        {vista === "pdf" ? <Stampa {...contesto} /> : <Telefono {...contesto} ufficio={vista === "ufficio"} />}
      </div>;
}
