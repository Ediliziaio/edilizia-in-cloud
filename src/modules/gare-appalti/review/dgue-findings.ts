import type { XmlReport } from './types';

const families = {
 criteri: { label: 'Criteri e tassonomia europea', action: 'Confrontare la struttura della Request con il servizio della procedura; conservare gli identificativi originali.' },
 servizio: { label: 'Metadati del servizio', action: 'Verificare i metadati del servizio riportati nel documento originale.' },
 operatore: { label: 'Dati dell’operatore', action: 'Completare i dati dichiarati dell’operatore e rigenerare la bozza.' },
 altri: { label: 'Altri controlli DGUE', action: 'Esaminare il messaggio e la posizione nel documento.' },
};

export function summarizeDgueFindings(findings: XmlReport['findings']) {
 const result = new Map<string, typeof families.criteri & { count: number; shared: number; responseOnly: number; unknown: number }>();
 for (const finding of findings) {
  const family = finding.rule_id.startsWith('BR-TC-') ? 'criteri' : finding.rule_id.startsWith('BR-OTH-') ? 'servizio' : finding.rule_id.startsWith('BR-RESP-10-') ? 'operatore' : 'altri';
  const row = result.get(family) || { ...families[family], count: 0, shared: 0, responseOnly: 0, unknown: 0 };
  row.count++;
  if (finding.origin === 'also_in_request') row.shared++;
  else if (finding.origin === 'response_only') row.responseOnly++;
  else row.unknown++;
  result.set(family, row);
 }
 return [...result.entries()].map(([id, row]) => ({ id, ...row }));
}
