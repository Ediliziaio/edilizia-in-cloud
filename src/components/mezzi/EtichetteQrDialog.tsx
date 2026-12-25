/**
 * Etichette con il QR da attaccare ad attrezzi e mezzi, su fogli A4 adesivi.
 *
 * Due usi: le etichette degli attrezzi già registrati (codice, nome, QR), e le
 * etichette «vuote» con codici riservati in anticipo, da attaccare prima e
 * collegare dopo (scansionando un'etichetta libera si registra l'attrezzo con
 * quel codice). Il QR porta a /q/<codice>?c=<azienda>: dal telefono apre la
 * scheda all'ufficio e le azioni rapide a chi sta in cantiere.
 *
 * La stampa apre il foglio in una finestra a parte (dalla finestra di stampa
 * si può anche salvare in PDF): fogli standard 70×37 (24 per foglio) o
 * 52,5×29,7 (40 per foglio). A destra si vede l'etichetta com'è in stampa e
 * il foglio: se è già stato usato in parte si tocca la prima etichetta libera.
 */
import { useEffect, useMemo, useState } from "react";
import { Loader2, Printer, QrCode, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LinguetteFiltro } from "@/components/mezzi/LinguetteFiltro";
import { indirizzoQr, useRiservaEtichette } from "@/hooks/useMezzi";
import type { MezzoClasse } from "@/types/mezzi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface VoceEtichetta {
  id: string;
  codice: string | null;
  nome: string;
  sotto?: string | null;
  /** Tipo o categoria: diventa una linguetta, per sceglierne un gruppo in un colpo. */
  gruppo?: string | null;
}

const TUTTI = "";
type Formato = "grandi" | "piccole";

const FORMATI: Record<Formato, { label: string; colonne: number; righe: number; larghezza: number; altezza: number }> = {
  grandi: { label: "70 × 37 mm", colonne: 3, righe: 8, larghezza: 70, altezza: 37.125 },
  piccole: { label: "52,5 × 29,7 mm", colonne: 4, righe: 10, larghezza: 52.5, altezza: 29.7 },
};

interface Etichetta {
  codice: string;
  titolo: string;
  sotto: string | null;
}

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function qrDataUrl(testo: string): Promise<string> {
  const QRCode = await import("qrcode");
  return QRCode.toDataURL(testo, { margin: 0, width: 300, errorCorrectionLevel: "M", color: { dark: "#0f172a", light: "#ffffff" } });
}

