import type { RstComputoVoce } from "@/types/ristrutturazione";
import type { ChatDocument, ChatLine } from "./quoteChatDocument";
import { chatLineIssue, chatDraftLineSelected, chatLineProgression, chatProgressionAllowsBilling } from "./quoteChatDocument";
import { quoteLineOverlaps } from "./quoteLineDuplicates";
import { wizardAiPriceSource, wizardAiPricingFromSource } from './wizardAiPriceSource';
import { voceProgressivaInclusa } from './progressioneVoce';
import { provenienzaDaChat, riferimentoDaProvenienza, leggiProvenienzaPrezzo, pricingDaProvenienza } from './provenienzaPrezzo';
import { isListinoSourceId } from '../../../supabase/functions/_shared/quoteListinoSource';
import { unitaCompatibili } from '@/lib/prezzario/confronto';

/** These eight native engines share the computo row contract, not their forms or templates. */
export type NativeComputoRow = RstComputoVoce;
export type NativeComputoModule =
  | "bagni"
  | "climatizzazione"
  | "elettrico"
  | "termoidraulico"
  | "pavimenti"
  | "piscine"
  | "ristrutturazione"
  | "tetti";
export type WizardAiAmounts = { quantity: number | null; unit: string; price: number | null };
export type WizardAiChange = {
  id: string;
  title: string;
  kind: "aggiunta" | "modifica" | "esclusione";
  chapter: string;
  nota?: string;
  /** Era un prezzo indicativo e l'utente l'ha accettato: importi e testi restano uguali. */
  prezzoConfermato?: boolean;
  before?: WizardAiAmounts;
  after?: WizardAiAmounts;
};
export const cloneWizardDraft = <T>(value: T): T => structuredClone(value);
export const wizardDraftFingerprint = (value: unknown) => JSON.stringify(value);

const canonicalWizardValue = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalWizardValue);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, entry]) => [key, canonicalWizardValue(entry)]));
  };

/** The memory reader validates and rebuilds each object. Property insertion order
 * and omitted undefined fields are not edits; array order and all values are. */
function sameWizardLine(before: ChatLine, after: ChatLine): boolean {
  const comparable = (line: ChatLine) => {
    const result = { ...line };
    delete result.nativeChapter; // Local overlap metadata, not a commercial edit.
    // These optional contracts explicitly use null for “no provenance/progression”.
    // The memory reader omits them; a populated value remains significant.
    if (result.provenienza_prezzo == null) delete result.provenienza_prezzo;
    if (result.progressione_dati == null) delete result.progressione_dati;
    else {
      // Cost state is private native data, excluded by the public chat reader.
      // It must neither create a sales edit nor be overwritten on an unchanged row.
      const { costo: _privateCost, ...publicProgress } = result.progressione_dati;
      result.progressione_dati = publicProgress;
    }
    return result;
  };
  return JSON.stringify(canonicalWizardValue(comparable(before))) === JSON.stringify(canonicalWizardValue(comparable(after)));
}


const materializedNativeText = (row: Pick<NativeComputoRow, "descrizione" | "descrizione_estesa">) =>
  (row.descrizione_estesa && row.descrizione_estesa.trim() !== row.descrizione.trim()
    ? `${row.descrizione}\n${row.descrizione_estesa}` : row.descrizione).trim();

/** The generic editor stores title + detail in one description field. Compare
 * the persisted projection rather than presentation/evidence regenerated on open. */
function sameMaterializedNativeRow(before: NativeComputoRow, after: NativeComputoRow): boolean {
  const projection = (row: NativeComputoRow) => {
    const { descrizione, descrizione_estesa, importo: _amount, margine_eur: _margin,
      margine_pct: _marginPct, ordine: _order, ...stored } = row;
    return { ...stored, descrizione: materializedNativeText({descrizione, descrizione_estesa}), provenienza_prezzo: row.provenienza_prezzo ?? null };
  };
  return JSON.stringify(canonicalWizardValue(projection(before))) === JSON.stringify(canonicalWizardValue(projection(after)));
}

