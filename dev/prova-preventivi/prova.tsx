import { PreferenzaOfferte } from "@/components/moduli/TreOfferte";
import {
  estrattoFotovoltaico,
  type FormatoFv,
} from "@/lib/preventivi/estrattiSettore";
import { useState } from "react";
import alternative from "./importi.json";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { ControlloPreventivo } from "@/components/moduli/ControlloPreventivo";
import {
  SimulaFirmaFv,
  ControlloFotovoltaico,
} from "@/components/fotovoltaico/ControlloFotovoltaico";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import { buildFvPreviewBase } from "@/lib/moduli-vendita/fvPreviewData";
import { createFullFvTemplate } from "@/lib/moduli-vendita/fullFvModules";
import { renderFvPdfHtml } from "../../supabase/functions/_shared/fvHtmlTemplate";
import { Toaster } from "sonner";
const companyId = DEMO_COMPANY_2_ID;
const dati = buildFvPreviewBase(
  createFullFvTemplate(
    {
      ragione_sociale: "Demo Azienda 2",
      condizioni_legali_testo: "Prova dimostrativa, senza valore contrattuale.",
    },
    companyId,
    "nuovo",
  ),
);
dati.azienda.name = "Demo Azienda 2";
const fv = {
  utente: "demo",
  abilitato: true,
  companyId,
  progettoId: "fv-demo",
  modello: "Nuovo impianto",
  cliente: dati.cliente.nome + " " + dati.cliente.cognome,
  email: "demo@example.invalid",
  totale: dati.costi.prezzo_vendita_iva_inclusa,
  iva: dati.costi.iva_perc,
};
function Prova() {
  const [formato, cambiaFormato] = useState<FormatoFv>("rapida");
  const [anteprima, mostra] = useState(false);
  const [indice, imposta] = useState(0);
  const r = alternative[indice];
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Toaster />
      <p className="text-sm font-semibold text-teal-800">
        Demo Azienda 2 · Solo dati dimostrativi
      </p>
      <h1 className="text-3xl font-semibold">Controllo dei preventivi</h1>
      <p>
        Prova le due modalità di invio senza contattare clienti. Gli esiti si
        azzerano quando chiudi la finestra.
      </p>
      <div className="space-y-2">
        <h2 className="font-semibold">Offerta singola o tre offerte</h2>
        <p className="text-sm">
          In questa prova le preferenze durano solo per la sessione della
          scheda.
        </p>
        <PreferenzaOfferte companyId={companyId} settore="sr" canEdit />
        <PreferenzaOfferte companyId={companyId} settore="fv" canEdit />
      </div>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="text-xl font-medium">
          Serramenti · Finestra a due ante
        </h2>
        <p>Viste interna ed esterna del configuratore · 1.159,00 €</p>
        <ControlloPreventivo
          demo
          abilitato
          utente="demo"
          companyId={companyId}
          moduleKey="sr"
          progettoId="sr-demo"
          titolo="Finestre e portefinestre"
          nomeModello="Serramenti"
          clientName="Cliente dimostrativo"
          clientEmail="demo@example.invalid"
          total={1159}
          subtotal={950}
          vatAmount={209}
          generaPdfBlob={async () => {
            const r = await fetch("./EIC-TEST-finestre.pdf");
            if (!r.ok) throw Error();
            return r.blob();
          }}
        />
      </section>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="text-xl font-medium">Ristrutturazione completa</h2>
        <p>
          Cliente Dimostrativo ·{" "}
          {r.totale.toLocaleString("it-IT", {
            style: "currency",
            currency: "EUR",
          })}
        </p>
        <label className="flex items-center gap-3">
          Sconto di prova
          <select
            className="rounded border px-3 py-2"
            value={indice}
            onChange={(e) => imposta(Number(e.target.value))}
          >
            {alternative.map((r, i) => (
              <option key={i} value={i}>
                {r.sconto}%
              </option>
            ))}
          </select>
        </label>
        <ControlloPreventivo
          demo
          abilitato
          utente="demo"
          companyId={companyId}
          moduleKey="rst"
          progettoId="rst-demo"
          titolo="EIC-TEST"
          nomeModello="Ristrutturazione completa"
          clientName="Cliente Dimostrativo"
          clientEmail="demo@example.invalid"
          key={indice}
          total={r.totale}
          subtotal={r.imponibile}
          vatAmount={r.iva}
          generaPdfBlob={async (tipo) => {
            const r = await fetch(
              "./EIC-TEST-" + alternative[indice].sconto + "-" + tipo + ".pdf",
            );
            if (!r.ok) throw Error();
            return r.blob();
          }}
        />
      </section>
      <section className="rounded-xl border p-5">
        <h2 className="text-xl font-medium">Fotovoltaico</h2>
        <ControlloFotovoltaico {...fv} />
        <div className="mb-3 flex flex-wrap gap-3">
          <select
            className="rounded border px-3 py-2"
            aria-label="Formato estratto fotovoltaico"
            value={formato}
            onChange={(e) => cambiaFormato(e.target.value as FormatoFv)}
          >
            <option value="rapida">Rapida</option>
            <option value="commerciale">Commerciale</option>
            <option value="tecnica">Tecnica</option>
          </select>
          <button className="underline" onClick={() => mostra(!anteprima)}>
            {anteprima ? "Chiudi estratto" : "Mostra estratto"}
          </button>
        </div>
        {anteprima && (
          <iframe
            sandbox=""
            title="Estratto fotovoltaico"
            className="mb-3 h-[60vh] w-full"
            srcDoc={estrattoFotovoltaico(renderFvPdfHtml(dati), formato)}
          />
        )}
        <SimulaFirmaFv
          {...fv}
          conCondizioni
          leggi={async () => renderFvPdfHtml(dati)}
        />
      </section>
    </div>
  );
}
if (
  import.meta.env.DEV &&
  location.hostname === "127.0.0.1" &&
  location.port === "8136"
)
  createRoot(document.getElementById("root")!).render(<Prova />);
