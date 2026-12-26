import { useEffect, useMemo, useState } from "react";
import VerticalWizardAiDialog from "@/components/quotes/VerticalWizardAiDialog";
import { luogoENoteAi } from "@/lib/preventivi/schedaLavoroAi";
import { useFamilies } from "@/hooks/useFamilies";
import { useDiscountRules } from "@/hooks/useDiscountRules";
import { useImmaginiModelloFirmate } from "@/hooks/useFileRiservati";
import { CAMPI_IMMAGINE_FOTOVOLTAICO } from "@/lib/storage/immaginiModelloPdf";
import {
  useFitScale,
  LARGHEZZA_A4_PX,
} from "@/components/shared/livePreview/useFitScale";
import {
  fvNativeContext,
  applyFvNativeTurn,
  type FvNativeCatalogue,
} from "@/lib/preventivi/verticalWizardDraft";
import { fvConversationPreview } from "@/lib/fotovoltaico/conversationPreview";
import { prodottoExtraConversazioneFv } from "@/lib/fotovoltaico/catalogoConversazione";
import { wizardDraftFingerprint } from "@/lib/preventivi/wizardAiDraft";
import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";
import type { FvPdfTemplateData } from "../../../supabase/functions/_shared/fvHtmlTemplate";
import { coloriFotovoltaico } from "../../../supabase/functions/_shared/temaColori";
import { nativeCatalogueCandidates } from "../../../supabase/functions/_shared/quoteNative";
import { useAziendaPerPdf } from "@/lib/serramenti/queries";
import { useGoogleMapsDocumentoFv } from "@/hooks/useGoogleMapsDocumentoFv";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

