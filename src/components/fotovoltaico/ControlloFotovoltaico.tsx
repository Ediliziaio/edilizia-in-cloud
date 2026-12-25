import { SeTreOfferte } from "@/components/moduli/TreOfferte";
import { useRef, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Confronto } from "@/components/moduli/ControlloPreventivo";
import { verificaInvio, verificaPagina, type EsitoPagina } from "@/lib/preventivi/verificaOfferta";
import { aliquotaIvaFv } from "@/lib/fotovoltaico/importoPreventivo";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";

type Dati = {
  companyId: string;
  progettoId: string;
  utente: string;
  abilitato: boolean;
  cliente: string;
  email: string;
  totale: number;
  iva: unknown;
  modello?: string;
  giorni?: number;
};
const euro = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
function riepilogo(p: Dati) {
  const total = Math.round(p.totale * 100) / 100;
  const subtotal = Math.round((total * 100) / (1 + aliquotaIvaFv(p.iva))) / 100;
  const vatAmount = Math.round((total - subtotal) * 100) / 100;
  const note = verificaInvio(
    {
      clientName: p.cliente,
      subtotal,
      vatAmount,
      total,
      validityDays: p.giorni,
    },
    p.email,
  );
  return { subtotal, vatAmount, total, note };
}
export function ControlloFotovoltaico(p: Dati) {
  const t = useT();
  const dati = riepilogo(p);
  return (
    <section className="my-3 space-y-2 rounded-xl border bg-background p-3 text-sm">
      <strong>
        {p.modello || t("Fotovoltaico")} · {p.cliente}
      </strong>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <b>{euro.format(dati.total)}</b>
        <span>
          {t("Imponibile")} {euro.format(dati.subtotal)}
        </span>
        <span>IVA {euro.format(dati.vatAmount)}</span>
        <span>
          {t("Validità")} {p.giorni ?? 30} {t("giorni")}
        </span>
      </div>
      {dati.note.map((n) => (
        <p className="text-orange-800" key={n}>
          {t(n)}
        </p>
      ))}
      <SeTreOfferte companyId={p.companyId} settore="fv">
        <Confronto
          key={JSON.stringify([p.companyId, p.progettoId, p.utente])}
          p={{ ...p, ...dati, moduleKey: "fv" }}
        />
      </SeTreOfferte>
    </section>
  );
}

type Documento = Dati & {
  leggi: () => Promise<string>;
  conCondizioni: boolean;
};
export function SimulaFirmaFv(p: Documento) {
  const t = useT();
  const [copia, setCopia] = useState<{ html: string; hash: string; avvisi: EsitoPagina[] } | null>(
    null,
  );
  const richiesta = useRef(0);
  const [fase, setFase] = useState<
    | "attesa"
    | "caricamento"
    | "pronto"
    | "inviato"
    | "accettato"
    | "rifiutato"
    | "errore"
  >("attesa");
  if (
    !import.meta.env.DEV ||
    import.meta.env.VITE_UFFICIO_LOCAL_COPY !== "1" ||
    p.companyId !== DEMO_COMPANY_2_ID ||
    !p.abilitato
  )
    return null;
  async function carica() {
    const id = ++richiesta.current;
    setFase("caricamento");
    try {
      const html = await p.leggi();
      if (
        !/<head\b[^>]*>/i.test(html) ||
        !/<html\b/i.test(html) ||
        !/<\/html>/i.test(html) ||
        !/<div\b[^>]*class=["']page["']/i.test(html)
      )
        throw Error();
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(html),
      );
      if (id !== richiesta.current) return;
      // Il template resta inerte, senza eseguire script o richiedere immagini.
      const modello = document.createElement("template");
      modello.innerHTML = html;
      modello.content.querySelectorAll("style,script,noscript").forEach(n => n.remove());
      const avvisi = Array.from(modello.content.querySelectorAll(".page"), (el,i) => ({
        pagina: i+1, note: verificaPagina((el.textContent ?? "").replace(/\s+/g," "))
      })).filter(p => p.note.length > 0);
      setCopia({
        html, avvisi,
        hash: Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join(""),
      });
      setFase("pronto");
    } catch {
      if (id === richiesta.current) setFase("errore");
    }
  }
  return (
    <Dialog
      onOpenChange={(v) => {
        if (!v) {
          richiesta.current++;
          setCopia(null);
          setFase("attesa");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          {t("Simula firma FV")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] w-[96vw] max-w-5xl overflow-auto">
        <DialogTitle>{t("Prova locale · Demo Azienda 2")}</DialogTitle>
        <DialogDescription>
          {t("Documento fotovoltaico emesso. Nessuna email o firma reale.")}
        </DialogDescription>
        <ControlloFotovoltaico {...p} />
        {!p.conCondizioni && (
          <p role="alert">
            {t(
              "Per la prova serve una copia emessa con le condizioni contrattuali.",
            )}
          </p>
        )}
        {!copia ? (
          <Button
            type="button"
            onClick={carica}
            disabled={fase === "caricamento" || !p.conCondizioni}
          >
            {t("Controlla documento")}
          </Button>
        ) : (
          <>
            {copia.avvisi.length > 0 && (
              <details className="max-h-36 overflow-auto rounded-lg bg-orange-50 p-2 text-xs text-orange-950">
                <summary className="cursor-pointer">{t("Pagine da verificare")} · {copia.avvisi.length}</summary>
                {copia.avvisi.map(a => <p key={a.pagina}>{t("Pagina")} {a.pagina} · {a.note.map(n=>t(n)).join(" · ")}</p>)}
              </details>
            )}
            <iframe
              sandbox=""
              title={t("Documento fotovoltaico")}
              className="h-[50dvh] w-full rounded-lg border"
              srcDoc={copia.html.replace(
                /<head\b[^>]*>/i,
                (m) =>
                  m +
                  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:\"><style>.pdf-action-bar{display:none!important}</style>",
              )}
            />
            <details className="break-all text-xs">
              <summary>{t("Impronta del documento")}</summary>SHA-256 ·{" "}
              {copia.hash}
            </details>
            <p role="status">
              {t("Esito simulato")} · {fase}
            </p>
            {fase === "pronto" && (
              <Button
                type="button"
                disabled={!!riepilogo(p).note.length}
                onClick={() => setFase("inviato")}
              >
                {t("Simula invio")}
              </Button>
            )}
            {fase === "inviato" && (
              <div className="flex gap-2">
                <Button type="button" onClick={() => setFase("accettato")}>
                  {t("Simula firma")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFase("rifiutato")}
                >
                  {t("Simula rifiuto")}
                </Button>
              </div>
            )}
          </>
        )}
        {fase === "errore" && (
          <p role="alert">
            {t("Copia non disponibile o incompleta. Riprova.")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
