import { toast } from "sonner";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { exportToCSV, exportToXLSX, type CsvColumn } from "@/lib/csvExport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface ReportExportMenuProps {
  rows: Record<string, string>[];
  columns: CsvColumn[];
  filenameBase: string;
  disabled?: boolean;
}

export function ReportExportMenu({ rows, columns, filenameBase, disabled }: ReportExportMenuProps) {
  const t = useT();
  async function pdf() {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({orientation:"landscape",unit:"mm",format:"a4"});
      const primo=columns[0];
      if(!primo) return;
      let y=0;
      // Ripetere il nome anche nei blocchi di colonne successivi.
      for(let start=1;start<Math.max(columns.length,2);start+=5){
        const cols=[primo,...columns.slice(start,start+5)];
        const w=273/cols.length;
        function intestazione(){
          if(y) doc.addPage();
          doc.setTextColor(25,49,82).setFontSize(13).setFont("helvetica","bold");
          doc.text(filenameBase.replaceAll("-"," "),12,14);
          doc.setFontSize(9).setTextColor(80);
          doc.text(String(doc.getNumberOfPages()),285,14,{align:"right"});
          doc.setFillColor(232,239,247).rect(12,19,273,20,"F");
          cols.forEach((c,i)=>doc.text(doc.splitTextToSize(c.label,w-4),14+i*w,25));
          doc.setFont("helvetica","normal").setTextColor(30);
          y=45;
        }
        intestazione();
        for(const row of rows){
          const lines=cols.map(c=>doc.splitTextToSize(String(row[c.key] ?? "—"),w-4) as string[]);
          const n=Math.max(1,...lines.map(x=>x.length));
          for(let offset=0;offset<n;){
            if(y+Math.min(n-offset,36)*4>198) intestazione();
            const count=Math.min(36,n-offset);
            lines.forEach((v,i)=>{if(v.length>offset) doc.text(v.slice(offset,offset+count),14+i*w,y);});
            y+=count*4;
            doc.setDrawColor(225).line(12,y,285,y);
            y+=5;
            offset+=count;
          }
        }
      }
      doc.save(filenameBase+".pdf");
    } catch {toast.error(t("Impossibile generare il PDF. Riprova."));}
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={disabled || !rows.length}>
          <Download />
          {t("Esporta")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => exportToCSV(rows, columns, `${filenameBase}.csv`)}>
          <FileText className="h-4 w-4 mr-2" />
          CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void exportToXLSX(rows, columns, `${filenameBase}.xlsx`, "Report").catch(()=>toast.error(t("Esportazione Excel non riuscita")))}>
          <FileSpreadsheet className="h-4 w-4 mr-2" />
          {t("Excel (XLSX)")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void pdf()}>
          <FileText className="h-4 w-4 mr-2" /> PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