function Preview({
  data,
  catalogue,
  template,
  name,
  numero,
  createdAt,
  azienda,
}: {
  data: WizardData;
  catalogue: FvNativeCatalogue;
  template: Record<string, unknown>;
  name: string;
  numero: string;
  createdAt?: string;
  azienda?: FvPdfTemplateData["azienda"];
}) {
  const t = useT();
  const form = useImmaginiModelloFirmate(template, CAMPI_IMMAGINE_FOTOVOLTAICO),
    rules = useDiscountRules();
  const { ref: previewRef, scala } = useFitScale(LARGHEZZA_A4_PX);
  const [view, setView] = useState<{ html: string; total: number } | null>(
      null,
    ),
    [error, setError] = useState("");
  const mappe = useGoogleMapsDocumentoFv(view?.html);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (rules.isLoading || rules.isError) return;
        setView(
          fvConversationPreview(
            data,
            catalogue,
            form as FvPdfTemplateData["template"],
            name,
            rules.data ?? [],
            numero,
            { createdAt, azienda },
          ),
        );
        setError("");
      } catch (e) {
        setError((e as Error).message);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [
    data,
    catalogue,
    form,
    name,
    numero,
    createdAt,
    azienda,
    rules.data,
    rules.isLoading,
    rules.isError,
  ]);
  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border bg-white lg:h-full">
      <header className="border-b p-3">
        <h2 className="font-semibold">{t("Anteprima del modello Fotovoltaico")}</h2>
        <p className="mt-1 text-xs text-slate-500">{t("Configurazione corrente · IVA {valore}% inclusa. Rata, detrazioni e risparmi verranno ricalcolati nel passo finanziario.", { valore: (data.iva_aliquota * 100).toLocaleString(intlCampo()) })}</p>
      </header>
      {mappe.errore && <p role="alert" className="bg-orange-50 px-3 py-2 text-xs">{mappe.errore}</p>}
      {error || rules.isError ? (
        <p role="alert" className="p-3 text-orange-800">
          {error ||
            t("Regole economiche non disponibili: anteprima non aggiornata.")}
        </p>
      ) : (
        <div
          ref={previewRef}
          className="h-[65dvh] overflow-hidden bg-slate-100 lg:h-auto lg:min-h-0 lg:flex-1"
        >
          {view ? (
            <iframe
              sandbox="allow-same-origin"
              title={t("Anteprima modello fotovoltaico")}
              srcDoc={view.html}
              onLoad={e => mappe.carica(e.currentTarget.contentDocument)}
              className="border-0"
              style={{
                width: LARGHEZZA_A4_PX,
                height: `${100 / Math.max(0.2, scala)}%`,
                transform: `scale(${scala})`,
                transformOrigin: "top left",
              }}
            />
          ) : (
            <p className="p-4" role="status">
              {t("Preparo il modello…")}
            </p>
          )}
        </div>
      )}
      <footer className="border-t p-3 text-right font-semibold">
        {view
          ? t("{total} IVA inclusa", { total: view.total.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }) })
          : t("Nessun importo confermato")}
      </footer>
    </section>
  );
}
export default function FotovoltaicoConversationalAiDialog({
  data,
  companyId,
  companyName,
  projectId,
  numero,
  createdAt,
  projectVersion,
  modelTitle = "Fotovoltaico",
  template,
  catalogue: source,
  onApply,
  onClose,
}: {
  data: WizardData;
  companyId: string;
  companyName: string;
  projectId: string;
  numero: string;
  createdAt?: string;
  projectVersion?: string;
  modelTitle?: string;
  template: Record<string, unknown>;
  catalogue: Omit<FvNativeCatalogue, "products">;
  onApply: (next: WizardData) => void;
  onClose: () => void;
}) {
  const t = useT();
  const extra = useFamilies();
  const company = useAziendaPerPdf(companyId);
  const azienda = useMemo(
    () =>
      company.data
        ? {
            name: company.data.ragione_sociale ?? companyName,
            phone: company.data.telefono,
            email: company.data.email,
            website: company.data.website,
            vat_number: company.data.partita_iva,
            pec: company.data.pec,
          }
        : undefined,
    [company.data, companyName],
  );
  const previewTemplate = useMemo(
    () => ({
      ...template,
      logo_url: template.logo_url ?? company.data?.logo_url,
      ...coloriFotovoltaico(template, company.data),
    }),
    [template, company.data],
  );
  const catalogue = useMemo<FvNativeCatalogue>(
    () => ({
      ...source,
      products: extra.families
        .filter(
          (row) => row.attivo !== false && row.mostra_preventivo !== false,
        )
        .map(prodottoExtraConversazioneFv),
    }),
    [source, extra.families],
  );
  const candidates = useMemo(
    () => [
      ...(
        [
          "pannelli",
          "inverter",
          "accumuli",
          "kits",
          "products",
          "labour",
          "services",
        ] as const
      ).flatMap((key) =>
        catalogue[key].map((row) => ({
          id: String(row.id),
          kind: (
            {
              pannelli: "pannello",
              inverter: "inverter",
              accumuli: "accumulo",
              kits: "kit",
              products: "prodotto",
              labour: "manodopera",
              services: "servizio",
            } as const
          )[key],
          label: String(row.nome ?? row.descrizione ?? "Articolo").slice(
            0,
            200,
          ),
          specs: JSON.stringify({
            marca: row.marca,
            modello: row.modello,
            potenza_w: row.potenza_w,
            potenza_kw: row.potenza_kw,
            capacita_kwh: row.capacita_kwh,
            kwp: row.fv_kwp,
            accumulo_kwh: row.fv_accumulo_kwh,
            unita: row.unita_fatturazione ?? row.unita,
            da_configurare: row.configurazione_richiesta,
          }).slice(0, 1200),
        })),
      ),
    ],
    [catalogue],
  );
  return (
    <VerticalWizardAiDialog
      title={modelTitle}
      esempi={[
        t("Impianto da 6 kWp con accumulo da 10 kWh"),
        t("Aggiungi la wallbox e gli ottimizzatori"),
        t("Togli l'accumulo e metti 14 pannelli"),
      ]}
      giaNelPreventivo={`${t("{kwp} kWp · {pannelli} pannelli", {
        kwp: (data.potenza_kwp ?? 0).toLocaleString(intlCampo()), pannelli: data.numero_pannelli_scelti ?? 0 })} · ${
        data.con_accumulo ? t("accumulo {kwh} kWh", { kwh: (data.capacita_accumulo_kwh ?? 0).toLocaleString(intlCampo()) }) : t("Senza accumulo")}`}
      companyId={companyId}
      datiLavoro={luogoENoteAi({ via: data.indirizzo, cap: data.cap, citta: data.comune, provincia: data.provincia })}
      current={data}
      fingerprint={wizardDraftFingerprint([
        data,
        projectId,
        companyId,
        template,
        projectVersion,
      ])}
      onClose={onClose}
      loadingNote={extra.isLoading ? "Carico il listino fotovoltaico… un attimo, poi puoi scrivere." : null}
      context={(draft, query) => {
        if (extra.isLoading || extra.isError)
          throw new Error(extra.isError ? "Non riesco a caricare il listino fotovoltaico: riapri la finestra e riprova." : "Attendi il caricamento del listino FV o riprova.");
        const ctx = fvNativeContext(draft, modelTitle, []),
          used = new Set(
            ctx.current.flatMap((r) =>
              r.fields.filter((f) => /Id$/.test(f.key)).map((f) => f.value),
            ),
          );
        return {
          ...ctx,
          catalogue: nativeCatalogueCandidates(candidates, used, query),
        };
      }}
      applyProposal={async (draft, turn, manual) =>
        applyFvNativeTurn(draft, turn, catalogue, manual)
      }
      preview={(draft) => (
        <Preview
          data={draft}
          catalogue={catalogue}
          template={previewTemplate}
          name={companyName}
          numero={numero}
          createdAt={createdAt}
          azienda={azienda}
        />
      )}
      summary={(draft) => (
        <ul className="space-y-1">
          <li>{t("{prima} → {dopo} kWp · {pannelli} pannelli · accumulo {accumulo} kWh", { prima: String(data.potenza_kwp ?? ""), dopo: String(draft.potenza_kwp ?? ""), pannelli: String(draft.numero_pannelli_scelti ?? ""), accumulo: String(draft.capacita_accumulo_kwh ?? "") })}</li>
          <li>{t("{prodotti} prodotti extra · {manodopera} righe di manodopera · {servizi} servizi", { prodotti: draft.prodotti_extra.length, manodopera: draft.manodopera_righe.length, servizi: draft.servizi_righe.length })}</li>
          <li>
            {t("Cliente, tetto, IVA, sconti e modello invariati. Le modifiche sono trasferite alla Fase 4: il salvataggio avviene con «Salva e continua», in un’unica transazione sul preventivo.")}
          </li>
        </ul>
      )}
      onCommit={(draft) => onApply(draft)}
    />
  );
}
