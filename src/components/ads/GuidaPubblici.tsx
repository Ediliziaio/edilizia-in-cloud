/** «A chi mostrare gli annunci», in parole semplici (25/12/2026). Dice cosa fa il gestionale da solo e cosa si fa da Facebook. */
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const PUBBLICI = [
  { nome: "Le persone della tua zona", quando: "Sempre, si parte da qui", come: "Dici zona e raggio, e Facebook cerca da solo chi è interessato. È quello che usa la creazione guidata." },
  { nome: "Persone scelte da te", quando: "Dopo due o tre settimane di risultati", come: "Aggiungi interessi ed età in «Tutte le opzioni». Più controllo, ma meno persone." },
  { nome: "Chi ti conosce già", quando: "Quando il sito o la pagina hanno almeno 200 visite al mese", come: "La lista si crea in Gestione inserzioni di Facebook. Da qui, per ora, parte solo la zona." },
  { nome: "Persone simili ai tuoi clienti", quando: "Con almeno 50 clienti veri in archivio", come: "Anche questa lista si crea in Gestione inserzioni, partendo dai tuoi clienti." },
] as const;

export function GuidaPubblici() {
  const t = useT();
  return (
    <div className="space-y-3">
      <section aria-label={t("Su Facebook e Instagram")} className="rounded-xl border bg-card px-4 py-3 text-sm sm:px-5 sm:py-4">
        <h2 className="font-semibold">{t("Su Facebook e Instagram")}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("Facebook mostra l'annuncio a chi non ti stava cercando: conta soprattutto la foto.")}</p>
        <ol className="mt-1 divide-y">{PUBBLICI.map((p, i) => <li key={p.nome} className="grid gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[16rem_minmax(0,1fr)]">
          <p className="font-medium">{i + 1}. {t(p.nome)}<span className="block text-xs font-normal text-muted-foreground">{t(p.quando)}</span></p><p>{t(p.come)}</p></li>)}</ol>
      </section>
      <section aria-label={t("Su Google")} className="rounded-xl border bg-card px-4 py-3 text-sm sm:px-5 sm:py-4">
        <h2 className="font-semibold">{t("Su Google")}</h2>
        <p className="mt-1 max-w-3xl">{t("Qui ti trova chi sta già cercando, per esempio «cambiare infissi Bergamo». Conta scegliere le parole giuste ed escludere quelle che non c'entrano, come «lavoro» o «fai da te».")}</p>
      </section>
    </div>
  );
}
