import {RiepilogoCommerciale} from "./RiepilogoCommerciale";
import { SeTreOfferte } from "./TreOfferte";
import { lazy, Suspense, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { conClausoleDelDocumento } from "@/lib/fea/clausoleDelDocumento";
import { verificaInvio } from "@/lib/preventivi/verificaOfferta";
import type { PropsInvio } from "./InviaFirmaCard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const Preview = lazy(() =>
  import("@/components/shared/PdfBlobLivePreviewPanel").then((m) => ({
    default: m.PdfBlobLivePreviewPanel,
  })),
);
const euro = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
type Variante = { nome: string; totale: number; iva: number; netto: number };
type Prova = {
  pdf: Blob;
  hash: string;
  clausole: number | undefined;
  stato: "inviato" | "accettato" | "rifiutato";
};
type Dati = PropsInvio & {
  demo: boolean;
  abilitato: boolean;
  mobile?: boolean;
  utente?: string;
};
export function Confronto({
  p,
}: {
  p: Pick<
    Dati,
    | "utente"
    | "companyId"
    | "moduleKey"
    | "progettoId"
    | "subtotal"
    | "total"
    | "vatAmount"
    | "disabled"
    | "abilitato"
  >;
}) {
  const t = useT();
  const key = JSON.stringify([
    "eic.alternative.1",
    p.utente,
    p.companyId,
    p.moduleKey,
    p.progettoId,
  ]);
  const [nome, setNome] = useState("");
  const [errore, setErrore] = useState(false);
  const [righe, setRighe] = useState<Variante[]>(() => {
    try {
      const arr = JSON.parse(sessionStorage.getItem(key) ?? "[]");
      return Array.isArray(arr) &&
        arr.length <= 3 &&
        arr.every(
          (x) =>
            typeof x?.nome === "string" &&
            [x.totale, x.netto, x.iva].every(Number.isFinite),
        )
        ? arr
        : [];
    } catch {
      return [];
    }
  });
  function salva(v: Variante[]) {
    setRighe(v);
    try {
      sessionStorage.setItem(key, JSON.stringify(v));
      setErrore(false);
    } catch {
      setErrore(true);
    }
  }
  return (
    <details className="border-t py-2">
      <summary className="cursor-pointer font-medium">
        {t("Confronta alternative")} · {righe.length}/3
      </summary>
      <p className="my-2 text-muted-foreground">
        {t(
          "Memorizza gli importi attuali, modifica il preventivo e torna qui per confrontarli. Il confronto resta in questa scheda e non cambia il PDF.",
        )}
      </p>
      {righe.map((r, i) => (
        <div
          key={r.nome}
          className="flex flex-wrap items-center justify-between gap-2 border-b py-2"
        >
          <div className="min-w-0 break-words">
            <b>
              {r.nome} · {euro(r.totale)}
            </b>{" "}
            · {i === 0 ? t("Base") : euro(r.totale - righe[0].totale)}
            <div>
              {t("Imponibile")} {euro(r.netto)} · IVA {euro(r.iva)}
            </div>
          </div>
          <button
            type="button"
            className="underline"
            onClick={() => salva(righe.filter((x) => x !== r))}
          >
            {t("Rimuovi")} {r.nome}
          </button>
        </div>
      ))}
      {p.abilitato && righe.length < 3 && (
        <div className="flex flex-wrap gap-2 pt-2">
          <input
            aria-label={t("Nome alternativa")}
            maxLength={54}
            className="min-w-0 flex-1 rounded border bg-background px-2 py-1"
            placeholder={t("Es. Con posa inclusa")}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <Button
            size="sm"
            type="button"
            variant="outline"
            disabled={
              !nome.trim() ||
              righe.some((r) => r.nome === nome.trim()) ||
              p.disabled ||
              ![p.subtotal, p.vatAmount, p.total].every(Number.isFinite) ||
              Math.abs(p.subtotal + p.vatAmount - p.total) > 0.03 ||
              p.total <= 0
            }
            onClick={() => {
              salva([
                ...righe,
                {
                  nome: nome.trim(),
                  totale: p.total,
                  iva: p.vatAmount,
                  netto: p.subtotal,
                },
              ]);
              setNome("");
            }}
          >
            {t("Memorizza importi")}
          </Button>
        </div>
      )}
      {errore && (
        <p role="alert">
          {t("Confronto temporaneo. Il browser non consente di conservarlo.")}
        </p>
      )}
    </details>
  );
}
export function ControlloPreventivo(p: Dati) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [prova, setProva] = useState<Prova | null>(null);
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState(false);
  const note = verificaInvio(
    { ...p, clientName: p.clientName.trim() === "Cliente" ? "" : p.clientName },
    p.clientEmail ?? "",
  );
  if (
    p.cointestatario?.nome?.trim() &&
    (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.cointestatario.email?.trim() ?? "") ||
      p.clientEmail?.trim().toLowerCase() ===
        p.cointestatario.email?.trim().toLowerCase())
  )
    note.push("Verifica l’email del cointestatario");
  const disponibile = p.pdfDisponibile ?? !p.disabled;
  async function simula() {
    setBusy(true);
    setErrore(false);
    try {
      const { risultato: pdf, clausole } = await conClausoleDelDocumento(() =>
        p.generaPdfBlob("firma"),
      );
      const bytes = await pdf.arrayBuffer();
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-")
        throw Error();
      const { PDFDocument } = await import("pdf-lib");
      const documento = await PDFDocument.load(new Uint8Array(bytes));
      if (!documento.getPageCount()) throw Error();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      setProva({ pdf, hash, clausole: clausole?.length, stato: "inviato" });
    } catch {
      setErrore(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          setOpen(v);
          setProva(null);
          setErrore(false);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-w-0 whitespace-normal"
        >
          {p.mobile
            ? t("Controlla")
            : p.demo
              ? t("Controlla e simula firma")
              : t("Controlla preventivo")}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-5xl flex-col gap-2 overflow-auto p-4 text-sm">
        <DialogTitle className="pr-6">{p.nomeModello || p.titolo}</DialogTitle>
        <DialogDescription>
          {p.clientName} · {p.titolo}
        </DialogDescription>
        <div className="grid gap-3 lg:grid-cols-[17rem_1fr]">
          <div className="space-y-2 text-xs">
            <div className="rounded-lg bg-muted p-3">
              <strong className="block text-lg">{euro(p.total)}</strong>
              {t("Imponibile")} {euro(p.subtotal)} · IVA {euro(p.vatAmount)}
              <p>
                {t("Validità")} · {p.validityDays ?? 30} {t("giorni")}
              </p>
            </div>
            <RiepilogoCommerciale dati={p.commerciale} totale={p.total}/>
            {p.disabled && <p>{p.disabledReason}</p>}
            {note.map((n) => (
              <p key={n} className="text-orange-800">
                {t(n)}
              </p>
            ))}
            {p.demo && (
              <div className="space-y-2 rounded-lg border border-orange-300 p-3">
                <b>{t("Prova locale · Demo Azienda 2")}</b>
                <p>
                  {t(
                    "Nessuna email o firma reale. La prova termina alla chiusura.",
                  )}
                </p>
                {!prova ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      busy ||
                      !disponibile ||
                      !p.abilitato ||
                      p.disabled ||
                      !!note.length
                    }
                    onClick={simula}
                  >
                    {busy ? t("Preparazione…") : t("Simula invio")}
                  </Button>
                ) : (
                  <>
                    <p role="status">
                      {t("Esito simulato")} · {prova.stato}
                    </p>
                    <details>
                      <summary className="cursor-pointer">
                        {t("Impronta del PDF")}
                      </summary>
                      <p className="break-all">SHA-256 · {prova.hash}</p>
                    </details>
                    <p>
                      {prova.clausole === undefined
                        ? t("Controlla le condizioni nel PDF completo")
                        : t("Clausole da approvare") + " · " + prova.clausole}
                    </p>
                    {prova.stato === "inviato" ? (
                      <div className="flex flex-wrap gap-2">
                        {(["accettato", "rifiutato"] as const).map((stato) => (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            key={stato}
                            onClick={() => setProva({ ...prova, stato })}
                          >
                            {stato === "accettato"
                              ? t("Simula firma")
                              : t("Simula rifiuto")}
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="underline"
                        onClick={() => setProva(null)}
                      >
                        {t("Ripeti prova")}
                      </button>
                    )}
                  </>
                )}
                {errore && (
                  <p role="alert">
                    {t("Non riesco a preparare il PDF per la firma.")}
                  </p>
                )}
              </div>
            )}
            <p className="text-muted-foreground">
              {t(
                "Apri Pagine e verifiche per controllare i testi e scaricare un estratto.",
              )}
            </p>
            {p.moduleKey === "sr" || p.moduleKey === "fv" ? (
              <SeTreOfferte companyId={p.companyId} settore={p.moduleKey}>
                <Confronto p={p} />
              </SeTreOfferte>
            ) : (
              <Confronto p={p} />
            )}
          </div>
          {open && disponibile && (
            <div className="h-[66dvh] min-w-0">
              <Suspense fallback={t("Preparazione…")}>
                <Preview
                  key={prova?.hash ?? "copia"}
                  depsKey={prova?.hash ?? "copia"}
                  headerLabel={
                    prova
                      ? t("Copia per firma · simulazione")
                      : t("PDF cliente")
                  }
                  fitWholePage
                  activeSection="page_anteprima"
                  showDownloadOnMobile
                  requireRenderedDownload
                  downloadFileName="Preventivo.pdf"
                  renderBlobUrl={async () =>
                    createPdfPreviewUrl(
                      prova?.pdf ?? (await p.generaPdfBlob("copia")),
                    )
                  }
                />
              </Suspense>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
