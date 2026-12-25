import { UniformSelect } from "@/components/ui/uniform-select";
import { type ReactNode, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  riepilogoQuadro,
  type RigaQuadroDocumentale,
  STATI_QUADRO,
} from "@/lib/sicurezza/quadroDocumentale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const dataIt = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : s;
export function QuadroDocumentaleCommessa({
  righe,
  caricamento,
  parziale,
  imprese,
  persone,
  fasi,
  azione,
  onFascicolo,
  filtroIniziale = "tutti",
}: {
  righe: RigaQuadroDocumentale[];
  caricamento: boolean;
  parziale: boolean;
  imprese: Record<string, string>;
  persone: Record<string, string>;
  fasi: Record<string, string>;
  azione: (r: RigaQuadroDocumentale) => ReactNode;
  onFascicolo: () => void;
  filtroIniziale?: "tutti" | "registrati";
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState<string>(filtroIniziale);
  const [titolare, setTitolare] = useState("tutti");
  const [pagina, setPagina] = useState(0);
  const conta = riepilogoQuadro(righe);
  const titolareRiga = (r: RigaQuadroDocumentale) =>
    [
      r.personaId ? persone[r.personaId] || t("Addetto esterno collegato") : null,
      r.subId
        ? imprese[r.subId] || t("Impresa collegata")
        : !r.personaId
          ? t("Cantiere / propria impresa")
          : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const filtrate = righe.filter(
    (r) =>
      (filtro === "tutti" ||
        (filtro === "registrati" && r.origine === "fascicolo") ||
        (filtro === "archivio" && r.origine === "archivio") ||
        (filtro === "ricevere" && r.stato === "da_ricevere") ||
        (filtro === "verificare" &&
          ["da_verificare", "integrazione"].includes(r.stato)) ||
        (filtro === "scadenze" &&
          ["scaduto", "in_scadenza"].includes(r.stato))) &&
      (titolare === "tutti" ||
        (titolare === "propria" && !r.subId) ||
        r.subId === titolare) &&
      `${r.titolo} ${r.tipo} ${titolareRiga(r)} ${r.referente || ""}`
        .toLocaleLowerCase("it")
        .includes(cerca.trim().toLocaleLowerCase("it")),
  );
  const ultima = Math.max(0, Math.ceil(filtrate.length / 20) - 1);
  const attuale = Math.min(pagina, ultima);
  const visibili = filtrate.slice(attuale * 20, (attuale + 1) * 20);
  const voci = [
    { id: "registrati", titolo: t("Requisiti registrati"), n: conta.registrati },
    { id: "ricevere", titolo: t("Da ricevere"), n: conta.daRicevere },
    {
      id: "verificare",
      titolo: t("Verifiche / integrazioni"),
      n: conta.daVerificare,
    },
    { id: "scadenze", titolo: t("Scadenze da gestire"), n: conta.scadenze },
    { id: "archivio", titolo: t("Archivio da riconciliare"), n: conta.archivio },
  ];
  return (
    <Card id="quadro-documentale">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            {t("Quadro documentale della commessa")}
          </CardTitle>
          <Button size="sm" variant="outline" onClick={onFascicolo}>
            {t("Gestisci fascicolo")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Documenti e richieste già registrati per i soggetti, la fase e la data selezionati. Il quadro non rappresenta tutti gli obblighi del cantiere e non attesta idoneità, firme o autorizzazioni.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {parziale && (
          <p
            role="alert"
            className="rounded-md border border-orange-300 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 p-3 text-sm text-orange-800 dark:text-orange-300"
          >
            {t("Fonti parziali o non disponibili: i conteggi non confermano la completezza. Consulta gli avvisi e riprova il caricamento della fonte.")}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {voci.map((v) => (
            <button
              key={v.id}
              type="button"
              disabled={caricamento}
              aria-pressed={filtro === v.id}
              className={`rounded-lg border p-3 text-left ${
                filtro === v.id
                  ? "border-primary bg-primary/5"
                  : "bg-slate-50/60 hover:bg-slate-100"
              }`}
              onClick={() => {
                setFiltro(filtro === v.id ? "tutti" : v.id);
                setPagina(0);
              }}
            >
              <span className="block text-xs text-muted-foreground">
                {v.titolo}
              </span>
              <strong className="mt-1 block text-xl">
                {caricamento ? "…" : parziale ? "—" : v.n}
              </strong>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={filtro === "tutti" ? "scelta" : "outline"}
            onClick={() => {
              setFiltro("tutti");
              setPagina(0);
            }}
          >
            {t("Tutti i record")}
          </Button>
          <Input
            className="min-w-48 flex-1"
            aria-label={t("Cerca nel quadro documentale")}
            placeholder={t("Documento, impresa, persona o referente…")}
            value={cerca}
            onChange={(e) => {
              setCerca(e.target.value);
              setPagina(0);
            }}
          />
          <UniformSelect
            aria-label={t("Titolare nel quadro documentale")}
            className="h-10 max-w-full rounded-md border bg-background px-2 text-sm"
            value={titolare}
            onChange={(e) => {
              setTitolare(e.target.value);
              setPagina(0);
            }}
          >
            <option value="tutti">{t("Tutti i titolari")}</option>
            <option value="propria">{t("Cantiere / propria impresa")}</option>
            {Object.entries(imprese).map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </UniformSelect>
        </div>
        {caricamento ? (
          <p role="status" className="py-4 text-sm">
            {t("Lettura delle fonti documentali…")}
          </p>
        ) : !righe.length ? (
          <div className="rounded-lg border border-dashed p-4 text-sm">
            <p>{t("Nessun requisito o documento disponibile in questo contesto.")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Definisci l’applicabilità con il responsabile competente e registra le richieste nel fascicolo. Un quadro vuoto non indica che il cantiere sia completo.")}
            </p>
          </div>
        ) : !filtrate.length ? (
          <p className="py-4 text-sm text-muted-foreground">
            {t("Nessun record con questi filtri.")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                {t("Documenti e richieste nel contesto della commessa")}
              </caption>
              <thead className="bg-slate-50 text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">{t("Documento / titolare")}</th>
                  <th className="p-3">{t("Stato / fonte")}</th>
                  <th className="p-3">{t("Fase / periodo / scadenza")}</th>
                  <th className="p-3 text-right">{t("Prossima azione")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visibili.map((r) => (
                  <tr key={r.chiave}>
                    <td className="p-3 align-top">
                      <p className="font-medium">{r.titolo}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {titolareRiga(r)}
                      </p>
                      {r.referente && (
                        <p className="text-xs text-muted-foreground">{t("Referente: {nome}", { nome: String(r.referente ?? "") })}</p>
                      )}
                    </td>
                    <td className="p-3 align-top">
                      <Badge
                        variant="outline"
                        className={
                          ["scaduto", "integrazione"].includes(r.stato)
                            ? "border-orange-300 dark:border-orange-500/30 text-orange-800 dark:text-orange-300"
                            : ""
                        }
                      >
                        {t(STATI_QUADRO[r.stato])}
                      </Badge>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.origine === "fascicolo"
                          ? t("Fascicolo e richieste")
                          : t("Archivio precedente")}
                      </p>
                      {r.origineDaChiarire && (
                        <p className="mt-1 text-xs text-orange-800 dark:text-orange-300">
                          {t("Origine / applicabilità da verificare")}
                        </p>
                      )}
                      {r.origine === "archivio" && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("La presenza del file non documenta una verifica nel fascicolo.")}
                        </p>
                      )}
                    </td>
                    <td className="p-3 align-top text-xs text-muted-foreground">
                      <p>
                        {r.faseId
                          ? fasi[r.faseId] || t("Fase collegata")
                          : r.origine === "archivio"
                            ? t("Fase / periodo da verificare")
                            : t("Non limitato a una fase")}
                      </p>
                      {(r.dal || r.al) && (
                        <p>
                          {t("Applicabilità:")}{" "}
                          {r.dal ? dataIt(r.dal) : t("inizio non delimitato")} –{" "}
                          {r.al ? dataIt(r.al) : t("fine non delimitata")}
                        </p>
                      )}
                      {r.scadenza && (
                        <p>{t("Scadenza documento: {scadenza}", { scadenza: String(dataIt(r.scadenza) ?? "") })}</p>
                      )}
                      {r.termine && (
                        <p>{t("Termine richiesta: {termine}", { termine: String(dataIt(r.termine) ?? "") })}</p>
                      )}
                      {!r.haFile && r.stato !== "non_applicabile" && (
                        <p>{t("Originale da acquisire")}</p>
                      )}
                    </td>
                    <td className="p-3 text-right align-top">{azione(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!caricamento && filtrate.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t("{attuale}–{valore} di {n} record con i filtri attuali", { attuale: attuale * 20 + 1, valore: Math.min((attuale + 1) * 20, filtrate.length), n: filtrate.length })}</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={attuale === 0}
                onClick={() => setPagina(attuale - 1)}
              >
                {t("Precedenti")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={attuale === ultima}
                onClick={() => setPagina(attuale + 1)}
              >
                {t("Successivi")}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
