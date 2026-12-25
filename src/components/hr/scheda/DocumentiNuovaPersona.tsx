/** Nuova persona → Documenti: si scelgono tutti insieme, si dice che cosa sono e quando scadono, e partono con «Crea la scheda». */
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { FileText, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { ACCEPT_DOCUMENTO_PERSONALE, preparaFilePersonale } from "@/lib/documenti/filePersonale";
import { verificaLeggibilitaPersonale } from "@/lib/documenti/leggibilitaPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { categoriaDalNome, type DocumentoDaCaricare } from "@/lib/personale/documentiNuovaPersona";
import { cn } from "@/lib/utils";
import { CATEGORIA_DOC, type HrDocumentoCategoria } from "@/types/hrDocumenti";
import { SezioneScheda } from "./CampiScheda";

export function DocumentiNuovaPersona({ documenti, onCambia, proposta }: { /** Il tipo da dare ai file di cui il nome non dice niente. */ proposta?: HrDocumentoCategoria; documenti: DocumentoDaCaricare[]; onCambia: Dispatch<SetStateAction<DocumentoDaCaricare[]>> }) {
  const t = useT();
  const scelta = useRef<HTMLInputElement>(null);
  const [sopra, setSopra] = useState(false);
  const tipoDi = (nome: string) => { const c = categoriaDalNome(nome); return c === "altro" && proposta ? proposta : c; };
  const aggiungi = async (files: File[]) => {
    const nuovi: DocumentoDaCaricare[] = [];
    for (const f of files) {
      try { const file = preparaFilePersonale(f, true); await verificaLeggibilitaPersonale(file); nuovi.push({ id: crypto.randomUUID(), file, categoria: tipoDi(file.name), data_scadenza: "" }); }
      catch (e) { toast.error(`${f.name}: ${messaggioErrore(e, t("Errore"))}`); }
    }
    if (nuovi.length) onCambia((prima) => [...prima, ...nuovi]);
  };
  const cambia = (id: string, dati: Partial<DocumentoDaCaricare>) => onCambia(documenti.map((d) => (d.id === id ? { ...d, ...dati } : d)));
  return (
    <SezioneScheda titolo={t("Documenti")} descrizione={t("Contratto, documento d'identità, visita medica, corsi, patente: scegline anche più d'uno insieme.")}>
      <button type="button" onClick={() => scelta.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setSopra(true); }} onDragLeave={() => setSopra(false)}
        onDrop={(e) => { e.preventDefault(); setSopra(false); void aggiungi(Array.from(e.dataTransfer.files)); }}
        className={cn("flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-6 text-center transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", sopra && "border-primary bg-primary/5")}>
        <Upload className="h-5 w-5 text-primary" aria-hidden="true" />
        <span className="text-sm font-medium">{t("Scegli i file")}<span className="max-sm:hidden"> {t("o trascinali qui")}</span></span>
        <span className="text-xs text-muted-foreground">{t("PDF, foto, Word o Excel: massimo 15 MB l'uno.")}</span>
      </button>
      <input ref={scelta} type="file" multiple className="hidden" aria-label={t("Scegli i file")} accept={`${ACCEPT_DOCUMENTO_PERSONALE},.doc,.docx,.xls,.xlsx`}
        onChange={(e) => { void aggiungi(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {documenti.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {documenti.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium" title={d.file.name}>{d.file.name}</span>
              <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 sm:order-last" aria-label={t("Togli {nome}", { nome: d.file.name })} onClick={() => onCambia(documenti.filter((x) => x.id !== d.id))}><X className="h-4 w-4" aria-hidden="true" /></Button>
              <span className="flex items-center gap-2 max-sm:w-full max-sm:flex-wrap">
                <UniformSelect className="w-56 max-sm:w-full" aria-label={t("Che documento è {nome}", { nome: d.file.name })} value={d.categoria}
                  onChange={(e) => cambia(d.id, { categoria: e.target.value as HrDocumentoCategoria })}>
                  {CATEGORIA_DOC.map((c) => <option key={c.value} value={c.value}>{t(c.label)}</option>)}
                </UniformSelect>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">{t("Scade il")}
                  <Input type="date" className="w-40" value={d.data_scadenza} onChange={(e) => cambia(d.id, { data_scadenza: e.target.value })} />
                </label>
              </span>
            </li>
          ))}
        </ul>
      )}
    </SezioneScheda>
  );
}
