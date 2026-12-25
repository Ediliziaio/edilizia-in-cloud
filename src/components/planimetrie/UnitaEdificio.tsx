/**
 * Le unità dell'edificio nella scheda della pianta (condomini, bifamiliari, box): superfici,
 * millesimi proposti, listino (prezzo al mq e stato) e la scheda PDF di ogni unità.
 * Il listino si salva come una nuova versione della pianta (con la nota «Listino unità»).
 */
import { Fragment, useMemo, useState } from "react";
import { FileDown, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useSalvaVersionePlanimetria } from "@/lib/planimetrie/archivio";
import { esportaSvg, vistaDaPlanimetria } from "@/lib/planimetrie/esporta";
import { conVendita, NOMI_STATO_VENDITA, riepilogoVendite, unitaDellEdificio, type Unita } from "@/lib/planimetrie/unita";
import { STATI_VENDITA, type Planimetria, type StatoVendita, type VenditaUnita } from "../../../shared/planimetrie/modello.ts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  documento: Planimetria;
  titolo: string;
  planimetriaId: string;
  versione: number;
  /** Utente in sola lettura: il listino si guarda e basta. */
  sola?: boolean;
  /** Prezzi, trattative e incassi: solo a chi vede i preventivi. */
  prezzi?: boolean;
  /** Cambiare prezzi e vendite: solo a chi modifica i preventivi. */
  modificaPrezzi?: boolean;
}

const euro = (v: number) => v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const mq = (v: number) => `${v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })} m²`;
const COLORE_STATO: Record<StatoVendita, string> = { libera: "border-emerald-300 text-emerald-800", prenotata: "border-orange-300 text-orange-800", venduta: "border-slate-300 text-slate-600" };

async function pngDaSvg(svg: string, larghezza = 1600): Promise<Uint8Array> {
  const img = new Image();
  await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error("Pianta non disegnata.")); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  const c = document.createElement("canvas");
  c.width = larghezza;
  c.height = Math.round((larghezza * (img.naturalHeight || 1)) / (img.naturalWidth || 1));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const b = await new Promise<Blob>((ok, ko) => c.toBlob((x) => (x ? ok(x) : ko(new Error("Immagine non creata."))), "image/png"));
  return new Uint8Array(await b.arrayBuffer());
}

