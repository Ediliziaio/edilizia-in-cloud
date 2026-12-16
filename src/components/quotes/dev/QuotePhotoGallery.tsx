import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useId, useRef, useState } from 'react';
import { Camera, ChevronDown, ImagePlus, LayoutTemplate, ScanLine, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { photoRoleLabel, type QuotePhotoAttachment, type QuotePhotoRole } from '@/lib/preventivi/quotePhotoAttachments';
import './QuotePhotoGallery.css';
function LocalPhotoImage({ photo, enlarged = false }: { photo: QuotePhotoAttachment; enlarged?: boolean }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => { const next = URL.createObjectURL(photo.blob); if (image.current) image.current.src = next; return () => URL.revokeObjectURL(next); }, [photo.blob]);
  return <img ref={image} alt={photo.name} className={enlarged ? "quote-photo-enlarged-image" : "quote-photo-preview"} />;
}
function PhotoPreview({ photo }: { photo: QuotePhotoAttachment }) {
  return <Dialog>
    <DialogTrigger asChild><button type="button" className="quote-photo-preview-trigger" aria-label={`Ingrandisci foto ${photo.name}`}><LocalPhotoImage photo={photo} /></button></DialogTrigger>
    <DialogContent className="quote-photo-enlarged-dialog top-[50%] p-0" onEscapeKeyDown={event => event.stopPropagation()}>
      <DialogHeader className="quote-photo-enlarged-header"><DialogTitle>{photo.name}</DialogTitle><DialogDescription>{photoRoleLabel(photo.role)}</DialogDescription></DialogHeader>
      <LocalPhotoImage photo={photo} enlarged />
    </DialogContent>
  </Dialog>;
}
const roleIcons = { current: Camera, desired: ImagePlus, drawing: LayoutTemplate };
export function QuotePhotoGallery({ photos, disabled, persistent, onRole, onRemove, onAnalyze, onAdd }: {
  photos: QuotePhotoAttachment[]; disabled: boolean; persistent: boolean;
  onRole: (id: string, role: QuotePhotoRole) => void; onRemove: (id: string) => void; onAnalyze: () => void; onAdd?: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  if (!photos.length) return null;
  return <section aria-label="Foto e idee del progetto" className="quote-photo-gallery">
    <div className="quote-photo-gallery-head">
      <button type="button" className="quote-photo-gallery-toggle" aria-expanded={expanded} aria-controls={contentId} aria-label={expanded ? 'Nascondi foto e idee' : 'Mostra foto e idee'} onClick={() => setExpanded(value => !value)}><Camera size={15} aria-hidden="true" /><strong>Foto e idee</strong><span className="quote-photo-count">{photos.length}/4</span><ChevronDown size={13} aria-hidden="true" className={expanded ? 'quote-photo-chevron-open' : ''} /></button>
      <div className="quote-photo-header-actions">{onAdd && <button type="button" className="quote-photo-add" onClick={onAdd} disabled={disabled || photos.length >= 4} title={photos.length >= 4 ? '4 foto su 4 · Rimuovi una foto per aggiungerne un’altra' : 'Aggiungi foto'}><ImagePlus size={14} aria-hidden="true" /><span>Aggiungi foto</span></button>}
      <button type="button" className="quote-photo-analyze" disabled={disabled} onClick={onAnalyze}><ScanLine size={14} aria-hidden="true" /><span>Analizza immagini con Silvio</span></button></div>
    </div>
    <div id={contentId} hidden={!expanded}>
      <div className="quote-photo-list">{photos.map(photo => {
        const Icon = roleIcons[photo.role];
        return <article key={photo.id} className="quote-photo-card" data-photo-role={photo.role}>
          <PhotoPreview photo={photo} />
          <div className="quote-photo-info"><p className="quote-photo-name" title={photo.name}>{photo.name}</p><div className="quote-photo-role"><Icon size={12} aria-hidden="true" /><UniformSelect aria-label={`Tipo di riferimento: ${photo.name}`} value={photo.role} disabled={disabled} onChange={event => onRole(photo.id, event.target.value as QuotePhotoRole)}>{(['current', 'desired', 'drawing'] as const).map(role => <option key={role} value={role}>{photoRoleLabel(role)}</option>)}</UniformSelect></div></div>
          <button type="button" disabled={disabled} aria-label={`Rimuovi foto ${photo.name}`} className="quote-photo-remove" onClick={() => onRemove(photo.id)}><X size={14} aria-hidden="true" /></button>
        </article>;
      })}</div>
      <div className="quote-photo-gallery-foot"><span>Misure da confermare</span><details><summary>Come vengono usate</summary><p>{persistent ? 'Foto conservate in questo browser con la chat.' : 'Foto disponibili in questa sessione; non incluse nelle copie del laboratorio.'} L’analisi parte solo con il pulsante. Distingui lo stato attuale dalle idee per il risultato.</p></details></div>
    </div>
  </section>;
}