/** Il foglio da stampare: HTML a sé, misure in millimetri, nessun margine di pagina. */
async function foglioHtml(etichette: Etichetta[], formato: Formato, azienda: string, companyId: string, salta: number): Promise<string> {
  const f = FORMATI[formato];
  const qr = await Promise.all(etichette.map((e) => qrDataUrl(indirizzoQr(e.codice, companyId))));
  const lato = f.altezza - 6;
  const vuote = '<div class="et" aria-hidden="true"></div>\n'.repeat(salta);
  const celle = vuote + etichette
    .map(
      (e, i) => `<div class="et">
  <img src="${qr[i]}" alt="" style="width:${lato}mm;height:${lato}mm" />
  <div class="tx">
    <div class="cod">${esc(e.codice)}</div>
    <div class="nome">${esc(e.titolo)}</div>
    ${e.sotto ? `<div class="sotto">${esc(e.sotto)}</div>` : ""}
    <div class="az">${esc(azienda)}</div>
  </div>
</div>`,
    )
    .join("\n");
  const perFoglio = f.colonne * f.righe;
  return `<!doctype html><html lang="it"><head><meta charset="utf-8" /><title>Etichette QR</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; }
  .foglio { display: grid; grid-template-columns: repeat(${f.colonne}, ${f.larghezza}mm); grid-auto-rows: ${f.altezza}mm; width: 210mm; }
  .et { display: flex; align-items: center; gap: 2mm; padding: 3mm; overflow: hidden; break-inside: avoid; }
  .et:nth-child(${perFoglio}n) { break-after: page; }
  .tx { min-width: 0; display: flex; flex-direction: column; gap: 0.6mm; }
  .cod { font-family: "SF Mono", Menlo, Consolas, monospace; font-weight: 700; font-size: ${formato === "grandi" ? 13 : 10}pt; letter-spacing: 0.3pt; }
  .nome { font-size: ${formato === "grandi" ? 8.5 : 7}pt; font-weight: 600; line-height: 1.15; max-height: 2.3em; overflow: hidden; }
  .sotto { font-size: 6.5pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .az { font-size: 6pt; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  @media screen { body { background: #e2e8f0; } .foglio { background: #fff; margin: 8mm auto; box-shadow: 0 2px 12px rgba(0,0,0,.15); } .et { outline: 1px dashed #cbd5e1; } }
</style></head><body><div class="foglio">${celle}</div>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 250); });</script>
</body></html>`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Attrezzi o mezzi tra cui scegliere (di solito quelli dell'elenco filtrato). */
  voci: VoceEtichetta[];
  /** Quelli già spuntati all'apertura (es. dalla scheda: uno solo). */
  preselezionati?: string[];
  classe: MezzoClasse;
  companyId: string;
  azienda: string;
}

export function EtichetteQrDialog({ open, onOpenChange, voci, preselezionati, classe, companyId, azienda }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <Contenuto
          voci={voci}
          preselezionati={preselezionati}
          classe={classe}
          companyId={companyId}
          azienda={azienda}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

/** L'etichetta com'è in stampa: stesse misure del foglio, in scala. */
function EtichettaVera({ etichetta, qr, formato, azienda }: { etichetta: Etichetta; qr: string | null; formato: Formato; azienda: string }) {
  const t = useT();
  const f = FORMATI[formato];
  const mm = formato === "grandi" ? 4.4 : 5;
  const pt = mm * 0.3528;
  const lato = (f.altezza - 6) * mm;
  const grande = formato === "grandi";
  return (
    // Sempre bianca, anche col tema scuro: è carta.
    <div className="mx-auto flex max-w-full items-center overflow-hidden rounded-md border border-slate-300 bg-[#fff] text-[#0f172a]"
      style={{ width: f.larghezza * mm, height: f.altezza * mm, padding: 3 * mm, gap: 2 * mm }}>
      {qr
        ? <img src={qr} alt={t("QR di {codice}", { codice: etichetta.codice })} style={{ width: lato, height: lato }} className="shrink-0" />
        : <span className="grid shrink-0 place-items-center rounded border border-dashed border-slate-300 text-slate-300" style={{ width: lato, height: lato }}><QrCode className="size-10" aria-hidden="true" /></span>}
      <div className="flex min-w-0 flex-col" style={{ gap: 0.6 * mm }}>
        <p className="font-mono font-bold leading-tight" style={{ fontSize: (grande ? 13 : 10) * pt }}>{etichetta.codice}</p>
        <p className="line-clamp-2 font-semibold leading-[1.15]" style={{ fontSize: (grande ? 8.5 : 7) * pt }}>{etichetta.titolo}</p>
        {etichetta.sotto && <p className="truncate text-[#475569]" style={{ fontSize: 6.5 * pt }}>{etichetta.sotto}</p>}
        <p className="truncate text-[#64748b]" style={{ fontSize: 6 * pt }}>{azienda}</p>
      </div>
    </div>
  );
}

function Contenuto({ voci, preselezionati, classe, companyId, azienda, onClose }: Omit<Props, "open" | "onOpenChange"> & { onClose: () => void }) {
  const t = useT();
  const conCodice = useMemo(() => voci.filter((v) => !!v.codice), [voci]);
  const [scheda, setScheda] = useState<"registrati" | "vuote">("registrati");
  const [scelti, setScelti] = useState<Set<string>>(
    () => new Set(preselezionati ?? conCodice.map((v) => v.id)),
  );
  const [cerca, setCerca] = useState("");
  const [gruppo, setGruppo] = useState(TUTTI);
  /** Quello che si sta guardando: l'ultimo toccato, altrimenti il primo scelto. */
  const [guardato, setGuardato] = useState<string | null>(null);
  /** Etichette già usate in cima al primo foglio. */
  const [salta, setSalta] = useState(0);
  const [quante, setQuante] = useState("24");
  const [formato, setFormato] = useState<Formato>("grandi");
  const [stampando, setStampando] = useState(false);
  const [anteprima, setAnteprima] = useState<{ codice: string; url: string } | null>(null);
  const riserva = useRiservaEtichette();

  const primo = scheda === "registrati"
    ? conCodice.find((v) => v.id === guardato) ?? conCodice.find((v) => scelti.has(v.id)) ?? conCodice[0]
    : null;
  useEffect(() => {
    const codice = primo?.codice;
    if (!codice) return;
    let vivo = true;
    void qrDataUrl(indirizzoQr(codice, companyId)).then((url) => {
      if (vivo) setAnteprima({ codice, url });
    });
    return () => {
      vivo = false;
    };
  }, [primo?.codice, companyId]);
  // Il QR vale solo per l'etichetta che si sta guardando adesso.
  const urlAnteprima = anteprima && primo?.codice === anteprima.codice ? anteprima.url : null;

  const nVuote = Math.max(0, Math.min(500, Math.floor(Number(quante) || 0)));
  const gruppi = [...new Set(conCodice.map((v) => v.gruppo).filter((g): g is string => !!g))];
  const q = cerca.trim().toLowerCase();
  const visibili = conCodice.filter((v) => (gruppo === TUTTI || v.gruppo === gruppo)
    && (!q || [v.nome, v.codice, v.sotto, v.gruppo].some((x) => x?.toLowerCase().includes(q))));
  const sceltiVisibili = visibili.filter((v) => scelti.has(v.id)).length;
  const tutti = visibili.length > 0 && sceltiVisibili === visibili.length;
  const scegli = (ids: string[], si: boolean) => setScelti((prima) => {
    const n = new Set(prima);
    for (const id of ids) if (si) n.add(id); else n.delete(id);
    return n;
  });

  const stampa = async () => {
    // La finestra si apre subito, nel clic: aperta dopo un'attesa il browser la blocca.
    const finestra = window.open("", "_blank");
    if (!finestra) {
      toast.error(t("Il browser ha bloccato la finestra di stampa: consenti i popup per questo sito."));
      return;
    }
    finestra.document.write("<p style='font-family:sans-serif;padding:24px'>Preparo le etichette…</p>");
    setStampando(true);
    try {
      let etichette: Etichetta[];
      if (scheda === "registrati") {
        etichette = conCodice
          .filter((v) => scelti.has(v.id))
          .map((v) => ({ codice: v.codice!, titolo: v.nome, sotto: v.sotto ?? null }));
      } else {
        const codici = await riserva.mutateAsync({ quante: nVuote, classe });
        etichette = codici.map((c): Etichetta => ({ codice: c, titolo: classe === "attrezzatura" ? "Attrezzatura" : "Mezzo", sotto: null }));
      }
      if (!etichette.length) throw new Error(t("Nessuna etichetta da stampare"));
      const html = await foglioHtml(etichette, formato, azienda, companyId, partenza);
      finestra.document.open();
      finestra.document.write(html);
      finestra.document.close();
      if (scheda === "vuote") toast.success(t("Riservati {n} codici: da {codice} a {codice2}", { n: etichette.length, codice: String(etichette[0].codice ?? ""), codice2: String(etichette[etichette.length - 1].codice ?? "") }));
      onClose();
    } catch (e) {
      finestra.close();
      if (!riserva.isError) toast.error(e instanceof Error ? e.message : t("Non sono riuscito a preparare le etichette"));
    } finally {
      setStampando(false);
    }
  };

  const f = FORMATI[formato];
  const perFoglio = f.colonne * f.righe;
  const partenza = Math.min(salta, perFoglio - 1);
  const quanteStampate = scheda === "registrati" ? conCodice.filter((v) => scelti.has(v.id)).length : nVuote;
  const fogli = Math.ceil((quanteStampate + partenza) / perFoglio);
  const mostrata: Etichetta | null = scheda === "vuote"
    ? { codice: `${classe === "attrezzatura" ? "ATT" : "MZ"}-…`, titolo: classe === "attrezzatura" ? "Attrezzatura" : "Mezzo", sotto: null }
    : primo ? { codice: primo.codice!, titolo: primo.nome, sotto: primo.sotto ?? null } : null;

  return (
    <DialogContent className="flex max-h-[92vh] max-w-lg flex-col gap-3 overflow-y-auto md:max-w-4xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><QrCode className="h-5 w-5 text-orange-500" aria-hidden="true" />{t("Etichette QR")}</DialogTitle>
        <DialogDescription className="max-sm:sr-only">
          {t("Si attaccano all'attrezzo: inquadrandole col telefono si apre la sua scheda, e chi è in cantiere segna dove lo lascia.")}
        </DialogDescription>
      </DialogHeader>

      <div className="grid min-h-0 gap-4 md:grid-cols-[minmax(0,1fr)_21rem]">
        {/* A sinistra: quali. */}
        <section aria-label={t("Quali etichette")} className="flex min-w-0 flex-col gap-2">
          <LinguetteFiltro label={t("Quali etichette")} scelta={scheda} onScegli={setScheda} voci={[
            { id: "registrati", nome: t("Di quelli registrati"), quanti: conCodice.length },
            { id: "vuote", nome: t("Vuote, da collegare") },
          ]} />
          {scheda === "registrati" ? conCodice.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{t("Niente da stampare in questo elenco.")}</p>
          ) : (
            <>
              {conCodice.length > 5 && (
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-9 pl-8 text-[13px]"
                    placeholder={t("Cerca nome o codice")} aria-label={t("Cerca nome o codice")} />
                </div>
              )}
              {gruppi.length > 1 && conCodice.length > 5 && (
                <LinguetteFiltro className="[&>button]:h-7 [&>button]:px-2 [&>button]:text-xs" label={t("Filtra per tipo")} scelta={gruppo} onScegli={setGruppo} voci={[
                  { id: TUTTI, nome: t("Tutti"), quanti: conCodice.length },
                  ...gruppi.map((g) => ({ id: g, nome: g, quanti: conCodice.filter((v) => v.gruppo === g).length })),
                ]} />
              )}
              <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/60 px-3 py-1.5">
                  <label className="flex cursor-pointer items-center gap-3 text-[13px] font-medium">
                    <Checkbox
                      checked={tutti ? true : sceltiVisibili > 0 ? "indeterminate" : false}
                      onCheckedChange={(c) => scegli(visibili.map((v) => v.id), !!c)}
                      aria-label={t("Tutti")}
                    />
                    {t("Tutti ({n})", { n: visibili.length })}
                  </label>
                  <span className="text-xs tabular-nums text-muted-foreground">{t("{size} scelti", { size: quanteStampate })}</span>
                </div>
                <ul className="h-[19rem] divide-y overflow-y-auto max-md:h-auto max-md:max-h-56">
                  {visibili.map((v) => (
                    <li key={v.id} className={cn("flex items-center", primo?.id === v.id && "bg-orange-50/70 dark:bg-orange-500/10")}>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-1.5 text-[13px] hover:bg-muted/50 max-md:py-2.5">
                        <Checkbox checked={scelti.has(v.id)} onCheckedChange={(c) => { scegli([v.id], !!c); setGuardato(v.id); }} />
                        <span className="w-[4.5rem] shrink-0 font-mono text-xs text-muted-foreground">{v.codice}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{v.nome}</span>
                        {v.sotto && <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">{v.sotto}</span>}
                      </label>
                    </li>
                  ))}
                  {visibili.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">{t("Niente corrisponde alla ricerca.")}</li>}
                </ul>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-sm text-muted-foreground">
                {t("Codici nuovi, riservati adesso: le attacchi agli attrezzi e, quando registri un attrezzo, scansioni la sua etichetta e il codice è già quello.")}
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="etichette-quante">{t("Quante")}</Label>
                  <Input id="etichette-quante" type="number" inputMode="numeric" min={1} max={500} value={quante} onChange={(e) => setQuante(e.target.value)} className="w-28" />
                </div>
                <p className="pb-2 text-xs text-muted-foreground">{t("Prefisso {prefisso}, da 1 a 500 per volta.", { prefisso: classe === "attrezzatura" ? "ATT" : "MZ" })}</p>
              </div>
            </div>
          )}
        </section>

        {/* A destra: come escono dalla stampante. */}
        <section aria-label={t("Anteprima")} className="min-w-0 space-y-3">
          <LinguetteFiltro label={t("Foglio")} scelta={formato} onScegli={(k) => { setFormato(k); setSalta(0); }}
            className="w-full [&>button]:flex-1 [&>button]:justify-center" voci={[
              { id: "grandi", nome: t("Grandi · {n} per foglio", { n: 24 }) },
              { id: "piccole", nome: t("Piccole · {n} per foglio", { n: 40 }) },
            ]} />
          {mostrata && <EtichettaVera etichetta={mostrata} qr={scheda === "registrati" ? urlAnteprima : null} formato={formato} azienda={azienda} />}
          <div className="flex items-start gap-3 max-md:hidden">
            <div role="group" aria-label={t("Da quale etichetta del foglio si parte")}
              className="grid h-[9.9rem] w-28 shrink-0 gap-px rounded border bg-slate-300 p-px dark:bg-slate-600" style={{ gridTemplateColumns: `repeat(${f.colonne}, 1fr)` }}>
              {Array.from({ length: perFoglio }, (_, i) => (
                <button key={i} type="button" aria-pressed={partenza === i} onClick={() => setSalta(i)}
                  aria-label={t("Parti dall'etichetta {n}", { n: i + 1 })}
                  className={cn("tap-compact !min-h-0 !min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                    i >= partenza && i < partenza + quanteStampate ? "bg-orange-300 hover:bg-orange-400 dark:bg-orange-500/70" : "bg-white hover:bg-orange-100 dark:bg-slate-800")} />
              ))}
            </div>
            <div className="min-w-0 space-y-1 text-[13px]">
              <p className="font-medium">{f.label}</p>
              <p className="text-xs text-muted-foreground">{t("Foglio già iniziato? Tocca la prima etichetta libera e si parte da lì.")}</p>
            </div>
          </div>
        </section>
      </div>

      <DialogFooter className="gap-2 sm:items-center">
        <span className="mr-auto text-[13px] text-muted-foreground max-sm:hidden" role="status">
          {quanteStampate === 0
            ? t("Scegli almeno un'etichetta da stampare.")
            : `${quanteStampate === 1 ? t("1 etichetta") : t("{n} etichette", { n: quanteStampate })} · ${fogli === 1 ? t("1 foglio") : t("{n} fogli", { n: fogli })}`}
        </span>
        <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
        <Button onClick={stampa} disabled={stampando || quanteStampate === 0}>
          {stampando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
          {t("Stampa")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
