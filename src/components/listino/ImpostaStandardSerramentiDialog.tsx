/**
 * "Imposta il listino infissi": lo standard applicato a tutte le tipologie in
 * un colpo solo.
 *
 * Il serramentista dichiara le sue linee (il modello di profilo: PVC Salamander
 * 76, PVC Aluplast Ideal 5000, alluminio…), il prezzo al metro quadro della
 * configurazione base e quanto costano in più colore e vetro. Da lì il listino
 * è pronto: prima ogni tipologia andava aperta e compilata a mano, ed è il
 * motivo per cui quasi nessuno arrivava in fondo.
 */
import { useId, useMemo, useState } from "react";
import { Plus, Trash2, TriangleAlert, Wand2 } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  anteprima, avvisiStandard, margine, percentualiOpzioni, validaStandard,
  type LineaStandard, type StandardSerramenti,
} from "@/lib/listino/standardSerramenti";
import { useStandardSerramenti } from "@/hooks/useStandardSerramenti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** Accessori: hanno prezzi loro, non seguono il €/mq del serramento. */
const ACCESSORIO = /^(Tapparella|Zanzariera|Cassonetto|Persiana|Scuro)/i;

export interface TipologiaSelezionabile {
  id: string;
  nome: string;
  vertical?: string | null;
  /** Come si vende oggi: griglia e «acquisto + ricarico» qui diventano al m² (05/10/2026). */
  modalita_prezzo_base?: string | null;
  prezzo_base_mode?: string | null;
}

/** Un prezzo che questo strumento sostituirebbe: la griglia L×H o il costo + ricarico. */
const haPrezzoProprio = (f: TipologiaSelezionabile) =>
  f.modalita_prezzo_base === "griglia" || f.prezzo_base_mode === "acquisto_markup";

/** Le percentuali che hanno oggi colore e vetro nei Serramenti (null = il valore non c'è). */
export interface OpzioniIniziali {
  coloreStandard: number | null;
  coloreFuori: number | null;
  antisonoro: number | null;
  antisfondamento: number | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  /** Tutte le tipologie del listino: qui si filtra sul verticale serramenti. */
  famiglie: TipologiaSelezionabile[];
  /** Le linee che l'azienda ha già, la base per prima: il dialog parte da quelle. */
  lineeIniziali?: LineaStandard[];
  /** Il prezzo al metro quadro che hanno oggi i serramenti. */
  prezzoIniziale?: { vendita: number | null; acquisto: number | null } | null;
  /** Le percentuali di oggi: il dialog parte da quelle e riscrive solo quelle cambiate. */
  opzioniIniziali?: OpzioniIniziali | null;
}

/** Un prezzo o una percentuale: lo zero si vede come campo vuoto; un testo che non si legge resta NaN e ferma «Applica». */
function CampoStandard({ etichetta, valore, onValore, segnaposto }: {
  etichetta: string; valore: number; onValore: (n: number) => void; segnaposto: string;
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id} className="text-xs">{etichetta}</Label>
      <CampoDecimale id={id} value={valore === 0 ? null : valore} placeholder={segnaposto}
        onCommit={(n, nonSiLegge) => onValore(nonSiLegge ? Number.NaN : n ?? 0)} />
    </div>
  );
}

const eur = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" }).format(n);