export function UnitaEdificio({ documento, titolo, planimetriaId, versione, sola = false, prezzi = true, modificaPrezzi = true }: Props) {
  const t = useT();
  const scrive = !sola && modificaPrezzi;
  const { effectiveCompany } = useAuth();
  const salva = useSalvaVersionePlanimetria();
  const [bozza, setBozza] = useState<Record<string, VenditaUnita>>({});
  const [pdf, setPdf] = useState<string | null>(null);
  const conBozza = useMemo(() => Object.entries(bozza).reduce((d, [s, v]) => conVendita(d, s, v), documento), [documento, bozza]);
  const unita = useMemo(() => unitaDellEdificio(conBozza), [conBozza]);
  if (unita.length < 2) return null;

  const cambia = (u: Unita, campi: VenditaUnita) => setBozza((b) => ({ ...b, [u.sigla]: { ...u.vendita, ...b[u.sigla], ...campi } }));
  const rv = riepilogoVendite(unita);
  const numero = (testo: string) => { const v = Number(testo.replace(/\./g, "").replace(",", ".")); return Number.isFinite(v) && v > 0 ? Math.round(v) : undefined; };
  const campoEuro = (u: Unita, campo: "prezzoPattuito" | "caparra" | "incassato", etichetta: string) => (
    <label className="space-y-0.5">
      <span className="block text-[11px] text-muted-foreground">{etichetta}</span>
      <Input className="h-8 w-28 text-right" inputMode="decimal" key={`${u.sigla}-${campo}-${u.vendita[campo] ?? ""}`} defaultValue={u.vendita[campo] ? String(u.vendita[campo]) : ""} placeholder="€"
        onBlur={(e) => { const n = numero(e.target.value); if (n !== u.vendita[campo]) cambia(u, { [campo]: n }); }} />
    </label>
  );
  const campoData = (u: Unita, campo: "dataPreliminare" | "dataRogito", etichetta: string) => (
    <label className="space-y-0.5">
      <span className="block text-[11px] text-muted-foreground">{etichetta}</span>
      <Input type="date" className="h-8 w-36" value={u.vendita[campo] ?? ""} onChange={(e) => cambia(u, { [campo]: e.target.value || undefined })} />
    </label>
  );

  const salvaListino = async () => {
    try {
      await salva.mutateAsync({ planimetriaId, documento: conBozza, origine: "manuale", nota: "Listino unità", versioneAttesa: versione });
      setBozza({});
      toast.success(t("Listino salvato"));
    } catch (e) {
      toast.error(t("Listino non salvato"), { description: messaggioErrore(e) });
    }
  };

  const scheda = async (u: Unita) => {
    setPdf(u.sigla);
    try {
      const piante: Array<{ piano: string; png: Uint8Array }> = [];
      for (const livelloId of [...new Set(u.locali.map((l) => l.livelloId))]) {
        const v = vistaDaPlanimetria(conBozza, { modo: "fatto", livelloId });
        // solo le stanze dell'unità: le altre restano bianche (muri e porte si vedono)
        const ids = new Set(u.locali.filter((l) => l.livelloId === livelloId).map((l) => l.id));
        const { aree: _esterni, ...senzaEsterni } = v;
        const solo = { ...senzaEsterni, locali: v.locali.filter((l) => ids.has(l.id)) };
        const svg = esportaSvg(solo, { scala: 50, stile: "presentazione", sfondo: "bianco" }).svg;
        piante.push({ piano: u.locali.find((l) => l.livelloId === livelloId)!.livello, png: await pngDaSvg(svg) });
      }
      const { pdfSchedaUnita } = await import("@/lib/planimetrie/unitaPdf");
      const dati = await pdfSchedaUnita({ titolo, azienda: effectiveCompany?.name ?? undefined, unita: prezzi ? u : { ...u, prezzo: null, residuo: null, vendita: { stato: u.vendita.stato } }, piante });
      const url = URL.createObjectURL(new Blob([new Uint8Array(dati).buffer as ArrayBuffer], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${titolo.replace(/[^\w-]+/g, "-").toLowerCase()}-${u.sigla.replace(/[^\w-]+/g, "-").toLowerCase()}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      toast.error(t("Scheda non creata"), { description: messaggioErrore(e) });
    } finally {
      setPdf(null);
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{t("Unità, millesimi e listino")}</h2>
        {scrive && Object.keys(bozza).length > 0 && (
          <Button size="sm" onClick={salvaListino} disabled={salva.isPending}>
            {salva.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            {t("Salva il listino")}
          </Button>
        )}
      </div>
      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-left">{t("Unità")}</th>
                <th className="p-2 text-left">{t("Piani")}</th>
                <th className="p-2 text-right">{t("Netta")}</th>
                <th className="p-2 text-right">{t("Commerciale")}</th>
                <th className="p-2 text-right">{t("Millesimi")}</th>
                {prezzi && <th className="p-2 text-right">€/m²</th>}
                {prezzi && <th className="p-2 text-right">{t("Prezzo")}</th>}
                <th className="p-2 text-left">{t("Stato")}</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {unita.map((u) => (
                <Fragment key={u.sigla}>
                <tr className={prezzi && u.vendita.stato && u.vendita.stato !== "libera" ? "" : "border-b"}>
                  <td className="p-2 font-medium">{u.sigla}</td>
                  <td className="p-2 text-xs text-muted-foreground">{u.piani.join(", ")}</td>
                  <td className="p-2 text-right tabular-nums">{mq(u.mqNetti)}</td>
                  <td className="p-2 text-right tabular-nums">{mq(u.mqCommerciali)}</td>
                  <td className="p-2 text-right tabular-nums">{u.millesimi.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })}</td>
                  {prezzi && <td className="p-2 text-right">
                    <Input disabled={!scrive} className="ml-auto h-8 w-24 text-right" inputMode="decimal" key={`${u.sigla}-${u.vendita.prezzoMq ?? ""}`} defaultValue={u.vendita.prezzoMq ? String(u.vendita.prezzoMq) : ""} placeholder="—"
                      aria-label={t("Prezzo al metro quadro di {sigla}", { sigla: String(u.sigla ?? "") })}
                      onBlur={(e) => { const v = Number(e.target.value.replace(/\./g, "").replace(",", ".")); const nuovo = Number.isFinite(v) && v > 0 ? Math.round(v) : undefined; if (nuovo !== u.vendita.prezzoMq) cambia(u, { prezzoMq: nuovo }); }} />
                  </td>}
                  {prezzi && <td className="p-2 text-right tabular-nums">{u.prezzo ? euro(u.prezzo) : "—"}</td>}
                  <td className="p-2">
                    <Select disabled={!scrive} value={u.vendita.stato ?? "libera"} onValueChange={(v) => cambia(u, { stato: v as StatoVendita })}>
                      <SelectTrigger className="h-8 w-32" aria-label={t("Stato di {sigla}", { sigla: String(u.sigla ?? "") })}>
                        <Badge variant="outline" className={COLORE_STATO[u.vendita.stato ?? "libera"]}>{NOMI_STATO_VENDITA[u.vendita.stato ?? "libera"]}</Badge>
                      </SelectTrigger>
                      <SelectContent>{STATI_VENDITA.map((s) => <SelectItem key={s} value={s}>{NOMI_STATO_VENDITA[s]}</SelectItem>)}</SelectContent>
                    </Select>
                  </td>
                  <td className="p-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => scheda(u)} disabled={pdf === u.sigla} title={t("Scheda PDF dell'unità")}>
                      {pdf === u.sigla ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                    </Button>
                  </td>
                </tr>
                {prezzi && u.vendita.stato && u.vendita.stato !== "libera" && (
                  <tr className="border-b bg-muted/20">
                    <td colSpan={9} className="px-2 pb-2">
                      <fieldset disabled={!scrive} className="flex flex-wrap items-end gap-2">
                        <label className="space-y-0.5">
                          <span className="block text-[11px] text-muted-foreground">{t("Acquirente")}</span>
                          <Input className="h-8 w-44" key={`${u.sigla}-acq-${u.vendita.acquirente ?? ""}`} defaultValue={u.vendita.acquirente ?? ""} placeholder={t("Nome e cognome")}
                            onBlur={(e) => { if (e.target.value.trim() !== (u.vendita.acquirente ?? "")) cambia(u, { acquirente: e.target.value }); }} />
                        </label>
                        {campoEuro(u, "prezzoPattuito", t("Prezzo pattuito"))}
                        {campoEuro(u, "caparra", t("Caparra"))}
                        {campoEuro(u, "incassato", t("Incassato in tutto"))}
                        {campoData(u, "dataPreliminare", t("Preliminare"))}
                        {campoData(u, "dataRogito", t("Rogito"))}
                        {u.residuo != null && <span className="pb-1.5 text-xs">{t("Da incassare")} <span className="font-semibold tabular-nums">{euro(u.residuo)}</span></span>}
                      </fieldset>
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        {t("Commerciale: superfici nette con balconi e terrazzi al 30%, cantine al 25%, box al 50%; nelle mansarde la parte sotto 1,50 m al 30%. Millesimi proposti in proporzione, da far verificare a un tecnico.")}
      </p>
      {prezzi && rv.listino > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {([["Listino", rv.listino], ["Venduto", rv.venduto], ["Prenotato", rv.prenotato], ["Incassato", rv.incassato], ["Da incassare", rv.daIncassare]] as const).map(([n, v]) => (
            <div key={n} className="rounded-md border p-2"><p className="text-[11px] text-muted-foreground">{t(n)}</p><p className="font-semibold tabular-nums">{euro(v)}</p></div>
          ))}
        </div>
      )}
    </section>
  );
}
