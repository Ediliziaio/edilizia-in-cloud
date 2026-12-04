import { Badge } from '@/components/ui/badge';
import { StatoBadge } from './StatoBadge';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import type { DocumentoFiscale } from '@/types/fatturazione';
import { importataSaldoDaVerificare } from '@/lib/fatturazione/saldoDocumento';
/** Una discordanza della fonte storica richiede verifica; non crea una nuova insoluta. */
export function StatoSaldoDocumento({documento,className}:{documento:DocumentoFiscale;className?:string}) {
 const t=useT();
 return importataSaldoDaVerificare(documento)
  ? <Badge variant="outline" className={className}>{t('Da verificare')}</Badge>
  : <><StatoBadge stato={documento.stato} className={className}/>{documento.incasso_esterno_da_verificare && <Badge variant="outline" className={className}>{t("Da verificare")} · Fatture in Cloud</Badge>}</>;
}