export function ImpostaStandardSerramentiDialog({
  open, onOpenChange, companyId, famiglie, lineeIniziali, prezzoIniziale, opzioniIniziali,
}: Props) {
  const t = useT();
  const serramenti = useMemo(
    () => famiglie.filter((f) => (f.vertical ?? "").startsWith("serrament")),
    [famiglie],
  );

  // Parte dalle linee e dal prezzo di oggi. Prima partiva da una riga vuota, e
  // ogni linea che non si riscriveva veniva spenta in tutti i serramenti.
  const [linee, setLinee] = useState<LineaStandard[]>(() =>
    lineeIniziali && lineeIniziali.length > 0 ? lineeIniziali : [{ nome: "", materiale: "PVC", differenzaPct: 0 }],
  );
  const [prezzoAcquistoMq, setAcquisto] = useState(() => prezzoIniziale?.acquisto ?? 0);
  const [prezzoVenditaMq, setVendita] = useState(() => prezzoIniziale?.vendita ?? 0);
  // Anche le opzioni partono da com'è il listino: prima partivano da zero, e
  // «Applica» azzerava colore e vetro in tutti i serramenti.
  const [coloreStandard, setColoreStandard] = useState(() => opzioniIniziali?.coloreStandard ?? 0);
  const [coloreFuori, setColoreFuori] = useState(() => opzioniIniziali?.coloreFuori ?? 0);
  const [antisonoro, setAntisonoro] = useState(() => opzioniIniziali?.antisonoro ?? 0);
  const [antisfondamento, setAntisfondamento] = useState(() => opzioniIniziali?.antisfondamento ?? 0);
  const [selezionate, setSelezionate] = useState<Set<string> | null>(null);

  const applica = useStandardSerramenti();

  // Preselezione: i serramenti veri, non gli accessori; e non quelli con una
  // griglia di prezzi o a costo + ricarico, che questo strumento trasforma in
  // «al m², vendita diretta» (prima erano spuntati e cambiavano senza avviso).
  const scelte =
    selezionate ?? new Set(serramenti.filter((f) => !ACCESSORIO.test(f.nome) && !haPrezzoProprio(f)).map((f) => f.id));
  const sceltiConPrezzoProprio = serramenti.filter((f) => scelte.has(f.id) && haPrezzoProprio(f));

  const standard: StandardSerramenti = {
    linee,
    prezzoAcquistoMq,
    prezzoVenditaMq,
    colore: { standardPct: coloreStandard, fuoriStandardPct: coloreFuori },
    vetro: { antisonoroPct: antisonoro, antisfondamentoPct: antisfondamento },
  };

  const errori = validaStandard(standard);
  const avvisi = avvisiStandard(standard);
  const illeggibile = [
    prezzoAcquistoMq, prezzoVenditaMq, coloreStandard, coloreFuori, antisonoro, antisfondamento,
    ...linee.map((l) => l.differenzaPct),
  ].some(Number.isNaN);
  const righe = errori.length === 0 && !illeggibile ? anteprima(standard, 1200, 1400) : [];
  const m = margine(prezzoAcquistoMq, prezzoVenditaMq);

  const cambiaLinea = (i: number, patch: Partial<LineaStandard>) =>
    setLinee((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const salva = () => {
    // Solo le percentuali cambiate: le altre restano quelle di ogni prodotto.
    const prima = percentualiOpzioni({
      ...standard,
      colore: { standardPct: opzioniIniziali?.coloreStandard ?? 0, fuoriStandardPct: opzioniIniziali?.coloreFuori ?? 0 },
      vetro: { antisonoroPct: opzioniIniziali?.antisonoro ?? 0, antisfondamentoPct: opzioniIniziali?.antisfondamento ?? 0 },
    });
    const opzioni = Object.fromEntries(
      Object.entries(percentualiOpzioni(standard)).filter(([valore, pct]) => pct !== prima[valore]),
    );
    applica.mutate(
      { companyId, familyIds: [...scelte], standard, opzioni },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="h-4 w-4" aria-hidden="true" />
            {t("Imposta il listino infissi")}
          </DialogTitle>
          <DialogDescription>
            {t("Il prezzo si dichiara una volta per la configurazione base — bianco, vetro standard — e vale per tutte le tipologie scelte. Le altre linee e le opzioni si scostano in percentuale.")}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="flex-1 pr-4">
          <div className="space-y-6">
            {/* Linee */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">{t("Le tue linee")}</h3>
                  <p className="text-xs text-muted-foreground">
                    {t("Il modello di profilo. La prima è la base: le altre si scostano in percentuale (una linea più economica va con il meno, es. −8).")}
                  </p>
                </div>
                <Button
                  type="button" variant="outline" size="sm"
                  onClick={() => setLinee((p) => [...p, { nome: "", materiale: p[0]?.materiale ?? "", differenzaPct: 0 }])}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" /> {t("Aggiungi linea")}
                </Button>
              </div>
              {linee.map((l, i) => (
                <div key={i} className={cn("grid grid-cols-[1fr_140px_110px_40px] gap-2", i === 0 ? "items-end" : "items-start")}>
                  <div>
                    {i === 0 && <Label className="text-xs">{t("Nome")}</Label>}
                    <Input
                      value={l.nome}
                      placeholder={i === 0 ? t("es. Salamander 76") : t("es. Aluplast Ideal 5000")}
                      onChange={(e) => cambiaLinea(i, { nome: e.target.value })}
                    />
                  </div>
                  <div>
                    {i === 0 && <Label className="text-xs">{t("Materiale")}</Label>}
                    <Input
                      value={l.materiale ?? ""}
                      placeholder="PVC"
                      onChange={(e) => cambiaLinea(i, { materiale: e.target.value })}
                    />
                  </div>
                  <div>
                    {i === 0 && <Label className="text-xs">{t("Differenza %")}</Label>}
                    <CampoDecimale
                      aria-label={t("Differenza %")}
                      value={i === 0 ? 0 : l.differenzaPct}
                      disabled={i === 0}
                      title={i === 0 ? t("La prima linea è il riferimento") : undefined}
                      onCommit={(n, nonSiLegge) => cambiaLinea(i, { differenzaPct: nonSiLegge ? Number.NaN : n ?? 0 })}
                    />
                  </div>
                  <Button
                    type="button" variant="ghost" size="icon"
                    disabled={linee.length === 1}
                    aria-label={t("Togli la linea {nome}", { nome: l.nome || i + 1 })}
                    onClick={() => setLinee((p) => p.filter((_, idx) => idx !== i))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </section>

            <Separator />

            {/* Prezzo base */}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">{t("Prezzo al metro quadro della linea base")}</h3>
                {/* «Posa inclusa» e basta contava la posa due volte nei prodotti che
                    hanno anche la manodopera collegata (05/10/2026). */}
                <p className="text-xs text-muted-foreground">
                  {t("Configurazione bianco, vetro standard. Se la posa la aggiungi come manodopera, qui scrivi il prezzo senza posa.")}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 items-start">
                <CampoStandard etichetta={t("Acquisto €/mq")} valore={prezzoAcquistoMq} onValore={setAcquisto} segnaposto="180" />
                <CampoStandard etichetta={t("Vendita €/mq")} valore={prezzoVenditaMq} onValore={setVendita} segnaposto="600" />
                <div className="text-sm pt-9">
                  {t("Margine")} <span className="font-semibold">{prezzoVenditaMq > 0 && !Number.isNaN(m) ? `${(m * 100).toFixed(0)}%` : "—"}</span>
                </div>
              </div>
            </section>

            <Separator />

            {/* Opzioni */}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">{t("Quanto costano in più le opzioni")}</h3>
                <p className="text-xs text-muted-foreground">
                  {t("In percentuale sul prezzo, vendita e acquisto. Partono da quelle di oggi e si riscrivono solo quelle che cambi; a zero, in preventivo risultano gratis. Per gli altri valori: «Colori e varianti» nel menu della tipologia.")}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <CampoStandard etichetta={t("Colore standard %")} valore={coloreStandard} onValore={setColoreStandard} segnaposto="0" />
                <CampoStandard etichetta={t("Colore fuori standard %")} valore={coloreFuori} onValore={setColoreFuori} segnaposto="15" />
                <CampoStandard etichetta={t("Vetro antisonoro %")} valore={antisonoro} onValore={setAntisonoro} segnaposto="0" />
                <CampoStandard etichetta={t("Vetro antisfondamento %")} valore={antisfondamento} onValore={setAntisfondamento} segnaposto="0" />
              </div>
            </section>

            <Separator />

            {/* Tipologie */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">
                {t("Tipologie a cui applicarlo")} <span className="font-normal text-muted-foreground">{t("({size} su {n})", { size: scelte.size, n: serramenti.length })}</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("Tapparelle, zanzariere e cassonetti restano fuori: hanno prezzi loro. Anche quelle con una griglia di prezzi o a costo + ricarico partono non spuntate.")}
              </p>
              <div className="grid sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto border rounded-md p-2">
                {serramenti.map((f) => (
                  <label key={f.id} className="flex items-center gap-2 text-sm py-0.5">
                    <Checkbox
                      checked={scelte.has(f.id)}
                      onCheckedChange={(v) =>
                        setSelezionate(() => {
                          const next = new Set(scelte);
                          if (v) next.add(f.id); else next.delete(f.id);
                          return next;
                        })
                      }
                    />
                    <span className="truncate" title={f.nome}>{f.nome}</span>
                    {haPrezzoProprio(f) && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {f.modalita_prezzo_base === "griglia" ? t("griglia") : t("a ricarico")}
                      </span>
                    )}
                  </label>
                ))}
              </div>
              {sceltiConPrezzoProprio.length > 0 && (
                <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  {sceltiConPrezzoProprio.length === 1 ? t("1 tipologia scelta ha") : t("{n} tipologie scelte hanno", { n: sceltiConPrezzoProprio.length })}{" "}
                  {t("oggi una griglia di prezzi o il prezzo da costo + ricarico: diventano al metro quadro con il prezzo qui sopra.")}
                </p>
              )}
            </section>

            {/* Anteprima */}
            {righe.length > 0 && (
              <section className="rounded-lg border bg-muted/30 p-3">
                <h3 className="text-sm font-semibold mb-2">{t("Come viene una finestra 1200 × 1400 (1,68 mq)")}</h3>
                <div className="space-y-1 text-sm">
                  {righe.map((r) => (
                    <div key={r.linea} className="flex justify-between gap-3">
                      <span className="truncate">{r.linea}</span>
                      <span className="tabular-nums">
                        {eur(r.vendita)} <span className="text-muted-foreground">{t("· costo {acquisto} · margine {valore}%", { acquisto: eur(r.acquisto), valore: r.marginePct.toFixed(0) })}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(errori.length > 0 || avvisi.length > 0) && (
              <section className="space-y-1.5">
                {errori.map((e) => (
                  <p key={e} className="flex items-start gap-2 text-sm text-destructive">
                    <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />{e}
                  </p>
                ))}
                {errori.length === 0 && avvisi.map((a) => (
                  <p key={a} className="flex items-start gap-2 text-xs text-amber-700">
                    <TriangleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />{a}
                  </p>
                ))}
              </section>
            )}
          </div>
        </ScrollArea>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
          <Button
            onClick={salva}
            disabled={errori.length > 0 || illeggibile || scelte.size === 0 || applica.isPending}
          >
            {applica.isPending ? t("Applico…") : t("Applica a {size} tipologie", { size: scelte.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
