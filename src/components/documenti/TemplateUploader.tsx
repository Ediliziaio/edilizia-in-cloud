import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { FileScelto } from "@/components/shared/caricamento/FileCaricamento";
import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Upload, X } from 'lucide-react';
import type { DocumentoTipo } from '@/types/fea';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TemplateUploaderProps {
  onUpload: (file: File, nome: string, descrizione: string, tipo_doc: string) => Promise<unknown>;
  isLoading?: boolean;
}

const TIPI_DOC: { value: DocumentoTipo; label: string }[] = [
  { value: 'generico', label: 'Generico' },
  { value: 'contratto', label: 'Contratto' },
  { value: 'verbale', label: 'Verbale' },
  { value: 'accettazione', label: 'Accettazione' },
  { value: 'modulo', label: 'Modulo' },
  { value: 'preventivo', label: 'Preventivo' },
  { value: 'sal', label: 'SAL' },
  { value: 'ddt', label: 'Bolla / DDT' },
  { value: 'variante', label: 'Lavoro extra' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function TemplateUploader({ onUpload, isLoading }: TemplateUploaderProps) {
  const tr = useT();
  const [file, setFile] = useState<File | null>(null);
  const [nome, setNome] = useState('');
  const [descrizione, setDescrizione] = useState('');
  const [tipoDoc, setTipoDoc] = useState<DocumentoTipo>('generico');
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const validateFile = (f: File): boolean => {
    const ext = f.name.split('.').pop()?.toLowerCase();
    if (!['pdf', 'docx'].includes(ext ?? '')) {
      setFileError(tr("Solo file PDF e DOCX sono accettati"));
      return false;
    }
    if (f.size > 10 * 1024 * 1024) {
      setFileError(tr("Il file non deve superare 10 MB"));
      return false;
    }
    setFileError('');
    return true;
  };

  const handleFile = (f: File) => {
    if (validateFile(f)) {
      setFile(f);
      if (!nome) setNome(f.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) handleFile(dropped);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => setIsDragging(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) handleFile(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !nome) return;
    setFileError('');
    try { await onUpload(file, nome, descrizione, tipoDoc); }
    catch (error) { setFileError(error instanceof Error ? error.message : tr("Caricamento non riuscito. Verifica azienda, file e permessi e riprova.")); }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Drop zone */}
      <div
        className={areaCaricamento(isDragging, "p-8")}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx"
          className="hidden"
          aria-label={tr("Documento template")}
          onChange={handleInputChange}
        />

        <button
          type="button"
          aria-label={file ? tr("Cambia documento template") : tr("Seleziona documento template")}
          onClick={() => inputRef.current?.click()}
          className="w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {file ? (
            <FileScelto nome={file.name} file={file} dettaglio={formatFileSize(file.size)} />
          ) : (
            <div className="space-y-2">
              <FogliCaricamento className="mx-auto" />
              <p className="font-medium text-slate-700">{tr("Trascina qui il documento o clicca per selezionare")}</p>
              <p className="text-sm text-slate-400">{tr("PDF o DOCX, max 10 MB")}</p>
            </div>
          )}
        </button>
        {file && (
          <button
            type="button"
            aria-label={tr("Rimuovi documento template {name}", { name: String(file.name ?? "") })}
            onClick={() => { setFile(null); if (inputRef.current) inputRef.current.value = ''; }}
            className="mt-3 rounded p-1 text-slate-500 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {fileError && <p role="alert" className="text-sm text-red-600">{fileError}</p>}

      {/* Nome template */}
      <div className="space-y-1.5">
        <Label htmlFor="template-nome">{tr("Nome template *")}</Label>
        <Input
          id="template-nome"
          required
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder={tr("Es. Contratto di appalto standard")}
        />
      </div>

      {/* Descrizione */}
      <div className="space-y-1.5">
        <Label htmlFor="template-desc">{tr("Descrizione")}</Label>
        <textarea
          id="template-desc"
          value={descrizione}
          onChange={(e) => setDescrizione(e.target.value)}
          placeholder={tr("Descrizione opzionale del template...")}
          className="w-full min-h-[80px] px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
        />
      </div>

      {/* Tipo documento */}
      <div className="space-y-1.5">
        <Label htmlFor="tipo-doc">{tr("Tipo documento")}</Label>
        <Select value={tipoDoc} onValueChange={(v) => setTipoDoc(v as DocumentoTipo)}>
          <SelectTrigger id="tipo-doc">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIPI_DOC.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {tr(t.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button
        type="submit"
        disabled={!file || !nome || isLoading}
        className="w-full bg-orange-500 hover:bg-orange-600 text-white"
      >
        {isLoading ? (
          <><Loader2 className="h-4 w-4 animate-spin mr-2" />{tr("Caricamento in corso...")}</>
        ) : (
          <><Upload className="h-4 w-4 mr-2" />{tr("Carica template")}</>
        )}
      </Button>
    </form>
  );
}
