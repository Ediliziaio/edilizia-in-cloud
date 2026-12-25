/**
 * «Aggiungi»: si sceglie la domanda («Quanto ho incassato?») e si vede subito la risposta coi dati veri, prima di
 * metterla nella dashboard (25/12/2026). Il «+» accanto la mette senza passare dall'anteprima.
 */
import { useMemo, useState } from "react";
import { Check, Eye, Hash, Plus, Search, X, type LucideIcon } from "lucide-react";
import { presente } from "@/components/dashboard/areaPronta";
import type { AreePronte } from "@/components/dashboard/AreeInUso";
import { BloccoVivo } from "@/components/dashboard/Blocchi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggiungiNumero, aggiungiRiquadro, chiaveNumero, chiaveRiquadro, type Blocco } from "@/lib/cruscotto/blocchi";
import { DOMANDE } from "@/lib/cruscotto/domande";
import { aspettoMetrica, misuraVisibile, MISURE_GRAFICO, MISURE_NUMERO, widgetDiMisura, type MisuraPronta } from "@/lib/cruscotto/misure";
import { aggiungiMisura, giaDentro, togli } from "@/lib/cruscotto/modificaBlocchi";
import { NUMERI, PANNELLI, type IdScheda } from "@/lib/cruscotto/pannelli";
import { areeVisibili, SCHEDE } from "@/lib/cruscotto/schede";
import { TINTA_SCHEDA, type Tinta } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

export interface VoceDaAggiungere {
  id: string;
  nome: string;
  icona: LucideIcon;
  tinta: Tinta;
  numero: boolean;
  metti: (b: readonly Blocco[]) => Blocco[];
  /** Com'è da solo, per l'anteprima. */
  mostra: Blocco;
}

const vociArea = (area: IdScheda, icona: LucideIcon): VoceDaAggiungere[] => [
  ...NUMERI[area].map((n): VoceDaAggiungere => {
    const voce = { id: chiaveNumero(area, n.id), area, numero: n.id };
    return { id: voce.id, nome: n.nome, icona: Hash, tinta: TINTA_SCHEDA[area], numero: true, metti: (b) => aggiungiNumero(b, voce), mostra: { tipo: "numeri", id: `mostra-${voce.id}`, titolo: "", voci: [voce] } };
  }),
  ...PANNELLI[area].filter((d) => d.id !== "sintesi" && !d.spento).map((d): VoceDaAggiungere => {
    const id = chiaveRiquadro(area, d.id);
    return { id, nome: d.nome, icona, tinta: TINTA_SCHEDA[area], numero: false, metti: (b) => aggiungiRiquadro(b, area, d.id), mostra: { tipo: "area", id, area, riquadro: d.id } };
  }),
];
const voceMisura = (m: MisuraPronta): VoceDaAggiungere => {
  const widget = widgetDiMisura(m);
  const numero = widget.type === "kpi_card";
  return {
    id: widget.id, nome: m.nome, ...aspettoMetrica(m.config.metric), numero, metti: (b) => aggiungiMisura(b, widget),
    mostra: numero ? { tipo: "numeri", id: `mostra-${widget.id}`, titolo: "", voci: [{ id: widget.id, widget }] } : { tipo: "widget", id: widget.id, widget },
  };
};

const FERMO = { inert: "" } as Record<string, string>;
const semplice = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Riga({ voce: v, dentro, guardata, onGuarda, onCambia }: { voce: VoceDaAggiungere; dentro: boolean; guardata: boolean; onGuarda: () => void; onCambia: () => void }) {
  const t = useT();
  const azione = t(dentro ? "Togli «{nome}»" : "Aggiungi «{nome}»", { nome: t(v.nome) });
  return (
    <li data-tinta={v.tinta} className={cn("flex min-w-0 items-center rounded-lg border bg-card transition-colors hover:bg-muted/50", guardata && "border-primary bg-muted/60")}>
      <button type="button" aria-current={guardata || undefined} onClick={onGuarda} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="tinta-icona flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"><v.icona aria-hidden="true" className="h-3.5 w-3.5" /></span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold leading-snug text-foreground">{t(DOMANDE[v.id] ?? v.nome)}</span>
          <span className="block text-xs leading-snug text-muted-foreground">{t(v.nome)}</span>
        </span>
      </button>
      <button
        type="button" aria-label={azione} title={azione} aria-pressed={dentro} onClick={onCambia}
        className={cn("mr-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", dentro ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-background hover:text-foreground")}
      >
        {dentro ? <Check aria-hidden="true" className="h-4 w-4" /> : <Plus aria-hidden="true" className="h-4 w-4" />}
      </button>
    </li>
  );
}

function Anteprima({ voce: v, aree, dentro, onCambia }: { voce: VoceDaAggiungere | null; aree: AreePronte; dentro: boolean; onCambia: () => void }) {
  const t = useT();
  if (!v) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
        <span className="eic-icona-vuoto"><Eye aria-hidden="true" /></span>
        <p>{t("Scegli una domanda: qui vedi subito la risposta, coi tuoi dati.")}</p>
      </div>
    );
  }
  const b = v.mostra;
  const vuoto = b.tipo === "area" ? !aree.inArrivo(b.area) && !presente(aree.pronte[b.area]?.pannelli[b.riquadro])
    : b.tipo === "numeri" && b.voci.some((x) => "area" in x && !aree.inArrivo(x.area) && !presente(aree.pronte[x.area]?.numeri[x.numero]));
  return (
    <>
      <p className="text-sm font-bold text-foreground">{t(DOMANDE[v.id] ?? v.nome)}</p>
      <div {...FERMO} className="min-h-0 flex-1 overflow-hidden rounded-xl max-md:max-h-64">
        {vuoto ? <p className="py-10 text-center text-sm text-muted-foreground">{t("Adesso non ha niente da mostrare: compare quando serve.")}</p> : <BloccoVivo blocco={b} aree={aree} />}
      </div>
      <Button type="button" size="sm" variant={dentro ? "outline" : "default"} onClick={onCambia}>
        {dentro ? <X aria-hidden="true" className="h-4 w-4" /> : <Plus aria-hidden="true" className="h-4 w-4" />}
        {dentro ? t("Togli dalla dashboard") : t("Aggiungi alla dashboard")}
      </Button>
    </>
  );
}

