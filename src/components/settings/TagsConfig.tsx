import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { usePersonalizzazioneAuthorization } from "@/hooks/usePersonalizzazioneAuthorization";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { queryKeys } from "@/lib/queryKeys";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Trash2, Plus, Pencil, Search } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DEFAULT_TAG_COLOR,
  normalizeTagList,
  normalizeTagName,
  TAG_COLORS,
} from "@/lib/marketingTags";
import { leggiUsoTag, tagFuoriElenco, type UsoTag } from "@/lib/impostazioni/usoTag";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type MarketingTag = {
  id: string;
  company_id: string;
  name: string;
  color: string | null;
  created_at: string;
};

type TagUsageCounts = UsoTag;

/** Quanti tag fuori elenco si mostrano prima di «Mostra tutti»: la piattaforma ne ha oltre 200. */
const FUORI_ELENCO_VISIBILI = 20;

/** Come si chiamano i colori dei tag, per chi non li vede (lettore di schermo). */
const NOMI_COLORI: Record<string, string> = {
  "#2563eb": "Blu",
  "#16a34a": "Verde",
  "#f97316": "Arancione",
  "#dc2626": "Rosso",
  "#0f766e": "Verde acqua",
  "#0891b2": "Azzurro",
  "#ca8a04": "Giallo",
  "#475569": "Grigio",
};
const nomeColore = (colore: string) => NOMI_COLORI[colore.toLowerCase()] ?? colore;
/** Le regole del database lasciano toccare zero righe senza dare errore: `userErrorMessage` lo dice come permesso. */
const NESSUNA_RIGA = "row-level security: nessuna riga toccata";
/** 21880 → «21.880». */
const num = (n: number) => n.toLocaleString(intlCampo());

class TagInUseError extends Error {
  usage: TagUsageCounts;

  constructor(usage: TagUsageCounts) {
    super("TAG_IN_USE");
    this.name = "TagInUseError";
    this.usage = usage;
  }
}

/** Non si riesce a sapere se il tag è usato (l'elenco dei tag dei contatti è incompleto): meglio non toccarlo. */
class UsoNonVerificabileError extends Error {
  constructor() {
    super("USO_NON_VERIFICABILE");
    this.name = "UsoNonVerificabileError";
  }
}

function getTagErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String(error.message);
  }
  return "";
}

function getUsageTotal(usage?: TagUsageCounts) {
  return (usage?.contatti ?? 0) + (usage?.opportunita ?? 0);
}

/**
 * Quanti contatti e opportunità hanno QUESTO tag, letti adesso (la guardia di eliminazione e di rinomina non si
 * fida di quello che la pagina mostrava qualche minuto fa).
 */
async function getTagUsageCounts(companyId: string, tagName: string): Promise<TagUsageCounts> {
  const normalizedName = normalizeTagName(tagName);
  const { uso, elencoContattiIncompleto } = await leggiUsoTag(companyId);
  const trovato = uso[normalizedName];
  if (!trovato && elencoContattiIncompleto) throw new UsoNonVerificabileError();
  return trovato ?? { contatti: 0, opportunita: 0 };
}

function SceltaColore({ etichetta, valore, onScegli, disabled }: { etichetta: string; valore: string; onScegli: (colore: string) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-1 max-md:gap-0" role="group" aria-label={etichetta}>
      {TAG_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          disabled={disabled}
          aria-label={t("Colore {color}", { color: t(nomeColore(color)) })}
          aria-pressed={valore === color}
          onClick={() => onScegli(color)}
          // Il pallino è piccolo, ma sul telefono si tocca un'area da 44 px.
          className="flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-50 max-md:h-11 max-md:w-11"
        >
          <span
            aria-hidden="true"
            className={cn("h-5 w-5 rounded-full", valore === color && "ring-2 ring-foreground ring-offset-2 ring-offset-background")}
            style={{ backgroundColor: color }}
          />
        </button>
      ))}
    </div>
  );
}

