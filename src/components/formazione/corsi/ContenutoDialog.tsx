import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TIPI_CONTENUTO, haFile, idNuovo, type Contenuto } from "@/lib/formazione/corsi";
import { fileRifiutato, indirizzo, pesoFile, tipoDaFile, tipoDaLink } from "@/lib/formazione/fileCorso";
import { PORTAL_MATERIAL_ACCEPT, uploadPortalMaterial, type PortalAssetType } from "@/lib/portalLearningApi";
import { cn } from "@/lib/utils";
import { Scelta } from "./Scelte";

type Modo = "file" | "link" | "testo";
const TIPI_TESTO: PortalAssetType[] = ["testo", "procedura", "quiz"];

const senzaEstensione = (nome: string) => nome.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
const modoDi = (c?: Contenuto): Modo => (!c ? "file" : !haFile(c) ? "testo" : (c.downloadUrl || c.source || "").startsWith("http") ? "link" : "file");

/**
 * Aggiunge o cambia un contenuto: un file, un link o un testo. Se il file non si carica non si salva niente: prima
 * restava nel corso un materiale che nessuno riusciva ad aprire.
 */
export function ContenutoDialog({ companyId, corsoId, contenuto, moduloId, moduli, onSalva, onClose }: {
  companyId: string;
  corsoId: string;
  contenuto?: Contenuto;
  moduloId?: string;
  moduli: Array<{ id: string; title: string }>;
  onSalva: (contenuto: Contenuto) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [modo, setModo] = useState<Modo>(modoDi(contenuto));
  const [title, setTitle] = useState(contenuto?.title ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState(modoDi(contenuto) === "link" ? contenuto?.downloadUrl || contenuto?.source || "" : "");
  const [testo, setTesto] = useState(contenuto?.content ?? "");
  const [tipo, setTipo] = useState<PortalAssetType>(contenuto && TIPI_TESTO.includes(contenuto.type) ? contenuto.type : "testo");
  const [modulo, setModulo] = useState(contenuto ? contenuto.moduleId ?? "" : moduloId ?? "");
  const [carico, setCarico] = useState(false);
  const [errore, setErrore] = useState("");

  const giaCaricato = modoDi(contenuto) === "file" ? contenuto : undefined;
  const url = indirizzo(link);
  const pieno = modo === "file" ? !!file || !!giaCaricato : modo === "link" ? !!url : !!testo.trim();
  const pronto = title.trim().length >= 2 && pieno && !carico;

  const scegli = (scelto: File | undefined) => {
    if (!scelto) return;
    const no = fileRifiutato(scelto);
    setErrore(no === "troppo_grande" ? t("Il file è troppo grande: il massimo è 100 MB.") : no ? t("Questo tipo di file non va bene. Usa PDF, Word, PowerPoint, foto o video MP4.") : "");
    setFile(no ? null : scelto);
    if (!no && !title.trim()) setTitle(senzaEstensione(scelto.name).slice(0, 180));
  };

  const salva = async () => {
    const base: Contenuto = {
      id: contenuto?.id ?? idNuovo("asset"), title: title.trim(), type: tipo, duration: contenuto?.duration ?? "",
      moduleId: modulo || undefined, downloadable: false,
    };
    if (modo === "testo") return onSalva({ ...base, content: testo.trim() });
    if (modo === "link") return onSalva({ ...base, type: tipoDaLink(url!), source: url!, downloadUrl: url!, content: contenuto?.content });
    if (!file) return onSalva({ ...giaCaricato!, title: base.title, moduleId: base.moduleId });
    setCarico(true);
    try {
      const su = await uploadPortalMaterial(companyId, corsoId, file);
      onSalva({ ...base, type: tipoDaFile(su.mimeType), source: su.path, downloadUrl: su.path, downloadable: true, fileName: su.fileName, fileSize: su.fileSize, mimeType: su.mimeType, content: contenuto?.content });
    } catch {
      toast.error(t("File non caricato. Riprova."));
      setCarico(false);
    }
  };

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !carico) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{contenuto ? t("Modifica contenuto") : t("Aggiungi contenuto")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Un file, un link o un testo da leggere.")}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (pronto) void salva(); }}>
        <div role="radiogroup" aria-label={t("Che cosa aggiungi")} className="flex gap-1 rounded-lg bg-muted p-1">
          {([["file", t("Un file")], ["link", t("Un link")], ["testo", t("Un testo")]] as Array<[Modo, string]>).map(([m, nome]) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} disabled={carico} onClick={() => setModo(m)}
              className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground", modo === m && "bg-background text-foreground shadow-sm")}>{nome}</button>
          ))}
        </div>
        {modo === "file" && <div className="grid gap-1.5">
          <Label htmlFor="contenuto-file">{giaCaricato ? t("Sostituisci il file") : t("File")}</Label>
          <Input id="contenuto-file" type="file" accept={PORTAL_MATERIAL_ACCEPT} disabled={carico} onChange={(e) => scegli(e.target.files?.[0])} />
          {errore ? <p role="alert" className="text-xs text-destructive">{errore}</p>
            : <p className="text-xs text-muted-foreground">{giaCaricato && !file ? [giaCaricato.fileName, pesoFile(giaCaricato.fileSize)].filter(Boolean).join(" · ") : t("PDF, Word, PowerPoint, foto o video MP4, fino a 100 MB.")}</p>}
        </div>}
        {modo === "link" && <div className="grid gap-1.5">
          <Label htmlFor="contenuto-link">{t("Indirizzo")}</Label>
          <Input id="contenuto-link" inputMode="url" value={link} placeholder="https://" onChange={(e) => setLink(e.target.value)} />
          {link.trim() && !url ? <p role="alert" className="text-xs text-destructive">{t("Questo indirizzo non è completo.")}</p>
            : <p className="text-xs text-muted-foreground">{t("I video di YouTube e Vimeo si guardano dentro il corso.")}</p>}
        </div>}
        <div className="grid gap-1.5">
          <Label htmlFor="contenuto-titolo">{t("Titolo")}</Label>
          <Input id="contenuto-titolo" value={title} maxLength={180} onChange={(e) => setTitle(e.target.value)} />
        </div>
        {modo === "testo" && <div className="grid gap-1.5">
          <Label htmlFor="contenuto-testo">{t("Testo")}</Label>
          <Textarea id="contenuto-testo" rows={10} value={testo} onChange={(e) => setTesto(e.target.value)} />
        </div>}
        <div className="grid gap-4 sm:grid-cols-2">
          {modo === "testo" && <Scelta<PortalAssetType> etichetta={t("Tipo")} voci={TIPI_TESTO.map((x) => [x, t(TIPI_CONTENUTO[x])])} value={tipo} onChange={setTipo} />}
          {moduli.length > 0 && <Scelta etichetta={t("Modulo")} value={modulo || "nessuno"} onChange={(v) => setModulo(v === "nessuno" ? "" : v)}
            voci={[...moduli.map((m): [string, string] => [m.id, m.title.trim() || t("Modulo senza titolo")]), ["nessuno", t("Fuori dai moduli")]]} />}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={carico} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="submit" disabled={!pronto}>{carico && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{carico ? t("Carico il file…") : contenuto ? t("Salva") : t("Aggiungi")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