export function AggiungiRiquadro({ aperto, chiudi, blocchi, cambia, aree, guardata, guarda }: {
  aperto: boolean;
  chiudi: () => void;
  blocchi: readonly Blocco[];
  cambia: (b: Blocco[]) => void;
  aree: AreePronte;
  /** Quella in anteprima: la tiene «Modifica», che ne accende i dati. */
  guardata: VoceDaAggiungere | null;
  guarda: (v: VoceDaAggiungere | null) => void;
}) {
  const t = useT();
  const permessi = usePermissions();
  const [cerca, setCerca] = useState("");
  const gruppi = useMemo(() => {
    const visibili = areeVisibili(permessi);
    return [
      ...SCHEDE.filter((s) => visibili.has(s.id)).map((s) => ({ id: s.id as string, nome: s.label, voci: vociArea(s.id, s.icon) })),
      { id: "altri", nome: "Altri numeri e grafici", voci: [...MISURE_NUMERO, ...MISURE_GRAFICO].filter((m) => misuraVisibile(m, permessi)).map(voceMisura) },
    ];
  }, [permessi]);
  const parole = semplice(cerca).split(/\s+/).filter(Boolean);
  const trovati = gruppi
    .map((g) => ({ ...g, voci: g.voci.filter((v) => { const testo = semplice(`${t(DOMANDE[v.id] ?? "")} ${t(v.nome)} ${t(g.nome)}`); return parole.every((p) => testo.includes(p)); }) }))
    .filter((g) => g.voci.length > 0);
  const scambia = (v: VoceDaAggiungere) => cambia(giaDentro(blocchi, v.id) ? togli(blocchi, v.id) : v.metti(blocchi));

  return (
    <Dialog open={aperto} onOpenChange={(si) => { if (!si) chiudi(); }}>
      <DialogContent className="flex h-[min(46rem,88vh)] w-[min(72rem,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-2 border-b px-5 py-4 pr-12">
          <DialogTitle>{t("Cosa vuoi sapere?")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Scegli una domanda: qui vedi subito la risposta, coi tuoi dati.")}</DialogDescription>
          <div className="relative max-w-md">
            <Search aria-hidden="true" className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label={t("Cerca una domanda")} placeholder={t("Cerca: incassi, ritardi, lead…")} value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-9 pl-8" />
          </div>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 max-md:grid-rows-[1fr_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-h-0 space-y-5 overflow-y-auto px-5 py-4">
            {trovati.map((g) => (
              <section key={g.id} aria-label={t(g.nome)}>
                <h3 className="mb-1.5 text-sm font-bold">{t(g.nome)}</h3>
                <ul className="space-y-1.5">
                  {g.voci.map((v) => <Riga key={v.id} voce={v} dentro={giaDentro(blocchi, v.id)} guardata={guardata?.id === v.id} onGuarda={() => guarda(v)} onCambia={() => scambia(v)} />)}
                </ul>
              </section>
            ))}
            {trovati.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{t("Nessuna domanda con queste parole.")}</p>}
          </div>
          <section aria-label={t("Anteprima")} className="flex min-h-0 flex-col gap-3 bg-muted/40 p-4 max-md:border-t md:border-l">
            <Anteprima voce={guardata} aree={aree} dentro={!!guardata && giaDentro(blocchi, guardata.id)} onCambia={() => { if (guardata) scambia(guardata); }} />
          </section>
        </div>
        <DialogFooter className="border-t px-5 py-3"><Button type="button" variant="outline" onClick={chiudi}>{t("Fatto")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
