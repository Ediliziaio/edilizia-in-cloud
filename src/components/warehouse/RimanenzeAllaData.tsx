import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { excelRimanenze, giornoIt, leggiRimanenze, pdfTavola, scaricaExcel, tavolaRimanenze } from "@/lib/magazzino/stampaRimanenze";
import { oggiRoma } from "@/lib/opportunitaAgenda";

interface Props {
  companyId: string;
  /** Un solo deposito; senza, tutta l'azienda (il totale del bilancio). */
  magazzino?: { id: string; nome: string } | null;
  dataIniziale?: string;
  onClose: () => void;
}

/** Quanto c'era in magazzino a una data, e quanto valeva: si guarda, si stampa, si porta in Excel. */
export default function RimanenzeAllaData({ companyId, magazzino = null, dataIniziale, onClose }: Props) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const oggi = oggiRoma();
  const [data, setData] = useState(dataIniziale && dataIniziale < oggi ? dataIniziale : oggi);
  const [lavora, setLavora] = useState(false);
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi;
  const q = useQuery({
    queryKey: ["warehouse", "rimanenze-al", companyId, user?.id, magazzino?.id ?? null, data],
    enabled: valida, staleTime: 0, retry: false,
    queryFn: () => leggiRimanenze(companyId, data, magazzino?.id ?? null),
  });
  const r = valida ? q.data : undefined;
  const senza = r?.righe.filter((x) => x.senza_costo) ?? [];
  const azienda = effectiveCompany?.name ?? "";
  const nome = `Rimanenze_magazzino_${data}`;
  async function esporta(tipo: "pdf" | "excel") {
    if (!r || lavora) return;
    setLavora(true);
    try {
      if (tipo === "pdf") (await pdfTavola(tavolaRimanenze(r, azienda, magazzino?.nome ?? null))).save(`${nome}.pdf`);
      else await scaricaExcel(await excelRimanenze(r, azienda, magazzino?.nome ?? null), `${nome}.xlsx`);
    } catch { toast.error(t("File non creato. Riprova.")); } finally { setLavora(false); }
  }
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent struttura="scorrevole" className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Rimanenze a una data")}{magazzino ? ` · ${magazzino.nome}` : ""}</DialogTitle>
          <DialogDescription>{t("Le stesse righe che usano la contabilità e il controllo di gestione.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
            <label className="text-sm font-medium">{t("Situazione al")}
              <Input type="date" className="mt-1 h-9 w-40" max={oggi} value={data} onChange={(e) => setData(e.target.value)} />
            </label>
            {r && <dl className="flex flex-wrap gap-x-5 text-sm">
              <div><dt className="text-xs text-muted-foreground">{t("Valore")}</dt><dd className="font-semibold tabular-nums">{r.valore === null ? "—" : formatCurrency(r.valore)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t("Articoli")}</dt><dd className="font-semibold tabular-nums">{r.articoli}</dd></div>
              {r.senza_costo !== null && <div><dt className="text-xs text-muted-foreground">{t("Senza costo")}</dt><dd className="font-semibold tabular-nums">{r.senza_costo}</dd></div>}
            </dl>}
          </div>
          {!valida ? <p role="alert" className="text-sm text-destructive">{t("Scegli una data fino a oggi.")}</p>
            : q.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Calcolo le rimanenze…")}</p>
            : q.isError ? <p role="alert" className="text-sm text-destructive">{t("Rimanenze non lette.")} <Button variant="outline" size="sm" onClick={() => void q.refetch()}>{t("Riprova")}</Button></p>
            : r && <>
              {r.parziale && <p className="text-sm text-muted-foreground">{t("Vedi solo i magazzini a cui sei assegnato: non è il totale dell'azienda.")}</p>}
              {!r.costi_visibili && <p className="text-sm text-muted-foreground">{t("Importi non visibili con i tuoi permessi")}</p>}
              {senza.length > 0 && <details className="rounded-lg border border-orange-200 px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">{t("Articoli senza costo: {n}. Contano zero nel totale.", { n: senza.length })}</summary>
                <ul className="mt-1 max-h-40 overflow-y-auto">{senza.map((x) => <li key={x.id} className="py-0.5">{[x.nome, x.codice, x.magazzino].filter(Boolean).join(" · ")}</li>)}</ul>
              </details>}
              {r.righe.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{t("Al {data} il magazzino era vuoto.", { data: giornoIt(data) })}</p>
                : <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr>
                      <th className="px-3 py-1.5 font-medium">{t("Articolo")}</th><th className="px-3 py-1.5 text-right font-medium">{t("Quantità")}</th>
                      <th className="px-3 py-1.5 text-right font-medium max-sm:hidden">{t("Costo medio")}</th><th className="px-3 py-1.5 text-right font-medium">{t("Valore")}</th>
                    </tr></thead>
                    <tbody>{r.righe.map((x) => <tr key={x.id} className="border-t">
                      <td className="px-3 py-1"><span className="font-medium">{x.nome}</span> <span className="text-xs text-muted-foreground max-sm:block">{[x.codice, magazzino ? null : x.magazzino].filter(Boolean).join(" · ")}</span></td>
                      <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{Number(x.quantita).toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} {x.unita ?? ""}</td>
                      <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums max-sm:hidden">{x.costo === null || x.senza_costo ? "—" : formatCurrency(x.costo)}</td>
                      <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{x.valore === null ? "—" : formatCurrency(x.valore)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>}
            </>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("Chiudi")}</Button>
          <Button variant="outline" disabled={!r || lavora} onClick={() => void esporta("excel")}><FileSpreadsheet aria-hidden="true" />Excel</Button>
          <Button disabled={!r || lavora} onClick={() => void esporta("pdf")}><FileText aria-hidden="true" />{t("Stampa PDF")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
