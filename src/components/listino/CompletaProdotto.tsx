import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useArticleImageUpload } from "@/hooks/useArticleImageUpload";
import {
  useFamilyMutations,
  type FamilyUpdate,
} from "@/hooks/useFamilyMutations";
import type { FamilyWithAxes } from "@/types/articleFamily";
import { haDisegno } from "@/lib/serramenti/disegnoDaFamiglia";
import { ArticlePdfDocumentsSection } from "./ArticlePdfDocumentsSection";

type Props = {
  prodotto: FamilyWithAxes;
  campo: "descrizione" | "foto" | "schede";
  chiudi: () => void;
  apri: () => void;
};

export function CompletaProdotto({ prodotto: f, campo, chiudi, apri }: Props) {
  const { updateFamily } = useFamilyMutations();
  const { upload } = useArticleImageUpload();
  const originale = String(f.custom_field_values?.fv_descrizione_pdf ?? "");
  const [testo, setTesto] = useState(f.descrizione ?? "");
  const [pdf, setPdf] = useState(originale);
  const [foto, setFoto] = useState<File | null>(null);
  const [anteprima, setAnteprima] = useState("");
  const [errore, setErrore] = useState("");
  const [busy, setBusy] = useState(false);
  const [uscita, setUscita] = useState<"chiudi" | "apri" | null>(null);
  const modificato =
    testo !== (f.descrizione ?? "") || pdf !== originale || !!foto;
  useEffect(() => () => {
    if (anteprima) URL.revokeObjectURL(anteprima);
  }, [anteprima]);

  function esci(azione: "chiudi" | "apri") {
    if (busy) return;
    if (modificato) setUscita(azione);
    else if (azione === "apri") apri();
    else chiudi();
  }

  async function salva() {
    if (!modificato || busy) return;
    setBusy(true);
    setErrore("");
    try {
      if (!f.updated_at)
        throw new Error("Ricarica il prodotto prima di salvare.");
      const patch: FamilyUpdate = {};
      if (testo !== (f.descrizione ?? ""))
        patch.descrizione = testo.trim() || null;
      if (pdf !== originale) {
        const valori = { ...f.custom_field_values };
        if (pdf.trim()) valori.fv_descrizione_pdf = pdf.trim();
        else delete valori.fv_descrizione_pdf;
        patch.custom_field_values = valori;
      }
      if (foto) {
        const risultato = await upload(f.id, foto, true);
        if (risultato.ok === false) throw new Error(risultato.error);
        patch.immagine_url = risultato.url;
      }
      await updateFamily.mutateAsync({
        id: f.id,
        patch,
        expectedUpdatedAt: f.updated_at,
      });
      toast.success("Prodotto aggiornato");
      chiudi();
    } catch (e) {
      setErrore(
        e instanceof Error ? e.message : "Salvataggio non riuscito. Riprova.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) esci("chiudi");
      }}
    >
      <SheetContent
        className="flex flex-col gap-3 p-0 sm:max-w-lg"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const target = document.getElementById("rapido-" + campo);
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "nearest" });
        }}
      >
        <SheetHeader className="border-b p-5 pr-10 text-left">
          <SheetTitle>{f.nome}</SheetTitle>
          <SheetDescription>
            Contenuti condivisi dalle linee di questo prodotto
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-4 text-sm">
          <label className="block font-medium">
            Descrizione prodotto
            <Textarea
              id="rapido-descrizione"
              disabled={busy}
              className="mt-1"
              value={testo}
              onChange={(e) => setTesto(e.target.value)}
            />
          </label>
          <label className="block font-medium">
            Testo per il preventivo fotovoltaico
            <Textarea
              disabled={busy}
              className="mt-1"
              placeholder="Facoltativo"
              value={pdf}
              onChange={(e) => setPdf(e.target.value)}
            />
            <span className="text-xs font-normal text-muted-foreground">
              Se vuoto, il PDF usa il testo della variante o del prodotto.
            </span>
          </label>
          {!haDisegno(f) && (
            <div className="flex items-center gap-3">
              {(anteprima || f.immagine_url) && (
                <img
                  className="h-20 w-20 rounded border object-contain"
                  src={anteprima || f.immagine_url!}
                  alt="Foto prodotto"
                />
              )}
              <label className="min-w-0 flex-1 font-medium">
                Foto · PNG, JPG o WebP fino a 3 MB
                <input
                  id="rapido-foto"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  className="mt-2 block w-full text-xs"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setFoto(file);
                    setAnteprima(file ? URL.createObjectURL(file) : "");
                  }}
                />
              </label>
            </div>
          )}
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="mb-2 text-xs text-muted-foreground">
              Anteprima del testo senza variante
            </p>
            <strong>{f.nome}</strong>
            <p className="break-words text-xs">
              {pdf.trim() || testo.trim() || "Descrizione mancante"}
            </p>
          </div>
          <div
            id="rapido-schede"
            tabIndex={-1}
            className="rounded-md border-t py-3"
          >
            <p className="mb-2 text-xs text-muted-foreground">
              I PDF si aggiungono e si rimuovono subito, anche senza salvare i
              testi.
            </p>
            <ArticlePdfDocumentsSection
              companyId={f.company_id}
              familyId={f.id}
              ensureFamilyId={async () => f.id}
            />
          </div>
        </div>
        <div className="space-y-2 border-t p-4">
          {errore && (
            <p role="alert" className="text-sm text-destructive">
              {errore}
            </p>
          )}
          {uscita ? (
            <>
              <p role="alert" className="text-sm">
                Scartare le modifiche a testi e foto?
              </p>
              <Button variant="outline" onClick={() => setUscita(null)}>
                Continua a modificare
              </Button>
              <Button
                variant="ghost"
                onClick={uscita === "apri" ? apri : chiudi}
              >
                Scarta
              </Button>
            </>
          ) : (
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => esci("apri")}
              >
                Scheda completa
              </Button>
              <Button disabled={!modificato || busy} onClick={salva}>
                {busy ? "Salvataggio…" : "Salva testi e foto"}
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
