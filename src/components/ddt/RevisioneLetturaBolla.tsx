import { Button } from "@/components/ui/button";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import type { TestataBolla } from "@/lib/ddt/righeBolla";
import { preparaProposta, revisioneLettura } from "@/lib/ddt/revisioneLettura";
import type { EvidenzaDocumento } from "@/lib/ddt/evidenzeLettura";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RevisioneLetturaBolla({lettura, testata, righe, onTestataChange, onRigheChange, onFonte, disabled}: {
  lettura: unknown; testata: TestataBolla; righe: DDTRigaNuova[];
  onTestataChange: (p: Partial<TestataBolla>) => void; onRigheChange: (r: DDTRigaNuova[]) => void;
  onFonte: (e: EvidenzaDocumento) => void; disabled?: boolean;
}) {
  const t = useT(), revisione = revisioneLettura(lettura);
  if (!revisione.rilettura && !revisione.problemi.length && !revisione.proposte.length) return null;
  return <section className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm" aria-label={t("Controllo della lettura")}>
    <p className="font-medium">{t("Controllo della lettura")}</p>
    {revisione.rilettura && <p className="text-xs text-muted-foreground">{t("È stata eseguita una seconda lettura. Controlla le proposte sull'originale prima di applicarle.")}</p>}
    {revisione.problemi.length > 0 && <ul className="list-disc space-y-1 pl-4 text-xs">{revisione.problemi.map((p, i) => <li key={i}>{p.messaggio}</li>)}</ul>}
    {revisione.proposte.map((p, i) => {
      const modifica = preparaProposta(p, lettura, testata, righe);
      const nomi: Record<string, string> = {
        numero_ddt: t("Numero"), data_ddt: t("Data"), descrizione: t("Descrizione"),
        codice_articolo: t("Codice"), unita_misura: t("Unità di misura"), quantita: t("Quantità"),
        prezzo_unitario_eur: t("Prezzo unitario"), importo_eur: t("Importo"), iva_percentuale: t("IVA"),
        partita_iva: t("Partita IVA"), ragione_sociale: t("Ragione sociale"), indirizzo: t("Indirizzo"),
        note_libere: t("Note"), note: t("Note"),
      };
      const riga = /^righe_merce\.(\d+)\./.exec(p.campo);
      const nome = nomi[p.campo.split(".").at(-1) ?? ""] ?? t("Da verificare");
      const etichetta = riga ? `${t("Riga")} ${Number(riga[1]) + 1} · ${nome}` : nome;
      return <div key={i} className="rounded-md border bg-background p-2">
        <p className="text-xs font-medium">{etichetta}</p>
        <p className="break-words text-sm"><span className="text-muted-foreground">{String(p.prima ?? "—")}</span> → <strong>{String(p.dopo ?? "—")}</strong></p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onFonte(p.fonte)}>{t("Vedi fonte")}</Button>
          <Button type="button" size="sm" disabled={disabled || !modifica} onClick={() => {
            // Ricalcolo al clic: un aggiornamento dell'editor non va sovrascritto.
            const attuale = preparaProposta(p, lettura, testata, righe);
            if (attuale?.testata) onTestataChange(attuale.testata);
            if (attuale?.righe) onRigheChange(attuale.righe);
          }}>{t("Applica proposta")}</Button>
          {!modifica && <span className="text-xs text-muted-foreground">{t("Campo modificato o da verificare manualmente")}</span>}
        </div>
      </div>;
    })}
  </section>;
}
