/**
 * «Chiedi la fattura al fornitore» (01/12/2026).
 *
 * Una riga della coda senza nessun documento candidato è una di due cose: un
 * pagamento che non abbiamo registrato, o una fattura che non ci è mai
 * arrivata. Nel secondo caso quel movimento è l'unica traccia che esista, e
 * l'unica mossa è chiederla.
 *
 * L'email la scrive l'AI (`uscita-chiedi-fattura`, addebitata all'azienda) con
 * la data, l'importo e la causale del bonifico — i soli riferimenti che il
 * fornitore può riconoscere. Poi la rilegge e la manda una persona: da qui si
 * copia o si apre nel proprio programma di posta, perché chi scrive al
 * fornitore è il titolare, non la piattaforma.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Copy, Loader2, Mail, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { UscitaSenzaDocumento } from "@/lib/finance/usciteSenzaDocumento";

interface Bozza {
  oggetto: string;
  testo: string;
  destinatario: { nome: string | null; email: string | null };
}

export function ChiediFatturaDialog({ riga, onClose }: {
  riga: UscitaSenzaDocumento;
  onClose: () => void;
}) {
  const t = useT();
  const [oggetto, setOggetto] = useState("");
  const [testo, setTesto] = useState("");
  const [a, setA] = useState("");

  const scrivi = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke<Bozza & { error?: string }>(
        "uscita-chiedi-fattura",
        { body: { movimento_id: riga.id, fornitore_id: riga.fornitore_id } },
      );
      if (error) throw new Error(error.message);
      if (!data || (data as { error?: string }).error) {
        throw new Error((data as { error?: string } | null)?.error ?? t("Email non scritta"));
      }
      return data;
    },
    onSuccess: (b) => {
      setOggetto(b.oggetto ?? "");
      setTesto(b.testo ?? "");
      setA(b.destinatario?.email ?? "");
    },
    onError: (e: Error) => toast.error(e.message || t("Email non scritta")),
  });

  const copia = async () => {
    try {
      await navigator.clipboard.writeText(`${oggetto}\n\n${testo}`);
      toast.success(t("Testo copiato"));
    } catch {
      toast.error(t("Non si è potuto copiare: seleziona il testo e copialo a mano."));
    }
  };

  const mailto = `mailto:${encodeURIComponent(a)}?subject=${encodeURIComponent(oggetto)}&body=${encodeURIComponent(testo)}`;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent struttura="contenuta" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Chiedi la fattura al fornitore")}</DialogTitle>
          <DialogDescription>
            {t("Pagamento del {data} per {importo}{fornitore}. Di questo pagamento non risulta nessuna fattura: questo movimento è l'unica traccia che ne abbiamo.", {
              data: riga.data ? formatDateIt(riga.data) : "—",
              importo: formatCurrency(riga.importo),
              fornitore: riga.fornitore ? ` · ${riga.fornitore}` : "",
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {!testo && !scrivi.isPending && (
            <div className="rounded-xl border bg-muted/30 p-3 text-sm">
              <p className="text-muted-foreground">
                {t("L'email la scrive l'assistente con la data, l'importo e la causale del bonifico. La rileggi tu, e la mandi tu.")}
              </p>
              <Button size="sm" className="mt-2" onClick={() => scrivi.mutate()}>
                <Sparkles aria-hidden="true" className="mr-2 h-4 w-4" />
                {t("Scrivi l'email")}
              </Button>
            </div>
          )}
          {scrivi.isPending && (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              {t("Sto scrivendo…")}
            </p>
          )}
          {!!testo && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="cf-a" className="text-xs">{t("A")}</Label>
                  <Input id="cf-a" type="email" value={a} onChange={(e) => setA(e.target.value)} className="h-8 text-sm"
                    placeholder={t("Email")} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cf-ogg" className="text-xs">{t("Oggetto")}</Label>
                  <Input id="cf-ogg" value={oggetto} maxLength={200} onChange={(e) => setOggetto(e.target.value)} className="h-8 text-sm" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="cf-testo" className="text-xs">{t("Testo")}</Label>
                <Textarea id="cf-testo" value={testo} rows={12} onChange={(e) => setTesto(e.target.value)} className="text-sm" />
              </div>
              {!a && (
                <p className="text-[11px] text-muted-foreground">
                  {t("Il fornitore non ha un indirizzo in anagrafica: scrivilo qui, o copia il testo e mandalo dal tuo programma di posta.")}
                </p>
              )}
            </>
          )}
        </DialogBody>
        <DialogFooter className="gap-2">
          {!!testo && (
            <>
              <Button size="sm" variant="outline" onClick={() => scrivi.mutate()} disabled={scrivi.isPending}>
                {t("Riscrivila")}
              </Button>
              <Button size="sm" variant="outline" onClick={copia}>
                <Copy aria-hidden="true" className="mr-2 h-4 w-4" />{t("Copia")}
              </Button>
              <Button asChild size="sm" disabled={!a}>
                <a href={mailto}>
                  <Mail aria-hidden="true" className="mr-2 h-4 w-4" />{t("Apri nella posta")}
                </a>
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={onClose}>{t("Chiudi")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
