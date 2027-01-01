import { useState } from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { exportToCSV, exportToXLSX } from "@/lib/csvExport";
import { giornoRoma } from "@/lib/reteReport";

type Report = { titolo: string; sintesi: string; righe: Record<string, string>[] };

function stampa({ titolo, sintesi, righe }: Report) {
  const vista = window.open("", "_blank");
  if (!vista) throw new Error();
  vista.opener = null;
  const doc = vista.document;
  doc.title = titolo;
  const stile = doc.createElement("style");
  stile.textContent = `
    @page {size:A4 landscape;margin:14mm}
    body{font:14px system-ui;color:#162f46;margin:3vw}
    h1{margin:8px 0} strong{color:#08776c} p{margin-bottom:24px}
    table{width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed}
    th,td{padding:9px 5px;text-align:left;overflow-wrap:anywhere;border-bottom:1px solid #dfe6ef}
    th{color:#08776c;border-top:2px solid} tr{break-inside:avoid}
    tr:nth-child(even){background:#f4f8fa} button{float:right;padding:10px}
    @media print{body{margin:0}button{display:none}}`;
  doc.head.append(stile);
  function aggiungi(tag: string, testo: string, parent: HTMLElement = doc.body) {
    const el = doc.createElement(tag);
    el.textContent = testo;
    parent.append(el);
    return el;
  }
  aggiungi("button", "Stampa / Salva PDF").onclick = () => vista.print();
  aggiungi("strong", "EDILIZIA IN CLOUD  ·  " + giornoRoma(new Date()));
  aggiungi("h1", titolo);
  aggiungi("p", sintesi);
  const tabella = doc.createElement("table");
  const testa = tabella.createTHead().insertRow();
  const campi = Object.keys(righe[0]);
  for (const campo of campi) aggiungi("th", campo, testa);
  const corpo = tabella.createTBody();
  for (const r of righe) {
    const tr = corpo.insertRow();
    for (const campo of campi) tr.insertCell().textContent = r[campo];
  }
  doc.body.append(tabella);
  vista.focus();
  vista.print();
}

export function ReportRete(props: Report) {
  const [busy, setBusy] = useState(false);
  async function scarica(tipo: "CSV" | "Excel" | "PDF") {
    setBusy(true);
    try {
      const { titolo, righe } = props;
      const colonne = Object.keys(righe[0]).map(key => ({ key, label: key }));
      const nome = titolo.replace(/[^a-z0-9]+/gi, "-") + "-" + giornoRoma(new Date());
      if (tipo === "PDF") stampa(props);
      else if (tipo === "Excel") await exportToXLSX(righe, colonne, nome + ".xlsx", titolo);
      else exportToCSV(righe, colonne, nome + ".csv");
    } catch {
      toast.error(tipo === "PDF" ? "Consenti le finestre a comparsa per stampare il report." : "Esportazione non riuscita. Riprova.");
    } finally { setBusy(false); }
  }
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="outline" disabled={busy || !props.righe.length}><Download className="mr-2 size-4" />{busy ? "Preparazione…" : "Report"}</Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => void scarica("PDF")}>Stampa / Salva PDF</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void scarica("Excel")}>Scarica Excel</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void scarica("CSV")}>Scarica CSV</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
