/**
 * Abachi di serramenti, stanze e pareti con le quantità della planimetria.
 */
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { abacoPareti, abacoSerramenti, abacoStanze, csvPareti, csvSerramenti, csvStanze, riepilogoControtelai, riepilogoOscuranti, type RigaSerramento } from "@/lib/planimetrie/abachi";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { calcolaQuantita, type MappaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const n2 = (v: number) => v.toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function scaricaCsv(nome: string, testo: string) {
  const url = URL.createObjectURL(new Blob([testo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const COLORE_STATO: Record<string, string> = {
  Nuovo: "border-red-300 text-red-700",
  "Da demolire": "border-amber-300 text-amber-800",
};

export type SchedaAbaco = "serramenti" | "finestre" | "stanze" | "pareti";

export function AbachiPianta({ documento, livelloId, ambito, titolo, iniziale = "serramenti", inDialogo = false, quantita }: {
  documento: Planimetria; livelloId: string; ambito: string; titolo: string;
  iniziale?: SchedaAbaco;
  inDialogo?: boolean;
  quantita?: MappaQuantita;
}) {
  const t = useT();
  const rilievi = (r: RigaSerramento) => [
    r.superficieApribileMq !== undefined && `${t("Superficie apribile (m²)")} · ${n2(r.superficieApribileMq)}`,
    r.superficieIlluminanteMq !== undefined && `${t("Superficie illuminante (m²)")} · ${n2(r.superficieIlluminanteMq)}`,
    r.luceNettaCm !== undefined && `${t("Luce netta misurata (cm)")} · ${n2(r.luceNettaCm)}`,
  ].filter(Boolean).join(" · ");
  const [scheda, setScheda] = useState<SchedaAbaco>(iniziale);
  const tuttiSerramenti = useMemo(() => abacoSerramenti(documento, livelloId, ambito), [documento, livelloId, ambito]);
  const finestre = useMemo(() => tuttiSerramenti.filter(r => r.tipoApertura === "finestra" || r.tipoApertura === "portafinestra"), [tuttiSerramenti]);
  const serramenti = scheda === "finestre" ? finestre : tuttiSerramenti;
  const controtelai = useMemo(() => riepilogoControtelai(serramenti), [serramenti]);
  const oscuranti = useMemo(() => riepilogoOscuranti(serramenti), [serramenti]);
  const q = useMemo(() => quantita ?? calcolaQuantita(documento), [documento, quantita]);
  const stanze = useMemo(() => abacoStanze(documento, livelloId, ambito, q), [documento, livelloId, ambito, q]);
  const pareti = useMemo(() => abacoPareti(documento, livelloId, ambito, q), [documento, livelloId, ambito, q]);
  const base = (titolo || "pianta").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase();
  const totale = (k: "pavimentoMq" | "paretiNetteMq" | "battiscopaMl" | "volumeMc") => stanze.reduce((s, r) => s + r[k], 0);

  if (!inDialogo && tuttiSerramenti.length === 0 && stanze.length === 0 && pareti.length === 0) return null;
  return (
    <section className="space-y-3">
      {!inDialogo && <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground max-md:text-[13px] max-md:normal-case max-md:tracking-normal max-md:text-foreground">
        {t("Abachi")}
      </h2>}
      <Card>
        <CardContent className="p-0">
          <Tabs value={scheda} onValueChange={v => setScheda(v as SchedaAbaco)}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
              <TabsList className="h-auto flex-wrap justify-start">
                <TabsTrigger value="serramenti">{t("Porte e finestre ({n})", { n: tuttiSerramenti.length })}</TabsTrigger>
                <TabsTrigger value="finestre">{t("Finestre ({n})", { n: finestre.length })}</TabsTrigger>
                <TabsTrigger value="stanze">{t("Pavimenti ({n})", { n: stanze.length })}</TabsTrigger>
                <TabsTrigger value="pareti">{t("Pareti ({n})", { n: pareti.length })}</TabsTrigger>
              </TabsList>
            </div>

            {(scheda === "serramenti" || scheda === "finestre") && <TabsContent value={scheda} className="m-0">
              <div className="flex justify-end px-3 py-2">
                <Button size="sm" variant="outline" disabled={!serramenti.length} onClick={() => scaricaCsv(`${base}-${scheda}.csv`, csvSerramenti(serramenti))}>
                  <Download className="mr-1.5 h-4 w-4" />{t("Scarica CSV")}
                </Button>
              </div>
              {!serramenti.length && <p className="px-3 pb-3 text-sm text-muted-foreground">{scheda === "finestre" ? t("Nessuna finestra o portafinestra in questo disegno.") : t("Nessun serramento in questo disegno.")}</p>}
              {/* telefono: una scheda per serramento, niente tabella larga */}
              <ul className="elenco-telefono divide-y md:hidden">
                {serramenti.map((r) => (
                  <li key={r.id} className="space-y-1 px-3 py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{r.codice} <span className="font-normal text-muted-foreground">· {r.tipo}{r.sistema !== "—" ? ` · ${r.sistema}${r.ante > 1 ? `, ${r.ante} ante` : ""}` : r.manovra ? ` · ${r.manovra}` : ""}</span></p>
                      <Badge variant="outline" className={COLORE_STATO[r.stato] ?? ""}>{r.stato}</Badge>
                    </div>
                    <p className={`text-xs tabular-nums ${r.stimata ? "italic text-primary" : "text-muted-foreground"}`}>
                      {r.stimata && "≈ "}{r.larghezza} × {r.altezza} cm{r.davanzale ? ` · ${t("davanzale {davanzale}", { davanzale: String(r.davanzale ?? "") })}` : ""} · {t("Vano lordo")} {n2(r.superficieMq)} m² {rilievi(r)}{r.controtelaio.larghezza ? ` · ${t("controtelaio {larghezza} × {altezza}", { larghezza: String(r.controtelaio.larghezza ?? ""), altezza: String(r.controtelaio.altezza ?? "") })}` : ""}{r.oscurante !== "—" ? ` · ${r.oscurante}` : ""}{r.cassonetto !== "—" ? ` · ${r.cassonetto}` : ""}{r.zanzariera !== "—" ? ` · ${r.zanzariera}` : ""}{r.stanze ? ` · ${r.stanze}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="overflow-x-auto max-md:hidden">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-3 py-2 font-medium">{t("Codice")}</th><th className="px-3 py-2 font-medium">{t("Tipo")}</th>
                      <th className="px-3 py-2 font-medium">{t("Sistema")}</th><th className="px-3 py-2 text-right font-medium">{t("L × H cm")}</th><th className="px-3 py-2 text-right font-medium">{t("Controtelaio")}</th>
                      <th className="px-3 py-2 font-medium">{t("Oscurante")}</th><th className="px-3 py-2 text-right font-medium">{t("Davanzale")}</th><th className="px-3 py-2 text-right font-medium">{t("Vano lordo")} m²</th><th className="px-3 py-2 font-medium">{t("Misure rilevate")}</th>
                      <th className="px-3 py-2 font-medium">{t("Stanze")}</th><th className="px-3 py-2 font-medium">{t("Stato")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serramenti.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="px-3 py-2 font-semibold tabular-nums">{r.codice}</td>
                        <td className="px-3 py-2">{r.tipo}</td>
                        <td className="px-3 py-2 text-muted-foreground">{r.sistema !== "—" ? `${r.sistema}${r.ante > 1 ? ` · ${t("{n} ante", { n: r.ante })}` : ""}` : r.manovra}</td>
                        <td className={`px-3 py-2 text-right tabular-nums ${r.stimata ? "italic text-primary" : ""}`} title={r.stimata ? t("Misure stimate: da controllare") : undefined}>
                          {r.stimata && "≈ "}{r.larghezza} × {r.altezza}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground" title={r.controtelaio.speciale ? t("Controtelaio speciale per porta a scomparsa") : r.anta ? t("Anta {anta} cm", { anta: String(r.anta ?? "") }) : undefined}>{r.controtelaio.larghezza ? `${r.controtelaio.larghezza} × ${r.controtelaio.altezza}${r.controtelaio.speciale ? " ★" : ""}` : "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground" title={[r.cassonetto !== "—" ? t("Cassonetto: {cassonetto}", { cassonetto: r.cassonetto }) : "", r.zanzariera !== "—" ? r.zanzariera : ""].filter(Boolean).join(" · ") || undefined}>{r.oscurante}{r.zanzariera !== "—" ? <span className="block text-xs">{r.zanzariera}</span> : null}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.davanzale || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.superficieMq)}</td><td className="px-3 py-2">{rilievi(r) || "—"}</td>
                        <td className="px-3 py-2">{r.stanze}</td>
                        <td className="px-3 py-2"><Badge variant="outline" className={COLORE_STATO[r.stato] ?? ""}>{r.stato}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {controtelai.length > 0 && (
                <div className="border-t px-3 py-2.5 text-xs">
                  <p className="mb-1 font-semibold uppercase tracking-wide text-muted-foreground">{t("Controtelai da ordinare (serramenti nuovi)")}</p>
                  <ul className="grid gap-x-4 gap-y-0.5 tabular-nums sm:grid-cols-2">
                    {controtelai.map((c) => <li key={c.descrizione}><span className="font-semibold">{c.numero} ×</span> {c.descrizione}</li>)}
                  </ul>
                </div>
              )}
              {oscuranti.length > 0 && (
                <div className="border-t px-3 py-2.5 text-xs">
                  <p className="mb-1 font-semibold uppercase tracking-wide text-muted-foreground">{t("Oscuranti, cassonetti e zanzariere da ordinare (serramenti nuovi)")}</p>
                  <ul className="grid gap-x-4 gap-y-0.5 tabular-nums sm:grid-cols-2">
                    {oscuranti.map((c) => <li key={c.descrizione}><span className="font-semibold">{c.numero} ×</span> {c.descrizione}</li>)}
                  </ul>
                </div>
              )}
            </TabsContent>}

            <TabsContent value="stanze" className="m-0">
              <div className="flex justify-end px-3 py-2">
                <Button size="sm" variant="outline" disabled={!stanze.length} onClick={() => scaricaCsv(`${base}-pavimenti.csv`, csvStanze(stanze))}>
                  <Download className="mr-1.5 h-4 w-4" />{t("Scarica CSV")}
                </Button>
              </div>
              <ul className="elenco-telefono divide-y md:hidden">
                {stanze.map((r) => (
                  <li key={r.id} className="space-y-1.5 px-3 py-2.5 text-sm">
                    <p className="font-medium">{r.nome}{r.stimata && <span className="ml-1 text-primary" title={t("Misure stimate")}>≈</span>}{r.finiture !== "—" && <span className="ml-1 text-xs font-normal text-muted-foreground">· {r.finiture}</span>}</p>
                    <p className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
                      <span>{t("Pavimento {pavimentoMq} m²", { pavimentoMq: n2(r.pavimentoMq) })}</span><span>{t("Perimetro {perimetroMl} m", { perimetroMl: n2(r.perimetroMl) })}</span>
                      <span>{t("Pareti nette {paretiNetteMq} m²", { paretiNetteMq: n2(r.paretiNetteMq) })}</span><span>{t("Volume {volumeMc} m³", { volumeMc: n2(r.volumeMc) })}</span>
                      <span>{t("Altezza {altezzaCm} cm", { altezzaCm: String(r.altezzaCm ?? "") })}</span><span>{t("Battiscopa {battiscopaMl} m", { battiscopaMl: n2(r.battiscopaMl) })}</span>
                      {r.rivestimentoMq != null && <span>{t("Rivestimento {rivestimentoMq} m²", { rivestimentoMq: n2(r.rivestimentoMq) })}</span>}
                    </p>
                  </li>
                ))}
                <li className="grid grid-cols-2 gap-x-3 bg-muted/40 px-3 py-2 text-xs font-semibold tabular-nums">
                  <span>{t("Totale pavimento {valore} m²", { valore: n2(totale("pavimentoMq")) })}</span><span>{t("Volume {valore} m³", { valore: n2(totale("volumeMc")) })}</span>
                </li>
              </ul>
              <div className="overflow-x-auto max-md:hidden">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-3 py-2 font-medium">{t("Stanza")}</th><th className="px-3 py-2 text-right font-medium">{t("Pavimento m²")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("Perimetro m")}</th><th className="px-3 py-2 text-right font-medium">{t("Pareti nette m²")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("Altezza")}</th><th className="px-3 py-2 text-right font-medium">{t("Volume m³")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("Battiscopa m")}</th><th className="px-3 py-2 text-right font-medium">{t("Rivestimento m²")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stanze.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="px-3 py-2">
                          <p className="font-medium">{r.nome}{r.stimata && <span className="ml-1 text-primary" title={t("Misure stimate")}>≈</span>}</p>
                          {r.finiture !== "—" && <p className="text-xs text-muted-foreground">{r.finiture}</p>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.pavimentoMq)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.perimetroMl)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.paretiNetteMq)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.altezzaCm} cm</td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.volumeMc)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{n2(r.battiscopaMl)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.rivestimentoMq == null ? "—" : n2(r.rivestimentoMq)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t bg-muted/40 font-semibold">
                      <td className="px-3 py-2">{t("Totale")}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{n2(totale("pavimentoMq"))}</td>
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-right tabular-nums">{n2(totale("paretiNetteMq"))}</td>
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-right tabular-nums">{n2(totale("volumeMc"))}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{n2(totale("battiscopaMl"))}</td>
                      <td className="px-3 py-2" />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="px-3 py-2 text-xs text-muted-foreground">{t("Le superfici sono misurate al filo interno. Nel calcolo delle pareti nette si detraggono i vani oltre 4 m².")}</p>
            </TabsContent>

            <TabsContent value="pareti" className="m-0">
              <div className="flex justify-end px-3 py-2">
                <Button size="sm" variant="outline" disabled={!pareti.length} onClick={() => scaricaCsv(`${base}-pareti.csv`, csvPareti(pareti))}>
                  <Download className="mr-1.5 h-4 w-4" />{t("Scarica CSV")}
                </Button>
              </div>
              {!pareti.length ? <p className="px-3 pb-3 text-sm text-muted-foreground">{t("Nessuna parete in questo disegno.")}</p> : <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th scope="col" className="px-3 py-2 font-medium">{t("Parete")}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{t("Stato")}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t("Lunghezza all’asse (m)")}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t("Altezza (cm)")}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t("Spessore (cm)")}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t("Superficie netta (m²)")}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t("Volume (m³)")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pareti.map(r => <tr className="border-b last:border-0" key={r.id}>
                      <th scope="row" className="px-3 py-2 text-left font-medium">
                        <span className="whitespace-nowrap">{r.codice} · {r.tipo}</span>
                        {r.funzioneDaVerificare && <p className="text-xs font-normal text-orange-800">{t("Tipo da verificare")}</p>}
                      </th>
                      <td className="px-3 py-2"><Badge variant="outline" className={COLORE_STATO[r.stato] ?? ""}>{r.stato}</Badge></td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{r.stimata && <span title={t("Misure stimate")}>≈ </span>}{n2(r.lunghezzaMl)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.altezzaCm.toLocaleString(intlCampo())}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.spessoreCm.toLocaleString(intlCampo())}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{n2(r.superficieMq)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{n2(r.volumeMc)}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
              <p className="px-3 py-2 text-xs text-muted-foreground">{t("Il computo usa queste superfici e detrae i vani oltre 4 m².")}</p>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </section>
  );
}
