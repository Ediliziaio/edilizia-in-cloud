import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ReferenceThumb } from "./ReferenceThumb";
import { getRenderReferencesBaseUrl } from "../../../shared/render-references/referenceUrl";
type Sample = {
  value: string;
  label: string;
  photo?: { folder: string; filename: string } | null;
};
function Preview({ sample }: { sample: Sample }) {
  const [failed, setFailed] = useState(false);
  const { photo, label } = sample;
  if (!photo) return null;
  const src = [
    getRenderReferencesBaseUrl().replace(/\/+$/, ""),
    encodeURIComponent(photo.folder),
    encodeURIComponent(photo.filename),
  ].join("/");
  return (
    <figure className="min-w-0">
      <div className="aspect-square overflow-hidden rounded-lg bg-muted">
        {failed || /-BN\.webp$/i.test(photo.filename) ? (
          <ReferenceThumb
            photo={photo}
            alt={label}
            className="object-contain"
          />
        ) : (
          <img
            className="h-full w-full object-contain"
            src={src}
            alt={label}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <figcaption className="mt-2 text-sm font-medium">{label}</figcaption>
    </figure>
  );
}
export function ConfrontoCampioni({
  options,
  value,
  onChange,
  title,
}: {
  options: readonly Sample[];
  value?: string;
  onChange?: (v: string) => void;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState("");
  const selected = options.find((o) => o.value === value && o.photo);
  const alternatives = options.filter((o) => o.photo && o.value !== value);
  const second = alternatives.find((o) => o.value === other);
  if (!selected) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setOther("");
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="min-h-8 text-xs font-medium text-blue-700 underline"
          aria-label={"Ingrandisci campione · " + title}
        >
          Ingrandisci campione
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[94vw] overflow-auto sm:max-w-2xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Campioni indicativi. La luce e la posa dipendono dalla scena.
        </DialogDescription>
        {alternatives.length > 0 && (
          <label className="grid gap-1 text-sm">
            Confronta con
            <UniformSelect
              className="min-w-0 rounded-md border bg-background p-2"
              value={other}
              onChange={(e) => setOther(e.target.value)}
            >
              <option value="">Solo selezione attuale</option>
              {alternatives.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </UniformSelect>
          </label>
        )}
        <div
          className={
            second ? "grid grid-cols-2 gap-3" : "mx-auto w-full max-w-sm"
          }
        >
          <Preview key={selected.value} sample={selected} />
          {second && <Preview key={second.value} sample={second} />}
        </div>
        {onChange && second && (
          <button
            type="button"
            className="rounded-md bg-primary p-3 text-sm text-primary-foreground"
            onClick={() => {
              onChange(second.value);
              setOpen(false);
              setOther("");
            }}
          >
            Usa {second.label}
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
