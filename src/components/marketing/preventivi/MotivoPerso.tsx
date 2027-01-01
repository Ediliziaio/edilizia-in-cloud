import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLossReasons } from "@/hooks/useLossReasons";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { testoMotivoPerdita } from "@/lib/opportunita/motiviPerdita";
import { leggiMotiviPerdita, type Perdita } from "@/lib/preventivi/motivoPerdita";

/**
 * «Perché è perso?» (01/01/2027): la stessa domanda da menu, pipeline, popup e selezione multipla.
 * I motivi sono quelli delle trattative, così i report li contano insieme. Si monta solo quando serve.
 */
export function MotivoPersoDialog({ quanti = 1, nota, occupato = false, onAnnulla, onConferma }: {
  quanti?: number;
  /** Cosa resta fuori dalla selezione, se qualcosa resta fuori. */
  nota?: string;
  occupato?: boolean;
  onAnnulla: () => void;
  onConferma: (perdita: Perdita) => void;
}) {
  const t = useT();
  const campo = useId();
  const { motivi } = useLossReasons();
  const [motivo, setMotivo] = useState("");
  const [dettaglio, setDettaglio] = useState("");
  return (
    <AlertDialog open onOpenChange={(aperto) => { if (!aperto && !occupato) onAnnulla(); }}>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{quanti === 1 ? t("Perché è perso?") : t("Perché sono persi? ({n} preventivi)", { n: quanti })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("Serve a capire dove si perdono i lavori. Se non ha ancora risposto lascialo aperto: uno scaduto non è perso.")}
            {nota && <> {nota}</>}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("Motivo della perdita")}>
          {motivi.map((m) => (
            <Button key={m.value} type="button" size="sm" className="h-auto min-h-9 whitespace-normal max-md:min-h-11" disabled={occupato}
              variant={motivo === m.value ? "scelta" : "outline"} aria-pressed={motivo === m.value} onClick={() => setMotivo(m.value)}>
              {m.predefinito ? t(m.label) : m.label}
            </Button>
          ))}
        </div>
        <div className="space-y-1">
          <Label htmlFor={campo}>{t("Nota (facoltativa)")}</Label>
          <Textarea id={campo} rows={2} maxLength={500} value={dettaglio} disabled={occupato} onChange={(e) => setDettaglio(e.target.value)} />
        </div>
        <AlertDialogFooter>
          <Button type="button" variant="outline" disabled={occupato} onClick={onAnnulla}>{t("Annulla")}</Button>
          <Button type="button" variant="destructive" disabled={occupato || !motivo} onClick={() => onConferma({ motivo, dettaglio: dettaglio.trim() || null })}>
            {occupato && <Loader2 className="size-4 animate-spin" />}{quanti === 1 ? t("Segna come perso") : t("Segna come persi")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Il motivo scritto dall'ufficio, in chiaro. Si legge solo per un preventivo perso. */
export function MotivoPersoTesto({ companyId, documentoId }: { companyId: string; documentoId: string }) {
  const t = useT();
  const { motivi } = useLossReasons();
  const { data } = useQuery({
    queryKey: ["preventivi-fasi", companyId, "motivo", documentoId],
    queryFn: async () => (await leggiMotiviPerdita(companyId, documentoId)).get(documentoId) ?? null,
  });
  if (!data) return null;
  const testo = testoMotivoPerdita({ lost_reason_category: data.motivo, lost_reason: data.dettaglio }, motivi.map((m) => (m.predefinito ? { ...m, label: t(m.label) } : m)));
  return <p className="px-2 pb-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("Motivo")}: {testo}</p>;
}
