/**
 * «Come viene»: il modulo in anteprima, su dati finti, prima di accenderlo per tutte le squadre.
 * Due viste — il telefono dell'operaio e il PDF — e la possibilità di cambiare chi compila e quando,
 * perché `chi` e `quando` decidono quali campi si vedono.
 *
 * Non scrive niente: i valori sono finti e restano in questo componente (vedi `anteprimaModulo.ts`).
 */
import { useMemo, useState } from "react";
import { Eye, Smartphone, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  FASI_ANTEPRIMA, NOMI_BLOCCHI, campiFuoriDallaStampa, datiFintiModulo, righeAnteprimaPdf,
} from "@/lib/campo/anteprimaModulo";
import {
  BLOCCHI_STANDARD, campiPerContesto, valoreInTesto, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";

type Vista = "telefono" | "pdf";
type Ruolo = "operaio" | "capo";
type Momento = "giornaliero" | "fine_lavori";

function Telefono({ schema, ruolo, momento }: { schema: ModuloSchema; ruolo: Ruolo; momento: Momento }) {
  const t = useT();
  const campi = useMemo(() => campiPerContesto(schema, { ruolo, momento, subappaltatore: false, soloOre: false }), [schema, ruolo, momento]);
  const valori = useMemo(() => datiFintiModulo(campi), [campi]);
  const parti = BLOCCHI_STANDARD.filter(b => schema.blocchi[b]);
  return (
    <div className="mx-auto w-full max-w-sm space-y-3 rounded-2xl border bg-background p-3 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Rapportino di oggi")}</p>
      <ul className="space-y-1 text-sm">
        <li className="flex justify-between border-b py-1"><span>{t("Ore")}</span><span className="tabular-nums text-muted-foreground">8</span></li>
        <li className="border-b py-1"><span>{t("Descrizione dei lavori")}</span>
          <p className="text-xs text-muted-foreground">{t("Esempio: posa completata al primo piano.")}</p></li>
        {parti.map(b => (
          <li key={b} className="flex justify-between border-b py-1 text-muted-foreground">
            <span>{t(NOMI_BLOCCHI[b])}</span><span className="text-xs">{t("acceso")}</span>
          </li>
        ))}
      </ul>
      {campi.length === 0
        ? <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
            {t("Nessun campo proprio da compilare in questa vista.")}</p>
        : <CampiModulo campi={campi} valori={valori} onChange={() => undefined} />}
      {schema.campi.some(c => !c.archiviato && c.livello === "fase") && (
        <p className="text-xs text-muted-foreground">
          {t("I campi «per ogni fase» si ripetono su ogni fase lavorata: qui {fasi}.", { fasi: FASI_ANTEPRIMA.map(f => f.nome).join(", ") })}
        </p>
      )}
    </div>
  );
}

function Stampa({ schema }: { schema: ModuloSchema }) {
  const t = useT();
  const [documento, setDocumento] = useState<"interno" | "cliente">("interno");
  const righe = useMemo(() => righeAnteprimaPdf(schema, documento), [schema, documento]);
  const nascosti = campiFuoriDallaStampa(schema);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Documento")}>
          {(["interno", "cliente"] as const).map(d => (
            <Button key={d} type="button" size="sm" className="h-7" variant={documento === d ? "secondary" : "ghost"}
              aria-pressed={documento === d} onClick={() => setDocumento(d)}>
              {d === "interno" ? t("Copia interna") : t("Copia per il cliente")}
            </Button>
          ))}
        </div>
        {nascosti > 0 && <p className="text-xs text-muted-foreground">
          {t(nascosti === 1 ? "{n} campo non esce mai dal gestionale." : "{n} campi non escono mai dal gestionale.", { n: nascosti })}</p>}
      </div>
      <div className="mx-auto w-full max-w-xl space-y-3 rounded-lg border bg-white p-4 text-slate-900 shadow-sm dark:bg-slate-50">
        <div className="flex items-baseline justify-between border-b pb-2">
          <p className="text-sm font-bold uppercase tracking-wide">{t("Rapportino di cantiere")}</p>
          <p className="text-xs">18/03/2027</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div><dt className="font-semibold">{t("Commessa")}</dt><dd>{t("Esempio di cantiere")}</dd></div>
          <div><dt className="font-semibold">{t("Ore")}</dt><dd className="tabular-nums">8</dd></div>
        </dl>
        <div className="text-xs"><p className="font-semibold">{t("Lavori svolti")}</p>
          <p>{t("Esempio: posa completata al primo piano.")}</p></div>
        {righe.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-xs">
            {t("In questo documento non escono campi propri.")}</p>
        ) : righe.map((r, i) => (
          <section key={r.fase ?? `generali-${i}`} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide">{r.fase ? t("Fase: {nome}", { nome: r.fase }) : t("Dati del rapportino")}</p>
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

export function AnteprimaModuloDialog({ schema, nome }: { schema: ModuloSchema; nome?: string }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [vista, setVista] = useState<Vista>("telefono");
  const [ruolo, setRuolo] = useState<Ruolo>("operaio");
  const [momento, setMomento] = useState<Momento>("giornaliero");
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
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Vista")}>
            <Button type="button" size="sm" className="h-7" variant={vista === "telefono" ? "secondary" : "ghost"}
              aria-pressed={vista === "telefono"} onClick={() => setVista("telefono")}>
              <Smartphone className="mr-1.5 h-3.5 w-3.5" />{t("Sul telefono")}
            </Button>
            <Button type="button" size="sm" className="h-7" variant={vista === "pdf" ? "secondary" : "ghost"}
              aria-pressed={vista === "pdf"} onClick={() => setVista("pdf")}>
              <FileText className="mr-1.5 h-3.5 w-3.5" />{t("Nel PDF")}
            </Button>
          </div>
          {vista === "telefono" && <>
            <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Chi compila")}>
              {(["operaio", "capo"] as const).map(r => (
                <Button key={r} type="button" size="sm" className="h-7" variant={ruolo === r ? "secondary" : "ghost"}
                  aria-pressed={ruolo === r} onClick={() => setRuolo(r)}>
                  {r === "operaio" ? t("Operaio") : t("Capocantiere")}
                </Button>
              ))}
            </div>
            <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("Quando")}>
              {(["giornaliero", "fine_lavori"] as const).map(m => (
                <Button key={m} type="button" size="sm" className="h-7" variant={momento === m ? "secondary" : "ghost"}
                  aria-pressed={momento === m} onClick={() => setMomento(m)}>
                  {m === "giornaliero" ? t("Ogni giorno") : t("A fine lavori")}
                </Button>
              ))}
            </div>
          </>}
        </div>
        {vista === "telefono" ? <Telefono schema={schema} ruolo={ruolo} momento={momento} /> : <Stampa schema={schema} />}
      </DialogContent>
    </Dialog>
  );
}