/** Sales chat state is public. Private cost state comes only from the native row,
 * also after a genuine sales edit; never restore it from an AI/chat payload. */
function nativeSalesProgression(line: ChatLine, forDraft: boolean, native: NativeComputoRow["progressione_dati"]) {
  const progress = chatLineProgression(line, forDraft, native);
  if (!progress) return undefined;
  const { costo: _chatCost, ...sales } = progress;
  return { ...sales, ...(native?.costo ? { costo: cloneWizardDraft(native.costo) } : {}) };
}

/** A proposed edit resets inclusion until re-confirmed. That is not an explicit
 * deletion of the existing wizard row. Replacements must also be ready in full,
 * rather than removing a bundle while its details are still unpriced. */
export function assertConfirmedWizardChanges(seed: ChatDocument, draft: ChatDocument) {
  for (const prior of seed.lines.filter(line => line.included)) {
    const line = draft.lines.find(row => row.id === prior.id);
    if (!line) continue; // Missing native identities are checked by each adapter.
    if (line.supersededBy?.length) {
      const ready = line.supersededBy.every(id => {
        const child = draft.lines.find(row => row.id === id);
        return child && child.included && !chatLineIssue(child) &&
          Number.isFinite(child.quantity) && Number.isFinite(child.price) && child.quantity! > 0 && child.price! > 0;
      });
      if (!ready) throw new Error(`Completa e conferma tutte le voci sostitutive di «${prior.title}» prima di rimuoverla dal computo.`);
    } else if (!line.included && !chatLineIssue(line) &&
      (['title', 'description', 'quantity', 'unit', 'price'] as const).some(field => line[field] !== prior[field])) {
      throw new Error(`La voce esistente «${prior.title}» è stata modificata ma non inclusa. Conferma la voce modificata oppure ripristinala prima di escluderla: non verrà eliminata dal computo per errore.`);
    }
  }
}

export function assertNoNewWizardOverlaps(
  seed: ChatDocument,
  draft: ChatDocument,
) {
  const signature = (parentId: string, childIds: string[]) =>
    [parentId, ...childIds].sort().join("|");
  const baseline = new Set(
    quoteLineOverlaps(seed).map((group) =>
      signature(group.parentId, group.childIds),
    ),
  );
  for (const group of quoteLineOverlaps(draft)) {
    const ids = [group.parentId, ...group.childIds];
    const active = draft.lines.filter(
      (line) =>
        ids.includes(line.id) && line.included && !line.supersededBy?.length,
    );
    const conflicting = group.reason.startsWith("Stesso titolo")
      ? active.length > 1
      : active.some((line) => line.id === group.parentId) && active.length > 1;
    if (!conflicting) continue;
    // Repeated native rows may represent different rooms/products. Do not
    // reinterpret or delete a pre-existing, unchanged native arrangement.
    const unchangedScope =
      baseline.has(signature(group.parentId, group.childIds)) &&
      ids.every((id) => {
        const before = seed.lines.find((line) => line.id === id),
          after = draft.lines.find((line) => line.id === id);
        return (
          before &&
          after &&
          before.title === after.title &&
          before.description === after.description &&
          before.unit === after.unit
        );
      });
    if (!unchangedScope)
      throw new Error("Risolvi i possibili doppioni prima di applicare.");
  }
}

