/**
 * Render AI → Planimetrie → una pianta → «Modifica la pianta»: l'editor (fase 2) sulla
 * versione corrente. Salvando si aggiunge una versione, senza sovrascrivere quella di
 * qualcun altro salvata nel frattempo.
 */
import { verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/contexts/AuthContext";
import { EditorConSalvataggio } from "@/components/planimetrie/editor/EditorConSalvataggio";
import { TestataPlanimetrie } from "@/components/planimetrie/render/TestataPlanimetrie";
import { usePlanimetria } from "@/lib/planimetrie/archivio";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function RenderPlanimetriaModifica() {
  const t = useT();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const { effectiveCompany } = useAuth();
  const telefono = useIsMobile(640);
  const { data, isLoading, error } = usePlanimetria(id);

  if (isLoading || !effectiveCompany?.id) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-[60vh] w-full" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <TestataPlanimetrie indietro={percorsiPlanimetrie.elenco} titolo={t("Modifica la pianta")} />
        <p className="text-sm text-muted-foreground">{error instanceof Error ? error.message : t("Pianta non trovata.")}</p>
        <Button asChild variant="outline">
          <Link to={percorsiPlanimetrie.elenco}>{t("Torna alle piante")}</Link>
        </Button>
      </div>
    );
  }

  const idVerifica = params.get("verifica");
  const verifica = idVerifica ? verificheDelDocumento(data.versione.documento).find(v => v.id === idVerifica) : undefined;
  const ambito = verifica ? "fatto" : params.get("ambito") ?? "";
  const proposta = ambito.startsWith("progetto:") ? ambito.slice("progetto:".length) : "";
  const piani = data.versione.documento.livelli;
  const pianoRichiesto = verifica?.riferimento?.livelloId ?? params.get("livello");
  const piano = piani.find(p => p.id === pianoRichiesto) ?? piani.find(p => p.proposte.some(v => v.id === proposta));
  const livello = piano?.id;
  const propostaIniziale = piano?.proposte.find(v => v.id === proposta)?.id;
  const muro = verifica ? null : params.get("muro");
  const pianoIniziale = piano ?? piani[0];
  const statoIniziale = pianoIniziale?.proposte.find(v => v.id === propostaIniziale) ?? pianoIniziale?.fatto;
  const muroIniziale = statoIniziale?.muri.find(m => m.id === muro)?.id;
  return (
    <EditorConSalvataggio
      key={JSON.stringify([id, params.get("livello"), params.get("ambito"), params.get("muro"), idVerifica])}
      companyId={effectiveCompany.id}
      titoloPagina={data.riga.titolo}
      // Dal telefono la scheda riporta qui: si torna alle ultime piante, non in tondo.
      indietro={(piano, disegno) => telefono ? percorsiPlanimetrie.nuova() : percorsiPlanimetrie.pianta(id, piano, disegno)}
      iniziale={data.versione.documento}
      impiantiIniziali={!verifica && params.get("impianti")==="1"}
      livelloIniziale={livello}
      propostaIniziale={propostaIniziale}
      vistaIniziale={ambito === "fatto" ? "fatto" : propostaIniziale || ambito === "progetto" ? "progetto" : undefined}
      verificaIniziale={verifica?.id}
      muroIniziale={muroIniziale}
      planimetriaId={id}
      versioneAttesa={data.versione.numero}
    />
  );
}
