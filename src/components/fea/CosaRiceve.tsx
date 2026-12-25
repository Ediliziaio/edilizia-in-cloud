import { Mail, MessageSquare, MousePointerClick, PenLine } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Cosa succede dall'altra parte quando si invia: ciò che il cliente riceve e fa, prima di premere il pulsante. */
export function CosaRiceve({ telefono }: { telefono?: string | null }) {
  const t = useT();
  const passi = [
    [Mail, t("Riceve un'email con il link per aprire il documento.")],
    [MousePointerClick, t("Lo legge e mette una sola spunta.")],
    [MessageSquare, telefono?.trim() ? t("Riceve un codice via email e, se avete credito SMS, anche sul cellulare.") : t("Riceve un codice via email.")],
    [PenLine, t("Scrive il codice: il documento è firmato e la copia resta a tutti e due.")],
  ] as const;
  return (
    <section className="text-sm">
      <h3 className="mb-1.5 font-semibold">{t("Cosa succede al cliente")}</h3>
      <ol className="space-y-1.5 text-muted-foreground">
        {passi.map(([Icona, testo]) => <li key={testo} className="flex items-start gap-2"><Icona className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{testo}</li>)}
      </ol>
    </section>
  );
}

/** Il campo sbagliato si dice sotto il campo, non in un avviso che sparisce. */
export function ErroreCampo({ id, children }: { id: string; children?: string | null }) {
  return children ? <p id={id} role="alert" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">{children}</p> : null;
}
