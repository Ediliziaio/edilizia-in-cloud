/**
 * Sotto l'esito della registrazione automatica spenta: i tre motivi più frequenti per cui le fatture
 * non passerebbero, col link dove si sistemano. Tutti gli altri stanno nell'anteprima.
 */
import { Link } from "react-router-dom";
import { AnteprimaRegistrazione } from "@/components/acquisti/AnteprimaRegistrazioneDialog";
import { useAnteprimaRegistrazione, useRegistrazioneAutomatica } from "@/hooks/useRegistrazioneAutomatica";
import { usePermissions } from "@/hooks/usePermissions";
import { motiviPrincipali } from "@/lib/acquisti/motiviRegistrazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function MotiviRegistrazione(props: { companyId: string; puoModificare: boolean }) {
  const t = useT();
  const permessi = usePermissions();
  const { data: acceso } = useRegistrazioneAutomatica(props.companyId);
  // Stessa lettura dell'esito qui sopra: a interruttore acceso il conto si fa solo aprendo l'anteprima.
  const { data } = useAnteprimaRegistrazione(props.companyId, acceso === false);
  const motivi = acceso === false && data ? motiviPrincipali(data.motivi_no) : [];
  return (
    <>
      {motivi.length > 0 && (
        <ul className="space-y-0.5 text-sm" aria-label={t("I motivi più frequenti")}>
          {motivi.map((m) => (
            <li key={m.testo} className="flex gap-2">
              <span className="min-w-[1.5rem] shrink-0 text-right font-medium tabular-nums">{m.fatture}</span>
              {m.to && (!m.permesso || permessi[m.permesso])
                ? <Link to={m.to} className="text-primary hover:underline">{t(m.testo)}</Link>
                : <span>{t(m.testo)}</span>}
            </li>
          ))}
        </ul>
      )}
      <AnteprimaRegistrazione {...props} />
    </>
  );
}
