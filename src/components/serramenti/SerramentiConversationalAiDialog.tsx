import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import VerticalWizardAiDialog from "@/components/quotes/VerticalWizardAiDialog";
import { luogoENoteAi } from "@/lib/preventivi/schedaLavoroAi";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { useFamilies } from "@/hooks/useFamilies";
import { useSupplierProductLines } from "@/features/serramenti-listini/hooks/useSupplierProductLines";
import {
  useAziendaPerPdf,
  useTemplatePdf,
  useTariffeManodopera,
  SR_QK,
} from "@/lib/serramenti/queries";
import { listGrigliaByFamily } from "@/lib/serramenti/api";
import { serramentiConversationPricing } from "@/lib/serramenti/conversationPricing";
import {
  srConversationPayload,
  saveLocalSrConversation,
} from "@/lib/serramenti/conversationSave";
import {
  applySrNativeTurn,
  srNativeContext,
} from "@/lib/preventivi/verticalWizardDraft";
import { wizardDraftFingerprint } from "@/lib/preventivi/wizardAiDraft";
import { supabase } from "@/integrations/supabase/client";
import type { SrProgettoDetail } from "@/types/serramenti";
import { nativeCatalogueCandidates } from "../../../supabase/functions/_shared/quoteNative";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function SerramentiConversationalAiDialog({
  detail,
  onClose,
  onInserted,
}: {
  detail: SrProgettoDetail;
  onClose: () => void;
  onInserted?: (id: string) => void;
}) {
  const tr = useT();
  const [base] = useState(() => structuredClone(detail));
  const company = useAziendaPerPdf(detail.progetto.company_id),
    template = useTemplatePdf(),
    tariffe = useTariffeManodopera();
  const { families, isLoading, isError } = useFamilies(),
    {
      lines,
      isLoading: linesLoading,
      isError: linesError,
    } = useSupplierProductLines();
  const qc = useQueryClient();
  const catalogue = useMemo(
    () => [
      ...families.map((f) => ({
        id: f.id,
        kind: "famiglia",
        label: f.nome.slice(0, 200),
        specs: JSON.stringify({
          prezzo: f.modalita_prezzo_base,
          assi: f.axes.map((a) => ({
            asse: a.codice,
            nome: a.nome,
            obbligatorio: a.obbligatorio,
            valori: a.values
              .filter((v) => v.attivo)
              .map((v) => ({ id: v.id, label: v.label, scelte: v.opzioni })),
          })),
        }).slice(0, 1200),
      })),
      ...(tariffe.data ?? []).map((t) => ({
        id: t.id,
        kind: "servizio",
        label: t.nome.slice(0, 200),
        specs: t.unita_fatturazione ?? t.unita ?? "",
      })),
      ...lines.map((l) => ({
        id: l.id,
        kind: "supplierLine",
        label: l.nome.slice(0, 200),
        specs: "",
      })),
    ],
    [families, tariffe.data, lines],
  );
  const title =
    base.progetto.intervento_titolo || tr("Serramenti · configurazione tecnica");
  const ready =
    !isLoading &&
    !linesLoading &&
    !tariffe.isLoading &&
    !template.isLoading &&
    !company.isLoading;
  const failed =
    isError ||
    linesError ||
    tariffe.isError ||
    template.isError ||
    company.isError;
  const resolver = useMemo(
    () =>
      serramentiConversationPricing(
        families,
        tariffe.data ?? [],
        lines,
        listGrigliaByFamily,
      ),
    [families, tariffe.data, lines],
  );
  return (
    <VerticalWizardAiDialog
      title={title}
      esempi={[
        tr("2 finestre a due ante 120×140 in soggiorno e una portafinestra 130×220 in cucina"),
        tr("Aggiungi le zanzariere a tutte le finestre"),
        tr("Togli la portafinestra e metti la posa in opera"),
      ]}
      giaNelPreventivo={[
        base.serramenti.length === 1 ? tr("1 serramento") : base.serramenti.length ? tr("{n} serramenti", { n: base.serramenti.length }) : null,
        base.accessori.length === 1 ? tr("1 complemento") : base.accessori.length ? tr("{n} complementi", { n: base.accessori.length }) : null,
        base.servizi.length === 1 ? tr("1 servizio") : base.servizi.length ? tr("{n} servizi", { n: base.servizi.length }) : null,
      ].filter(Boolean).join(" · ") || tr("ancora niente: parti da zero")}
      companyId={base.progetto.company_id}
      datiLavoro={luogoENoteAi({
        // Senza un indirizzo del cantiere i lavori sono a casa del cliente, come nel PDF.
        ...(base.progetto.cantiere_indirizzo || base.progetto.cantiere_citta
          ? { via: base.progetto.cantiere_indirizzo, cap: base.progetto.cantiere_cap, citta: base.progetto.cantiere_citta, provincia: base.progetto.cantiere_provincia }
          : { via: base.progetto.cliente_indirizzo, cap: base.progetto.cliente_cap, citta: base.progetto.cliente_citta, provincia: base.progetto.cliente_provincia }),
        note: base.progetto.note_cliente,
      })}
      current={base}
      onClose={onClose}
      fingerprint={wizardDraftFingerprint(detail)}
      context={(draft, query) => {
        if (!ready || failed)
          throw new Error(
            tr("Attendi il caricamento del listino e del modello; se necessario riapri la chat."),
          );
        const used = new Set([
          ...draft.serramenti.flatMap((r) => [
            r.family_id,
            r.supplier_product_line_id,
          ]),
          ...draft.accessori.flatMap((r) => [
            r.family_id,
            r.supplier_product_line_id,
          ]),
          ...draft.servizi.map((r) => r.tariffa_id),
        ]);
        const candidates = nativeCatalogueCandidates(catalogue, used, query);
        return srNativeContext(draft, title, candidates);
      }}
      applyProposal={(draft, turn, manual) =>
        applySrNativeTurn(draft, turn, catalogue, resolver, manual)
      }
      variants={(draft, op) => {
        if (op.kind === "servizio") return [];
        const old = [...draft.serramenti, ...draft.accessori].find(
            (r) => r.id === op.id,
          ),
          field = op.fields.find((f) => f.key === "catalogueId");
        const familyId = field ? field.value : old?.family_id,
          family = families.find((f) => f.id === familyId),
          same = old?.family_id === familyId ? old : null;
        const values = {
          ...(same?.valori_assi ?? {}),
          ...Object.fromEntries(op.axes.map((a) => [a.axis, a.value])),
        };
        return (family?.axes ?? [])
          .filter(
            (a) =>
              !a.visibile_se ||
              a.visibile_se.valori.includes(values[a.visibile_se.asse]),
          )
          .map((a) => {
            const proposed = op.axes.find((v) => v.axis === a.codice);
            return {
              axis: a.codice,
              label: a.nome,
              required: a.obbligatorio,
              value: values[a.codice] ?? null,
              choice: proposed
                ? proposed.choice
                : (same?.scelte_assi?.[a.codice] ?? null),
              values: a.values
                .filter((v) => v.attivo)
                .map((v) => ({
                  id: v.id,
                  label: v.label,
                  choices: v.opzioni ?? [],
                })),
            };
          });
      }}
      preview={(draft) => (
        <section className="flex flex-col rounded-2xl border bg-white p-3 lg:h-full">
          <h2 className="font-semibold">{tr("Anteprima del modello Serramenti")}</h2>
          <p className="my-2 text-xs text-slate-500">
            {tr("Stesso PDF del wizard, incluse foto, disegni e schede del modello scelto.")}
          </p>
          {ready && !failed ? (
            <div className="h-[65dvh] lg:h-auto lg:min-h-0 lg:flex-1">
              <PdfBlobLivePreviewPanel
                depsKey={JSON.stringify([draft, template.data, company.data])}
                debounceMs={1000}
                renderBlobUrl={async () => {
                  const { renderSerramentoBlob } = await import(
                    "@/hooks/useSerramentoPDF"
                  );
                  return URL.createObjectURL(
                    await renderSerramentoBlob({
                      detail: draft,
                      template: template.data,
                      company: company.data,
                      useFreshTemplate: false,
                    }),
                  );
                }}
              />
            </div>
          ) : (
            <p role="status">
              {failed
                ? tr("Modello o listino non disponibili: riprova.")
                : tr("Carico modello e listino…")}
            </p>
          )}
        </section>
      )}
      summary={(draft) => (
        <ul className="space-y-1">
          {[
            ...draft.serramenti.map((r) => ({
              id: r.id,
              title: r.tipologia_label,
              q: r.quantita,
            })),
            ...draft.accessori.map((r) => ({
              id: r.id,
              title: r.descrizione,
              q: r.quantita,
            })),
            ...draft.servizi.map((r) => ({
              id: r.id,
              title: r.descrizione,
              q: r.quantita,
            })),
          ].map((r) => (
            <li key={r.id}>
              {r.q} × {r.title}
            </li>
          ))}
          <li>{tr("{serramenti} serramenti rimossi · {accessori} accessori rimossi · {servizi} servizi rimossi", { serramenti: base.serramenti.filter(
                (r) => !draft.serramenti.some((n) => n.id === r.id),
              ).length, accessori: base.accessori.filter(
                (r) => !draft.accessori.some((n) => n.id === r.id),
              ).length, servizi: base.servizi.filter(
                (r) => !draft.servizi.some((n) => n.id === r.id),
              ).length })}</li>
          <li>{tr("Cliente, IVA, condizioni e foto del progetto invariati.")}</li>
        </ul>
      )}
      onCommit={async (draft) => {
        if (
          qc.isMutating({
            mutationKey: ["sr-progetto-autosave", base.progetto.id],
          }) > 0
        )
          throw new Error(
            tr("Attendi il salvataggio in corso nel wizard prima di applicare la distinta."),
          );
        await saveLocalSrConversation(
          (name, args) => supabase.rpc(name as never, args as never),
          srConversationPayload(base, draft),
          import.meta.env.VITE_SUPABASE_URL,
        );
        await qc.invalidateQueries({
          queryKey: SR_QK.progetto(base.progetto.id),
        });
        const added = draft.serramenti.find(
          (r) => !base.serramenti.some((b) => b.id === r.id),
        );
        if (added) onInserted?.(added.id);
      }}
    />
  );
}
