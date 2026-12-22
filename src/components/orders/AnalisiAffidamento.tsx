import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { usePermissions } from "@/hooks/usePermissions";
import type { VoceAnalisi } from "@/lib/preventivi/analisiCosti";
import { useState } from "react";
import { useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { useAffidamentiCommessa } from "@/hooks/useAffidamentiCommessa";
import type { DestinazioneSub } from "@/hooks/useConfrontoSubappalto";
import { margineAffidato } from "@/lib/subappaltatori/affidamentiCommessa";
import type { VoceSub } from "@/lib/subappaltatori/lavoriMisure";
import { useRiferimentiCostiPreventivo } from "@/hooks/useRiferimentiCostiPreventivo";
import { confrontaStorico, mediana, metadatiStorico } from "@/lib/preventivi/stimaCostiStorici";
import { formatCurrency as euro } from "@/lib/formatters";

function Storico({ voce, companyId, orderId }: { voce: VoceSub; companyId: string; orderId: string }) {
  const riferimento: VoceAnalisi = {
    id: voce.id,
    descrizione: voce.descrizione,
    quantita: voce.quantita,
    unita: voce.unita,
    prezzo: null,
    vendita: null,
    costoUnitario: null,
    fase: "",
    inclusa: true,
  };
  const query = useRiferimentiCostiPreventivo(companyId, riferimento);
  if (query.isError)
    return (
      <button type="button" onClick={() => void query.refetch()}>
        Storico non disponibile · Riprova
      </button>
    );
  if (!query.data) return <p role="status">Lettura dei consuntivi…</p>;
  const casi = confrontaStorico(
    riferimento,
    query.data.filter((c) => c.commessaId !== orderId),
    { esecuzione: "subappalto", al: new Date().toISOString() },
  );
  const prezzi = casi.map((r) => r.costi.ditte / r.quantita);
  const centrale = mediana(prezzi);
  if (centrale == null) return <p>Nessun altro cantiere confrontabile per lavorazione e unità.</p>;
  return (
    <p>
      Mediana ditte {euro(centrale)}/{voce.unita} · minimo {euro(Math.min(...prezzi))} · massimo{" "}
      {euro(Math.max(...prezzi))}
      <br />
      {metadatiStorico(casi).riepilogo} · Solo confronto, prezzi invariati.
    </p>
  );
}

export default function AnalisiAffidamento({
  companyId,
  orderId,
  contrattoId,
  contratto,
  voci,
}: DestinazioneSub & { contratto: number; voci: VoceSub[] }) {
  const accesso = useFeatureAccess("preventivi_analisi_costi");
  const permessi = usePermissions();
  const storico =
    !accesso.isLoading &&
    accesso.isEnabled &&
    accesso.accessLevel === "enabled" &&
    !permessi.isLoading &&
    !permessi.loadError &&
    permessi.canViewPreventivi &&
    permessi.canViewCosts &&
    permessi.canViewMargins;
  const a = useAffidamentiCommessa(orderId);
  const b = useVociPrevisteFasi(orderId, true);
  const [indice, scegli] = useState("");
  const voce = voci.find((v) => v.id === indice);
  const r = a.data && b.data && margineAffidato(contrattoId, contratto, b.data, a.data);
  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-3 text-sm">
      {a.isError || b.isError ? (
        <p role="alert">Collegamenti non disponibili.</p>
      ) : !r ? (
        <p role="status">Verifica degli affidamenti…</p>
      ) : r.motivo != null ? (
        <p>Margine sospeso · {r.motivo}</p>
      ) : (
        <>
          <p>
            Venduto attribuito <b>{euro(r.ricavo)}</b> − contratto {euro(contratto)} − materiali propri{" "}
            {euro(r.materiali)}
          </p>
          <p>
            Margine previsto sull’affidamento <b>{euro(r.margine)}</b>{" "}
            {r.percentuale != null && " · " + r.percentuale.toLocaleString("it-IT") + "%"}
          </p>
          <p className="text-xs">
            Prima di altri costi interni e struttura. Le quote sono già comprese nella commessa.
          </p>
        </>
      )}
      {!accesso.isLoading && !storico && (
        <p className="text-xs">Storico non disponibile per questo profilo o piano.</p>
      )}
      {storico && voci.length > 0 && (
        <label className="flex flex-wrap items-center gap-2">
          Storico aziendale
          <select
            className="min-w-0 max-w-full rounded border bg-background p-1"
            value={indice}
            onChange={(e) => scegli(e.target.value)}
          >
            <option value="">Confronta una lavorazione</option>
            {voci.map((v) => (
              <option key={v.id} value={v.id}>
                {v.descrizione} · {euro(v.prezzo)}/{v.unita}
              </option>
            ))}
          </select>
        </label>
      )}
      {storico && voce && <Storico voce={voce} companyId={companyId} orderId={orderId} />}
    </div>
  );
}
