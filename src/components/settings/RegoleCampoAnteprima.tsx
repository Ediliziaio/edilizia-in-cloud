import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** I casi particolari delle regole, a parole. Chi fa cosa sta già nel riquadro sopra: qui non si ripete. */
export function RegoleCampoAnteprima({ dettagli, aperta }: { dettagli: string[]; aperta?: boolean }) {
  const t = useT();
  return (
    <details id="in-pratica" open={aperta || undefined} className="scroll-mt-28 px-1">
      <summary className="cursor-pointer text-sm font-medium">{t("Dettagli del flusso e casi particolari")}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{dettagli.map((riga) => <li key={riga}>{riga}</li>)}</ul>
    </details>
  );
}
