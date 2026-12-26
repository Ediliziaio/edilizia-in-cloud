import { useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { controlloPrimaDellUso, NOMI_USO_PIANTA, type UsoPlanimetria } from "../../../shared/planimetrie/verificaDocumento.ts";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ElencoControlli({ controllo, modifica }: { controllo: ReturnType<typeof controlloPrimaDellUso>; modifica?: string }) {
  const voci = [...controllo.correzioni, ...controllo.daVerificare.map((v): (typeof controllo.correzioni)[number] & { verifica: string }=>({
    verifica:v.id,
    descrizione:v.descrizione, livelloId:v.riferimento?.livelloId, ambito:"fatto"
  }))];
  return <ul className="max-h-64 list-disc space-y-1 overflow-y-auto pl-5">{voci.map((voce,i)=>{
    if (!modifica) return <li key={i}>{voce.descrizione}</li>;
    const [path,query] = modifica.split("?");
    const params = new URLSearchParams(query);
    params.delete("verifica");
    if ("verifica" in voce && typeof voce.verifica === "string") params.set("verifica", voce.verifica);
    if (voce.livelloId) params.set("livello",voce.livelloId);
    if (voce.ambito) params.set("ambito",voce.ambito);
    if (voce.muroId) params.set("muro",voce.muroId); else params.delete("muro");
    return <li key={i}><Link className="underline" to={path+(params.size ? "?"+params : "")}>{voce.descrizione}</Link></li>;
  })}</ul>;
}

export function StatoVerificaDocumento({ documento, modifica }: { documento: Planimetria; modifica?: string }) {
  const t = useT();
  const c = useMemo(() => controlloPrimaDellUso(documento, "computo"), [documento]);
  if (!documento.letturaDocumento && c.ok) return null;
  return <section aria-label={t("Controllo prima di utilizzare la pianta")} className={`rounded-xl border p-3 text-sm ${c.ok ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-orange-200 bg-orange-50 text-orange-950"}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-2 font-semibold">{c.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}{c.ok ? t("Documento verificato su questo disegno") : t("{n} controlli da completare", { n: c.daVerificare.length + c.problemi.length })}</p>{modifica && !c.ok && <Button size="sm" variant="outline" asChild><Link to={modifica}>{t("Confronta e verifica")}</Link></Button>}</div>
    <p className="mt-1 text-xs">{c.ok ? t("Le conferme sono salvate con la pianta. Se cambia la geometria interessata, il controllo si riapre.") : c.prontoPerRender ? t("Vista 3D e render pronti. Completa i controlli tecnici per computo e PDF definitivo.") : t("Completa le verifiche per 3D, render, computo e PDF definitivo. Puoi modificare la pianta e scaricare il fascicolo come bozza preliminare.")}</p>
    {!c.ok && <ElencoControlli controllo={c} modifica={modifica}/>}
    <div className="mt-2 flex flex-wrap gap-2 text-xs">{Object.entries(NOMI_USO_PIANTA).map(([k, nome]) => <span key={k} className="rounded-md border border-current/15 bg-white/60 px-2 py-1">{k === "pdf" ? t("PDF definitivo") : t(nome)}: {(k === "pdf" || k === "computo" ? c.ok : c.prontoPerRender) ? t("pronto") : t("da verificare")}</span>)}</div>
  </section>;
}

export function ControlloUsoBloccato({ documento, uso, modifica }: { documento: Planimetria; uso: UsoPlanimetria; modifica?: string }) {
  const t = useT();
  const c = controlloPrimaDellUso(documento, uso);
  if (c.ok) return null;
  return <div role="alert" className="space-y-3 rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950"><h3 className="font-semibold">{t("Prima di {uso}, verifica il documento", { uso: t(NOMI_USO_PIANTA[uso]) })}</h3><ElencoControlli controllo={c} modifica={modifica}/>{modifica && <Button asChild size="sm" variant="outline"><Link to={modifica}>{documento.letturaDocumento ? t("Apri confronto foto e pianta") : t("Apri editor")}</Link></Button>}</div>;
}