export function TagsConfig() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const personalizzazione = usePersonalizzazioneAuthorization();
  const canEdit = !permissions.isLoading && (permissions.isAdmin || permissions.canEditSettingsCustomization) && personalizzazione.tag;
  // I conteggi passano dalle regole di chi guarda: chi non vede tutto leggerebbe «Non usato» su tag dei colleghi.
  const vedeTutto = !!permissions.isAdmin || (!!permissions.canViewMarketingContacts && !!permissions.canViewMarketingOpportunities && !permissions.onlyAssigned);
  const queryClient = useQueryClient();
  const [newTag, setNewTag] = useState("");
  const [newColor, setNewColor] = useState<string>(DEFAULT_TAG_COLOR);
  const [search, setSearch] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editTag, setEditTag] = useState<MarketingTag | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<string>(DEFAULT_TAG_COLOR);
  const [addMissingOpen, setAddMissingOpen] = useState(false);
  const [mostraTuttiFuori, setMostraTuttiFuori] = useState(false);
  const confermaUscita = useSettingsDraftGuard(canEdit && (!!newTag.trim() || (!!editTag && (editName !== editTag.name || editColor !== (editTag.color || DEFAULT_TAG_COLOR)))));

  const { data: tags = [], isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.marketingTags.list(companyId),
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_tags")
        .select("*")
        .eq("company_id", companyId)
        .order("name");
      if (error) throw error;
      return data as MarketingTag[];
    },
    enabled: !!companyId,
  });

  // Quanti contatti e opportunità usano ogni tag, anche quelli che non sono nell'elenco. Non dipende dall'elenco:
  // una azienda con l'elenco vuoto ma i contatti già taggati (importazioni, automazioni) vede comunque cosa c'è.
  const {
    data: lettura,
    isLoading: isUsageLoading,
    isError: isUsageError,
    refetch: refetchUsage,
  } = useQuery({
    queryKey: [...queryKeys.marketingTags.list(companyId), "uso"],
    queryFn: () => leggiUsoTag(companyId!),
    enabled: !!companyId,
    staleTime: 60 * 1000,
  });
  const usageByName = useMemo(() => lettura?.uso ?? {}, [lettura]);

  const normalizedNewTag = normalizeTagName(newTag);
  const usageKnown = !!companyId && !isLoading && !isError && !isUsageLoading && !isUsageError;
  const filteredTags = useMemo(() => {
    const term = normalizeTagName(search);
    if (!term) return tags;
    return tags.filter((tag) => normalizeTagName(tag.name).includes(term));
  }, [search, tags]);
  const deleteTag = tags.find((item) => item.id === deleteId) ?? null;
  const deleteUsage = deleteTag ? usageByName[normalizeTagName(deleteTag.name)] : undefined;

  // Tag che i contatti e le opportunità hanno già ma che non sono nell'elenco (importazioni, automazioni, moduli).
  const fuoriElenco = useMemo(() => (usageKnown ? tagFuoriElenco(usageByName, tags) : []), [usageKnown, usageByName, tags]);
  const fuoriElencoFiltrati = useMemo(() => {
    const term = normalizeTagName(search);
    return term ? fuoriElenco.filter((tag) => tag.nome.includes(term)) : fuoriElenco;
  }, [search, fuoriElenco]);
  const fuoriElencoMostrati = mostraTuttiFuori ? fuoriElencoFiltrati : fuoriElencoFiltrati.slice(0, FUORI_ELENCO_VISIBILI);
  const nonUsati = useMemo(
    () => tags.filter((tag) => getUsageTotal(usageByName[normalizeTagName(tag.name)]) === 0).length,
    [tags, usageByName],
  );

  const invalidateTagQueries = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.marketingTags.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.tags.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
    queryClient.invalidateQueries({ queryKey: ["marketing-filter-data"] });
  };

  const addMutation = useMutation({
    mutationFn: async ({ name, color }: { name: string; color: string }) => {
      if (!canEdit || isLoading || isError) throw new Error(t("Modifica dei tag non disponibile"));
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      const normalizedName = normalizeTagName(name);
      if (!normalizedName) throw new Error(t("Inserisci un nome tag valido"));
      if (tags.some((tag) => normalizeTagName(tag.name) === normalizedName)) {
        throw new Error("DUPLICATE_TAG");
      }
      const { error } = await supabase.from("marketing_tags").insert({
        company_id: companyId,
        name: normalizedName,
        color,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateTagQueries();
      setNewTag("");
      setNewColor(DEFAULT_TAG_COLOR);
      toast.success(t("Tag aggiunto"));
    },
    onError: (e: unknown) => {
      const message = getTagErrorMessage(e);
      const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
      if (message.includes("DUPLICATE_TAG") || message.includes("duplicate") || code === "23505") {
        toast.error(t("Tag già esistente"));
      } else {
        toast.error(t("Non sono riuscito ad aggiungere il tag"), { description: userErrorMessage(e, t("Riprova tra poco.")) });
      }
    },
  });

  // Mette nell'elenco i tag che i contatti e le opportunità hanno già. Scrive SOLO nell'elenco dei tag: non cambia
  // nessun contatto né nessuna opportunità (prima «Ripara collegamenti» riscriveva anche quelli, fino a mille alla volta).
  const addMissingMutation = useMutation({
    mutationFn: async (names: string[]) => {
      if (!canEdit || isLoading || isError) throw new Error(t("Modifica dei tag non disponibile"));
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      const known = new Set(tags.map((tag) => normalizeTagName(tag.name)));
      const toAdd = normalizeTagList(names).filter((name) => !known.has(name));
      if (toAdd.length === 0) return 0;
      const { error, count } = await supabase
        .from("marketing_tags")
        .upsert(
          toAdd.map((name) => ({ company_id: companyId, name, color: DEFAULT_TAG_COLOR })),
          { onConflict: "company_id,name", ignoreDuplicates: true, count: "exact" },
        );
      if (error) throw error;
      return count;
    },
    onSuccess: (added) => {
      invalidateTagQueries();
      setAddMissingOpen(false);
      if (added === null) return;
      toast.success(added === 1 ? t("Tag aggiunto all'elenco") : t("{added} tag aggiunti all'elenco", { added: String(added ?? "") }));
    },
    onError: (e: unknown) => {
      toast.error(t("Non sono riuscito ad aggiungere i tag"), {
        description: userErrorMessage(e, t("Controlla i permessi e riprova.")),
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, currentName, nextName, color }: { id: string; currentName: string; nextName: string; color: string }) => {
      if (!canEdit || isLoading || isError) throw new Error(t("Modifica dei tag non disponibile"));
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      const normalizedName = normalizeTagName(nextName);
      if (!normalizedName) throw new Error(t("Inserisci un nome tag valido"));
      if (tags.some((tag) => tag.id !== id && normalizeTagName(tag.name) === normalizedName)) {
        throw new Error("DUPLICATE_TAG");
      }

      const currentNormalizedName = normalizeTagName(currentName);
      // Solo se il nome cambia serve sapere se il tag è usato; per il solo colore non si legge niente.
      if (normalizedName !== currentNormalizedName) {
        if (!vedeTutto) throw new UsoNonVerificabileError();
        const usage = await getTagUsageCounts(companyId, currentNormalizedName);
        if (getUsageTotal(usage) > 0) throw new TagInUseError(usage);
      }

      const { data, error } = await supabase
        .from("marketing_tags")
        .update({ name: normalizedName, color })
        .eq("id", id)
        .eq("company_id", companyId)
        .select("id");
      if (error) throw error;
      if (righeToccate(data) === 0) throw new Error(NESSUNA_RIGA);
    },
    onSuccess: () => {
      invalidateTagQueries();
      setEditTag(null);
      setEditName("");
      toast.success(t("Tag aggiornato"));
    },
    onError: (e: unknown) => {
      if (e instanceof TagInUseError) {
        toast.error(t("Il nome di un tag già usato non si può cambiare. Puoi cambiare solo il colore."));
        return;
      }
      if (e instanceof UsoNonVerificabileError) {
        toast.error(t("Non riesco a controllare se il tag è usato, quindi non cambio il nome. Cambia solo il colore."));
        return;
      }
      const message = getTagErrorMessage(e);
      const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
      if (message.includes("DUPLICATE_TAG") || message.includes("duplicate") || code === "23505") {
        toast.error(t("Tag già esistente"));
      } else {
        toast.error(t("Non sono riuscito ad aggiornare il tag"), { description: userErrorMessage(e, t("Riprova tra poco.")) });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      if (!canEdit || isLoading || isError) throw new Error(t("Modifica dei tag non disponibile"));
      if (!companyId) throw new Error(t("Azienda non disponibile"));

      // Letto adesso e per tutta l'azienda (oltre le mille righe di una risposta): è la guardia che impedisce di
      // eliminare un tag che contatti o opportunità hanno ancora.
      if (!vedeTutto) throw new UsoNonVerificabileError();
      const usage = await getTagUsageCounts(companyId, name);
      if (usage.contatti > 0 || usage.opportunita > 0) {
        throw new TagInUseError(usage);
      }

      const { data, error } = await supabase.from("marketing_tags").delete().eq("id", id).eq("company_id", companyId).select("id");
      if (error) throw error;
      if (righeToccate(data) === 0) throw new Error(NESSUNA_RIGA);
    },
    onSuccess: () => {
      invalidateTagQueries();
      setDeleteId(null);
      toast.success(t("Tag eliminato"));
    },
    onError: (e: unknown) => {
      if (e instanceof TagInUseError) {
        const total = e.usage.contatti + e.usage.opportunita;
        toast.error(t(total === 1 ? "Questo tag è ancora su {n} contatto o opportunità: toglilo da lì e riprova." : "Questo tag è ancora su {n} tra contatti e opportunità: toglilo da lì e riprova.", { n: num(total) }));
        return;
      }
      if (e instanceof UsoNonVerificabileError) {
        toast.error(t("Non riesco a controllare se il tag è usato, quindi non lo elimino."));
        return;
      }

      toast.error(t("Non sono riuscito a eliminare il tag"), { description: userErrorMessage(e, t("Riprova tra poco.")) });
    },
  });

  const handleAdd = () => {
    if (!canEdit || isLoading || isError || !companyId || !normalizedNewTag || addMutation.isPending) return;
    addMutation.mutate({ name: normalizedNewTag, color: newColor });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAdd();
    }
  };

  const openEdit = (tag: MarketingTag) => {
    setEditTag(tag);
    setEditName(tag.name);
    setEditColor(tag.color || DEFAULT_TAG_COLOR);
  };

  const editUsage = editTag ? getUsageTotal(usageByName[normalizeTagName(editTag.name)]) : 0;

  /** Solo se si è letto tutto un tag senza conteggio è davvero «non usato». */
  const usoCompleto = vedeTutto && !lettura?.elencoContattiIncompleto;
  /** «58 contatti · 4 opportunità»: a parole, gli zeri non si dicono. */
  const suQuanti = (uso?: TagUsageCounts) => {
    const { contatti = 0, opportunita = 0 } = uso ?? {};
    const parti = [
      contatti > 0 && t(contatti === 1 ? "{n} contatto" : "{n} contatti", { n: num(contatti) }),
      opportunita > 0 && t("{n} opportunità", { n: num(opportunita) }),
    ].filter(Boolean);
    return parti.length ? parti.join(" · ") : usoCompleto ? t("Non usato") : null;
  };
  const campi = !companyId || isLoading || isError || addMutation.isPending;

  return (
    <div className="space-y-4">
      {!canEdit && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("Stai solo consultando: per cambiare i tag serve il permesso «Personalizzazione» in modifica (o essere amministratore).")}
        </p>
      )}

      <SezioneImpostazione
        id="tag"
        titolo={t("I tuoi tag")}
        descrizione={usageKnown && usoCompleto && tags.length > 0 ? t("{n} in elenco · non usati: {m}", { n: tags.length, m: nonUsati }) : undefined}
        azione={tags.length + fuoriElenco.length > 8 && (
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cerca tag…")} aria-label={t("Cerca tag")} className="h-9 pl-8 max-md:h-11" />
          </div>
        )}
      >
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <Input
              aria-label={t("Nuovo tag")}
              placeholder={t("Nuovo tag, es. cliente caldo")}
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={50}
              disabled={campi}
              className="h-9 min-w-0 flex-1 basis-56 max-md:h-11"
            />
            <SceltaColore etichetta={t("Colore del nuovo tag")} valore={newColor} onScegli={setNewColor} disabled={campi} />
            <Button size="sm" className="max-md:h-11 max-sm:w-full" onClick={handleAdd} disabled={campi || !normalizedNewTag}>
              <Plus className="mr-1 h-4 w-4" />
              {addMutation.isPending ? t("Aggiungo…") : t("Aggiungi")}
            </Button>
          </div>
        )}
        {canEdit && !vedeTutto && tags.length > 0 && (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t("Non vedi tutti i contatti e le opportunità: per rinominare o eliminare un tag chiedi a un amministratore.")}</p>
        )}
        {isUsageError && !isError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
            {t("Non riesco a contare dove sono usati i tag: per ora non si possono eliminare.")}
            <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => refetchUsage()}>{t("Riprova")}</Button>
          </div>
        )}
        {isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            {t("Non riesco a leggere i tag. Non è cambiato niente.")}
            <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => refetch()}>{t("Riprova")}</Button>
          </div>
        ) : isLoading ? (
          <div className="space-y-2 px-4 py-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : tags.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {fuoriElenco.length > 0
              ? t("L'elenco è vuoto, ma i tuoi contatti hanno già dei tag (sotto).")
              : t("Nessun tag creato.")}
          </p>
        ) : filteredTags.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("Nessun tag corrisponde alla ricerca.")}</p>
        ) : filteredTags.map((tag) => (
          <div key={tag.id} data-tag={tag.id} className="flex items-center gap-3 px-4 py-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color || DEFAULT_TAG_COLOR }} />
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
              <span className="min-w-0 break-words text-sm font-medium">{tag.name}</span>
              <span className="text-xs text-muted-foreground">
                {isUsageError ? null : isUsageLoading ? t("Calcolo…") : suQuanti(usageByName[normalizeTagName(tag.name)])}
              </span>
            </div>
            {canEdit && (
              <div className="flex shrink-0 items-center">
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 max-md:h-11 max-md:w-11" onClick={() => openEdit(tag)} aria-label={t("Modifica tag {name}", { name: tag.name })}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive max-md:h-11 max-md:w-11" disabled={!usageKnown || !vedeTutto} onClick={() => setDeleteId(tag.id)} aria-label={t("Elimina tag {name}", { name: tag.name })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        ))}
      </SezioneImpostazione>

      {/* I tag che i contatti e le opportunità hanno già ma che non sono nell'elenco. */}
      {usageKnown && fuoriElencoFiltrati.length > 0 && (
        <SezioneImpostazione
          id="tag-fuori-elenco"
          titolo={t("Tag usati ma non in elenco")}
          descrizione={t("Arrivano da importazioni, automazioni e moduli. In elenco si possono scegliere e colorare.")}
          azione={canEdit && fuoriElenco.length > 1 && (
            <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => setAddMissingOpen(true)} disabled={addMissingMutation.isPending}>
              {addMissingMutation.isPending ? t("Aggiungo…") : t(lettura?.elencoContattiIncompleto ? "Aggiungi tutti ({n} o più)" : "Aggiungi tutti ({n})", { n: fuoriElenco.length })}
            </Button>
          )}
        >
          {fuoriElencoMostrati.map((tag) => (
            <div key={tag.nome} className="flex items-center gap-3 px-4 py-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                <span className="min-w-0 break-words text-sm">{tag.nome}</span>
                <span className="text-xs text-muted-foreground">{suQuanti(tag)}</span>
              </div>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="shrink-0 max-md:h-11"
                  disabled={addMissingMutation.isPending}
                  onClick={() => addMissingMutation.mutate([tag.nome])}
                  aria-label={t("Aggiungi all'elenco il tag {nome}", { nome: tag.nome })}
                >
                  <Plus className="mr-1 h-4 w-4" />{t("Aggiungi")}
                </Button>
              )}
            </div>
          ))}
          {!mostraTuttiFuori && fuoriElencoFiltrati.length > FUORI_ELENCO_VISIBILI && (
            <Button type="button" variant="ghost" size="sm" className="w-full max-md:h-11" onClick={() => setMostraTuttiFuori(true)}>{t("Mostra tutti ({n})", { n: fuoriElencoFiltrati.length })}</Button>
          )}
        </SezioneImpostazione>
      )}

      <Dialog open={!!editTag} onOpenChange={(open) => { if (!open && !updateMutation.isPending && confermaUscita()) setEditTag(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Modifica tag")}</DialogTitle>
            <DialogDescription>
              {t("Il colore lo puoi cambiare quando vuoi. Il nome solo se il tag non è su nessun contatto o opportunità.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-tag-name">{t("Nome tag")}</Label>
              <Input
                id="edit-tag-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={50}
                aria-describedby={editUsage > 0 ? "edit-tag-bloccato" : undefined}
                disabled={updateMutation.isPending}
                className="max-md:h-11"
              />
              {editTag && editUsage > 0 && (
                <p id="edit-tag-bloccato" className="text-xs text-orange-700 dark:text-orange-400">
                  {t(editUsage === 1 ? "Questo tag è su {n} contatto o opportunità: per rinominarlo toglilo prima da lì." : "Questo tag è su {n} tra contatti e opportunità: per rinominarlo toglilo prima da lì.", { n: num(editUsage) })}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>{t("Colore")}</Label>
              <SceltaColore etichetta={t("Colore")} valore={editColor} onScegli={setEditColor} disabled={updateMutation.isPending} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="max-md:h-11" disabled={updateMutation.isPending} onClick={() => { if (confermaUscita()) setEditTag(null); }}>{t("Annulla")}</Button>
            <Button
              type="button"
              className="max-md:h-11"
              disabled={!canEdit || !editTag || !normalizeTagName(editName) || updateMutation.isPending}
              onClick={() => {
                if (!editTag) return;
                updateMutation.mutate({
                  id: editTag.id,
                  currentName: editTag.name,
                  nextName: editName,
                  color: editColor,
                });
              }}
            >
              {t("Salva modifiche")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => {
        if (!open && !deleteMutation.isPending) setDeleteId(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare il tag?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Si può eliminare solo un tag che non è su nessun contatto o opportunità.")}
              {deleteTag && (usoCompleto || deleteUsage) && (
                <span className="mt-2 block">{t("Ora: {valore} contatti, {valore2} opportunità.", { valore: String(num(deleteUsage?.contatti ?? 0) ?? ""), valore2: String(num(deleteUsage?.opportunita ?? 0) ?? "") })}</span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                const tag = tags.find((item) => item.id === deleteId);
                if (tag) deleteMutation.mutate({ id: tag.id, name: tag.name });
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? t("Elimino…") : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={addMissingOpen} onOpenChange={setAddMissingOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Aggiungere tutti i tag?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Entrano in elenco {n} tag. I contatti e le opportunità restano come sono.", { n: fuoriElenco.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canEdit || isError || addMissingMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                addMissingMutation.mutate(fuoriElenco.map((tag) => tag.nome));
              }}
            >
              {t("Sì, aggiungili")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
