import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";

export interface BrandSettings {
  white_label_enabled: boolean;
  brand_primary_color: string;
  /** Colore dei bottoni e delle evidenze. null = ricavato dal colore del marchio. */
  brand_secondary_color: string | null;
  brand_accent_color: string;
  brand_text_on_primary: string;
  brand_platform_name: string | null;
  brand_favicon_url: string | null;
  brand_login_bg_url: string | null;
  brand_hide_powered_by: boolean;
  logo_url: string | null;
  /** Versione chiara del logo (per sfondi scuri, es. copertine preventivi). */
  brand_logo_dark_url: string | null;
}

export interface EffectiveBrand {
  primaryColor: string;
  /** null = ricavato dal colore del marchio. */
  secondaryColor: string | null;
  accentColor: string;
  textOnPrimary: string;
  platformName: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  loginBgUrl: string | null;
  hidePoweredBy: boolean;
  isWhiteLabel: boolean;
}

const DEFAULTS = {
  primaryColor: "#1E40AF",
  secondaryColor: null as string | null,
  accentColor: "#DBEAFE",
  textOnPrimary: "#FFFFFF",
};

export function useBrandSettings(companyId?: string) {
  const { effectiveCompany } = useAuth();
  const id = companyId ?? effectiveCompany?.id;
  const queryClient = useQueryClient();
  const settingsKey = [...queryKeys.branding.settings(id), effectiveCompany?.subscription_plan_id] as const;

  const { data: brand, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: settingsKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select(
          "white_label_enabled, brand_primary_color, brand_secondary_color, brand_accent_color, brand_text_on_primary, brand_platform_name, brand_favicon_url, brand_login_bg_url, brand_hide_powered_by, logo_url, brand_logo_dark_url"
        )
        .eq("id", id!)
        .single();
      if (error) throw error;
      return data as unknown as BrandSettings;
    },
    enabled: !!id,
    staleTime: 5 * 60 * 1000,
  });

  const saveBrand = useMutation({
    mutationFn: async (updates: Partial<BrandSettings>) => {
      if (!id) throw new Error("Nessuna azienda associata");
      const { data, error } = await supabase
        .from("companies")
        .update(updates as never)
        .eq("id", id)
        .select("white_label_enabled, brand_primary_color, brand_secondary_color, brand_accent_color, brand_text_on_primary, brand_platform_name, brand_favicon_url, brand_login_bg_url, brand_hide_powered_by, logo_url, brand_logo_dark_url")
        .single();
      if (error) throw error;
      return data as unknown as BrandSettings;
    },
    onSuccess: (savedBrand) => {
      queryClient.setQueryData(settingsKey, savedBrand);
      queryClient.invalidateQueries({ queryKey: queryKeys.branding.settings(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.companyDetail(id) });
    },
  });

  const uploadBrandFile = async (file: File, path: string) => {
    if (!id) throw new Error("No company");
    // Un file nuovo ogni volta: in questa cartella l'azienda può aggiungere ma non sovrascrivere. Con il nome fisso
    // («logo-dark») la prima immagine si caricava e ogni «Cambia» veniva rifiutato, anche dopo averla rimossa.
    const filePath = `${id}/${path}-${Date.now()}`;
    const { error } = await supabase.storage
      .from("white-label-assets")
      .upload(filePath, file, { contentType: file.type || undefined });
    if (error) throw error;
    const { data: urlData } = supabase.storage
      .from("white-label-assets")
      .getPublicUrl(filePath);
    return urlData.publicUrl;
  };

  const effectiveBrand: EffectiveBrand = {
    primaryColor: brand?.white_label_enabled ? (brand.brand_primary_color ?? DEFAULTS.primaryColor) : DEFAULTS.primaryColor,
    secondaryColor: brand?.white_label_enabled ? (brand.brand_secondary_color ?? DEFAULTS.secondaryColor) : DEFAULTS.secondaryColor,
    accentColor: brand?.white_label_enabled ? (brand.brand_accent_color ?? DEFAULTS.accentColor) : DEFAULTS.accentColor,
    textOnPrimary: brand?.white_label_enabled ? (brand.brand_text_on_primary ?? DEFAULTS.textOnPrimary) : DEFAULTS.textOnPrimary,
    platformName: brand?.white_label_enabled ? (brand.brand_platform_name ?? null) : null,
    logoUrl: brand?.logo_url ?? null,
    faviconUrl: brand?.white_label_enabled ? (brand.brand_favicon_url ?? null) : null,
    loginBgUrl: brand?.white_label_enabled ? (brand.brand_login_bg_url ?? null) : null,
    hidePoweredBy: brand?.white_label_enabled ? (brand.brand_hide_powered_by ?? false) : false,
    isWhiteLabel: brand?.white_label_enabled ?? false,
  };

  return { brand, effectiveBrand, saveBrand, uploadBrandFile, isLoading, isError, refetch };
}