export function computoChatDocument(
  rows: NativeComputoRow[],
  title: string,
): ChatDocument {
  if (
    rows.length > 100 ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw new Error(
      "Computo troppo grande o con identità duplicate: nessuna conversione eseguita.",
    );
  return {
    revision: 0,
    title,
    lines: rows.map((row): ChatLine => {
      const snapshot = leggiProvenienzaPrezzo(row.provenienza_prezzo);
      const reference = riferimentoDaProvenienza(snapshot);
      const pricing = pricingDaProvenienza(snapshot) ?? wizardAiPricingFromSource(row.fonte);
      const proposal: ChatLine["original"] = {
        id: row.id,
        title: row.descrizione.slice(0, 200),
        description: (row.descrizione_estesa || row.descrizione).slice(0, 6000),
        unit: row.unita_misura,
        quantity: Number.isFinite(row.quantita) && (row.quantita > 0 || row.quantita === 0 && row.progressione_dati?.quantita.stato === "confermato") ? row.quantita : null,
        quantityBasis: "Quantità già presente nel computo del wizard.",
        referenceId: reference?.id ?? null,
      };
      return {
        ...proposal,
        nativeChapter: row.capitolo_nome,
        original: cloneWizardDraft(proposal),
        price: Number.isFinite(row.prezzo_unitario) && (row.prezzo_unitario > 0 || row.prezzo_unitario === 0 && (row.progressione_dati?.vendita.stato === "confermato" || ["omaggio","compreso"].includes(row.progressione_dati?.trattamento ?? ""))) ? row.prezzo_unitario : null,
        included: chatProgressionAllowsBilling(row) && (row.quantita > 0 || row.quantita === 0 && row.progressione_dati?.quantita.stato === "confermato") && (row.prezzo_unitario > 0 || row.prezzo_unitario === 0 && (row.progressione_dati?.vendita.stato === "confermato" || ["omaggio","compreso"].includes(row.progressione_dati?.trattamento ?? ""))),
        ...(row.progressione_dati ? {draftIncluded:voceProgressivaInclusa(row.progressione_dati)} : {}),
        manual: true,
        reference,
        provenienza_prezzo: snapshot, progressione_dati: row.progressione_dati,
        ...(pricing ? { pricing } : {}),
      };
    }),
  };
}

const units: Record<string, NativeComputoRow["unita_misura"]> = {
  mq: "mq",
  mc: "mc",
  "m³": "mc",
  m3: "mc",
  "m²": "mq",
  m2: "mq",
  ml: "ml",
  m: "ml",
  cad: "cad",
  pz: "cad",
  corpo: "corpo",
  "a corpo": "a corpo",
  kg: "kg",
  h: "h",
  ore: "h",
};
export function nativeComputoUnit(unit: string, existing?: string) {
  // An imported native unit may be compound (ml/cm, %, …). Preserve that
  // exact unit; never invent a conversion or accept a new arbitrary unit.
  return units[unit.trim().toLocaleLowerCase("it")] ?? (existing?.trim() && unit.trim() === existing.trim() ? existing as NativeComputoRow['unita_misura'] : null);
}

/** Suggested chapter only: deterministic, visible and editable before import. */
/** La quantità di una voce nuova della chat nel computo: quella proposta, oppure 1 per una voce a corpo che non ne ha. Null = da inserire. */
export function quantitaProposta(l: { quantity?: number | null; unit: string; proposedCalculation?: unknown }): number | null {
  if (l.proposedCalculation) return null;
  if (l.quantity != null) return l.quantity;
  return /^(?:a\s*)?corpo$/i.test(l.unit.trim()) ? 1 : null;
}

export function suggestedComputoChapter(title: string) {
  const rules: Array<[RegExp, string]> = [
    [/allestiment|protezi|sicurezza|ponteggi/i, "Allestimento e protezioni"],
    [/demolizi|rimozion|smaltiment|discarica/i, "Demolizioni e smaltimenti"],
    [/elettric|quadro|punt[oi] luce|illuminaz/i, "Impianto elettrico"],
    // Prima dell'impianto idraulico: «Drenaggio a spina di pesce con collettori» è un drenaggio del terreno (campo da calcio, 30/10/2026).
    [/drenagg|drenant|spina di pesce/i, "Scavi, drenaggi e fondazioni"],
    [/idric|idraulic|scarich|collettor|tubazion/i, "Impianto idraulico"],
    [/masset|impermeabil|sottofond/i, "Sottofondi e impermeabilizzazioni"],
    [
      /paviment|rivestiment|piastrell|gres|parquet/i,
      "Pavimenti e rivestimenti",
    ],
    [/sanitar|rubinett|doccia|vasca|lavabo|bidet/i, "Sanitari e rubinetterie"],
    [/tintegg|pittur|rasatur|intonac/i, "Finiture"],
    [/collaud|certificaz|pulizia finale|consegna/i, "Collaudo e consegna"],
    // Dopo le regole di sempre, così un titolo che trovava già il suo capitolo lo trova ancora
    // («Rimozione infissi» resta nelle demolizioni). Prima di queste, cappotti, serramenti,
    // scavi e campi sportivi finivano tutti in «Altre lavorazioni» (29/10/2026).
    [/cappotto|isolament|\beps\b|\bxps\b|termoisol/i, "Isolamento e cappotto"],
    [/infiss|serrament|finestr|portefinestr|persian|tapparell|scuri\b/i, "Serramenti"],
    [/scav|sbancament|scotico|reinterr|movimento terra|misto stabilizzat|drenagg|drenant|pozzett|livellament|regolarizzazion|spianament|compattazion/i, "Scavi, drenaggi e fondazioni"],
    [/pietrisc|ghiaia|stabilizzato granulare/i, "Sottofondi e impermeabilizzazioni"],
    [/recinzion|cancell|\brete\b.*\bh\b|staccionat/i, "Recinzioni e cancelli"],
    [/campo da (?:tennis|padel|calcio|basket|volley)|resina acrilica|erba sintetica|manto sportiv|tracciatur|binder|tappetino|conglomerato bituminoso|da gioco|attrezzatur[ae] sportiv/i, "Pavimentazioni e attrezzature sportive"],
    // Prove con la chat vera del 30/10/2026: «Pali rete e rete da tennis», la gabbia del padel
    // (struttura con vetri e rete) e le porte da calcio finivano in «Altre lavorazioni».
    [/\bpadel\b|rete da (?:tennis|pallavolo|volley)|pali (?:della |per la )?rete|port[ae] da calcio|canestr|\bintas[oi]\b|bandierin|parapallon|(?:struttura|gabbia)\b.*\b(?:vetri|rete)|panchin[ae] (?:per )?(?:atleti|giocatori)|tribun/i, "Pavimentazioni e attrezzature sportive"],
    // La platea del padel o del campo finiva in «Altre lavorazioni»: le opere in calcestruzzo hanno il loro capitolo.
    [/calcestruzz|cemento armato|\bplatea|\bplint|\bcordol/i, "Opere in calcestruzzo"],
    // Spogliatoi di un centro sportivo (30/10/2026): controsoffitti e arredi finivano in «Altre lavorazioni».
    [/cartongess|controsoffitt|contropare/i, "Cartongesso e controsoffitti"],
    // Un tramezzo può essere in muratura, cartongesso o altro: il nome da solo non specifica il materiale.
    [/tramezz/i, "Tramezzi e divisori"],
    [/\bpanch|appendiabit|armadiett|arred/i, "Arredi e accessori"],
  ];
  return (
    rules.find(([pattern]) => pattern.test(title))?.[1] ?? "Altre lavorazioni"
  );
}

/** Pure, atomic reconciliation. No persistence, no regenerated IDs for existing rows,
 * no missing→zero coercion, and no overwrite of catalogue, costs, photos or room. */
export function reconcileComputoDraft(
  base: NativeComputoRow[],
  seed: ChatDocument,
  draft: ChatDocument,
  identity: { companyId: string; projectId: string; chapterMaxLength?: number },
  chapters: Record<string, string> = {},
  options: { allowIncomplete?: boolean; protectedUnitIds?: readonly string[] } = {},
) {
  const original = new Map(base.map((row) => [row.id, row]));
  const seedLines = new Map(seed.lines.map((row) => [row.id, row]));
  const ids = new Set<string>();
  if (
    base.some(
      (row) =>
        row.company_id !== identity.companyId ||
        row.progetto_id !== identity.projectId,
    )
  )
    throw new Error("Il computo non appartiene a questo preventivo e azienda.");
  if (
    draft.lines.length > 100 ||
    draft.lines.some((row) => !row.id || ids.has(row.id) || !ids.add(row.id))
  )
    throw new Error(
      "Identità duplicate o troppe voci. Nessuna modifica applicata.",
    );
  if (base.some((row) => !draft.lines.some((line) => line.id === row.id)))
    throw new Error(
      "Una voce originale manca dalla bozza: riapri la finestra prima di applicare.",
    );
  const selectedDraft = options.allowIncomplete
    ? { ...draft, lines: draft.lines.map(line => ({ ...line, included: chatDraftLineSelected(line) })) }
    : draft;
  assertNoNewWizardOverlaps(seed, selectedDraft);
  assertConfirmedWizardChanges(seed, selectedDraft);
  const changes: WizardAiChange[] = [];
  const rows: NativeComputoRow[] = [];
  for (const line of draft.lines) {
    const old = original.get(line.id);
    const prior = seedLines.get(line.id);
    // An unchanged native row is never reinterpreted, including a zero/unfinished row.
    if (
      old &&
      prior &&
      sameWizardLine(prior, line) &&
      (chapters[line.id] ?? old.capitolo_nome).trim() === old.capitolo_nome
    ) {
      rows.push(cloneWizardDraft(old));
      continue;
    }
    if (!(options.allowIncomplete ? chatDraftLineSelected(line) : line.included) || line.supersededBy?.length) {
      if (old && !line.supersededBy?.length && chatLineIssue(line))
        throw new Error(
          `La voce esistente «${line.title}» è incompleta. Completala o ripristinala: un dato cancellato non deve eliminare la riga dal computo.`,
        );
      if (old)
        changes.push({
          id: line.id,
          title: old.descrizione,
          chapter: old.capitolo_nome,
          kind: "esclusione",
          before: {
            quantity: old.quantita,
            unit: old.unita_misura,
            price: old.prezzo_unitario,
          },
        });
      continue;
    }
    if (
      (!options.allowIncomplete && chatLineIssue(line)) ||
      (line.quantity !== null && (!Number.isFinite(line.quantity) || line.quantity < 0 || line.quantity > 1e6)) ||
      (line.price !== null && (!Number.isFinite(line.price) || line.price < 0 || line.price > 1e6)) ||
      (!options.allowIncomplete && (!Number.isFinite(line.quantity) ||
      !Number.isFinite(line.price) ||
      line.quantity! <= 0 ||
      line.price! <= 0 ||
      line.quantity! > 1e6 ||
      line.price! > 1e6))
    )
      throw new Error(`Completa quantità e prezzo di «${line.title}».`);
    if (!line.title.trim() || !line.unit.trim()) throw new Error('Indica titolo e unità della lavorazione prima di trasferirla.');
    const unit = nativeComputoUnit(line.unit, old?.unita_misura);
    if (!unit)
      throw new Error(
        `Unità «${line.unit}» non supportata dal computo: scegli un’unità valida, senza conversioni automatiche.`,
      );
    if (
      old &&
      !unitaCompatibili(unit, old.unita_misura) &&
      (old.costo_materiali || old.costo_manodopera || old.listino_voce_id || options.protectedUnitIds?.includes(old.id))
    )
      throw new Error(
        `«${line.title}»: cambia l’unità nell’editor nativo e verifica prima costi e listino collegato.`,
      );
    const chapter = (
      chapters[line.id] ??
      old?.capitolo_nome ??
      suggestedComputoChapter(line.title)
    ).trim();
    if (!chapter || chapter.length > (identity.chapterMaxLength ?? 200))
      throw new Error("Indica un capitolo valido per ogni voce.");
    // Titles and descriptions have separate excerpt limits in the AI protocol.
    // Renaming a row must not replace its complete native description with the excerpt.
    const changedDescription = !prior || prior.description !== line.description;
    // Un prezzo indicativo che l'utente ha confermato o riscritto è dell'impresa: niente fonte, che il PDF del
    // cliente stamperebbe. Vuota e non nulla, perché chi riceve la riga con nullo tiene quella vecchia.
    const stimaSuperata = !!old && line.pricing?.origin === 'manual' && !line.reference && !!wizardAiPricingFromSource(old.fonte);
    const sameStoredText = old && materializedNativeText(old) === materializedNativeText({descrizione:line.title,descrizione_estesa:line.description});
    const row: NativeComputoRow = {
      ...(old ?? {
        id: line.id,
        progetto_id: identity.projectId,
        company_id: identity.companyId,
        costo_materiali: 0,
        costo_manodopera: 0,
        sconto_pct: 0,
        listino_voce_id: null,
        fonte: wizardAiPriceSource(line),
      }),
      capitolo_nome: chapter,
      descrizione:
        old && (sameStoredText || prior?.title === line.title) ? old.descrizione : line.title,
      descrizione_estesa:
        old && (sameStoredText || !changedDescription) ? old.descrizione_estesa : line.description,
      unita_misura: unit,
      quantita: line.quantity,
      prezzo_unitario: line.price,
      ordine: rows.length,
      provenienza_prezzo: provenienzaDaChat(line, old?.provenienza_prezzo),
      ...(line.reference || line.estimate || line.pricing && line.pricing.origin !== 'manual' ? {fonte:wizardAiPriceSource(line)} : stimaSuperata ? {fonte:''} : {}),
      progressione_dati: nativeSalesProgression(line,options.allowIncomplete === true,old?.progressione_dati),
      // Una riga presa dal listino aziendale porta il collegamento alla voce e la fonte del prezzo.
      ...(line.reference && isListinoSourceId(line.reference.sourceId)
        ? { listino_voce_id: line.reference.id, fonte: wizardAiPriceSource(line) }
        : {}),
      // Derived values must be recalculated by the native editor/save, not trusted from AI.
      importo: options.allowIncomplete && (line.price === null || line.quantity === null) ? null : 0,
      margine_eur: options.allowIncomplete ? null : 0,
      margine_pct: options.allowIncomplete ? null : 0,
    };
    if (old && options.allowIncomplete && sameMaterializedNativeRow(old, row)) {
      rows.push(cloneWizardDraft(old));
      continue;
    }
    rows.push(row);
    changes.push({
      id: line.id,
      title: line.title,
      chapter,
      kind: old ? "modifica" : "aggiunta",
      ...(old
        ? {
            before: {
              quantity: old.quantita,
              unit: old.unita_misura,
              price: old.prezzo_unitario,
            },
          }
        : {}),
      after: {
        quantity: row.quantita,
        unit: row.unita_misura,
        price: row.prezzo_unitario,
      },
      ...(old && prior && (prior.pricing?.origin === 'ai-estimate' || prior.pricing?.origin === 'demo') && line.pricing?.origin === 'manual'
        && old.prezzo_unitario === row.prezzo_unitario && old.quantita === row.quantita && old.unita_misura === row.unita_misura
        && prior.title === line.title && prior.description === line.description ? { prezzoConfermato: true } : {}),
    });
  }
  return {
    rows: changes.length
      ? rows.map((row, index) => ({ ...row, ordine: index }))
      : rows,
    changes,
    pending: draft.lines.filter(
      (line) =>
        !original.has(line.id) && !(options.allowIncomplete ? chatDraftLineSelected(line) : line.included && !chatLineIssue(line)),
    ).length,
  };
}
