/** Conversazioni, persone e non letti della chat tra colleghi. Spostato da InternalChat.tsx il 25/12/2026. */
import { useCallback, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useInternalChatUpdates } from "@/hooks/useInternalChatUpdates";
import { supabase } from "@/integrations/supabase/client";
import { dopoDi } from "@/lib/chat/flussoMessaggi";
import { latestMessageByChannel } from "@/lib/internalChat";
import { normalizzaMetadatiMessaggio } from "@/lib/chat/normalizzaMetadatiMessaggio";
import type { Channel, ChannelMember, Message, Profile } from "./tipi";

interface RawProfile extends Profile {
  portal_disabled?: boolean | null;
}
type RispostaRpc = { data: unknown; error: { message?: string } | null };
type InternalChatSidebarRow = { channel_id?: string | null; last_message?: Message | null; unread_count?: number | null };
type StatoElenco = { lastMessages: Record<string, Message>; unreadCounts: Record<string, number> };

/** Mentre arriva l'elenco nuovo si tiene quello di prima: solo della stessa azienda, e solo se c'era qualcosa (vuoto direbbe «nessuna chat»). */
const stessaAzienda = (companyId: string | null) => <T,>(prima: T[] | undefined, query?: { queryKey: readonly unknown[] }) =>
  (query?.queryKey[1] === companyId && prima?.length ? prima : undefined);

/**
 * @param companyIdOverride - optional override per riuso dal lato Super Admin.
 *   I super admin non hanno `effectiveCompany`, ma possono usare il chat
 *   passando l'id della "platform admin company". Se omesso, fallback al
 *   normale flusso azienda (effectiveCompany?.id).
 */
export function useChatInterna(companyIdOverride?: string) {
  const { user, profile: authProfile, effectiveCompany } = useAuth();
  const companyId = companyIdOverride ?? effectiveCompany?.id ?? authProfile?.company_id ?? null;
  const userId = user?.id;
  const queryClient = useQueryClient();
  useInternalChatUpdates(companyId, userId);

  const {
    data: myMemberships = [],
    isLoading: membershipsLoading,
    isError: membershipsError,
    refetch: refetchMemberships,
  } = useQuery({
    queryKey: ["internal-chat-my-memberships", companyId, userId],
    enabled: !!companyId && !!userId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("internal_chat_members")
        .select("*")
        .eq("company_id", companyId!)
        .eq("user_id", userId!);
      if (error) throw error;
      return data as ChannelMember[];
    },
  });

  const memberChannelIds = useMemo(
    // In ordine: il database le dà in un ordine che cambia a ogni lettura segnata, e una chiave diversa svuoterebbe
    // l'elenco (e la conversazione aperta) finché non torna la risposta.
    () => Array.from(new Set(myMemberships.map((m) => m.channel_id).filter(Boolean))).sort(),
    [myMemberships],
  );

  const {
    data: channels = [],
    isLoading: channelsLoading,
    isError: channelsError,
    refetch: refetchChannels,
  } = useQuery({
    queryKey: ["internal-chat-channels", companyId, memberChannelIds],
    placeholderData: stessaAzienda(companyId),
    enabled: !!companyId && !!userId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      if (memberChannelIds.length === 0) return [] as Channel[];
      const { data, error } = await supabase
        .from("internal_chat_channels").select("*")
        .eq("company_id", companyId!)
        .in("id", memberChannelIds)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data as Channel[];
    },
  });

  const {
    data: members = [],
    // membersLoading non più usato — la chat renderizza senza aspettare members
    // (count partecipanti caricato pigramente, vedi commento isLoading sotto).
    isError: membersError,
    refetch: refetchMembers,
  } = useQuery({
    queryKey: ["internal-chat-members", companyId, memberChannelIds],
    placeholderData: stessaAzienda(companyId),
    enabled: !!companyId && !!userId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    queryFn: async () => {
      if (memberChannelIds.length === 0) return [] as ChannelMember[];
      // PERF (v8.6.75) — select chirurgico: prima `select("*")` ritornava
      // anche role, last_read_at, is_pinned, created_at, ecc. per ogni
      // riga × N canali × 8-10 membri = trasferimento bytes 5× superiore
      // al necessario. La logica usa SOLO channel_id + user_id (filtra "sono
      // membro", count partecipanti, lista membri canale selezionato).
      const { data, error } = await supabase
        .from("internal_chat_members")
        .select("id, channel_id, user_id")
        .eq("company_id", companyId!)
        .in("channel_id", memberChannelIds);
      if (error) throw error;
      return data as ChannelMember[];
    },
  });

  const {
    data: profiles = [],
    isLoading: profilesLoading,
    isError: profilesError,
    refetch: refetchProfiles,
  } = useQuery({
    queryKey: ["internal-chat-profiles", companyId, userId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    queryFn: async () => {
      const rpc = supabase.rpc.bind(supabase) as unknown as (
        fn: string,
        args: Record<string, string>
      ) => Promise<RispostaRpc>;
      const { data: rpcProfiles, error: rpcError } = await rpc.call(
        supabase,
        "get_internal_chat_profiles",
        { p_company_id: companyId! },
      );
      const rpcInternalProfiles: Profile[] = !rpcError && Array.isArray(rpcProfiles)
        ? (rpcProfiles as Profile[])
            .filter((profile) => profile.id && (profile.first_name || profile.last_name || profile.email))
            .map(({ id, first_name, last_name, email, avatar_url, roles }) => ({
              id,
              first_name,
              last_name,
              email,
              avatar_url,
              roles,
            }))
        : [];

      if (rpcInternalProfiles.length > 0) {
        return Array.from(new Map(rpcInternalProfiles.map((profile) => [profile.id, profile])).values());
      }

      const [permissionsRes, employeesRes, subcontractorsRes] = await Promise.all([
        supabase.from("staff_permissions").select("user_id").eq("company_id", companyId!),
        supabase.from("employees").select("user_id").eq("company_id", companyId!).not("user_id", "is", null),
        supabase.from("subappaltatori").select("user_id").eq("company_id", companyId!).not("user_id", "is", null),
      ]);
      for (const result of [permissionsRes, employeesRes, subcontractorsRes]) {
        if (result.error) throw result.error;
      }

      const internalIds = new Set<string>();
      if (userId) internalIds.add(userId);

      (permissionsRes.data || []).forEach((row) => row.user_id && internalIds.add(row.user_id));
      (employeesRes.data || []).forEach((row) => row.user_id && internalIds.add(row.user_id));
      (subcontractorsRes.data || []).forEach((row) => row.user_id && internalIds.add(row.user_id));

      if (internalIds.size === 0) return [];

      const { data: fallbackProfiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, email, avatar_url, portal_disabled")
        .eq("company_id", companyId!)
        .in("id", Array.from(internalIds));
      if (profilesError) throw profilesError;

      return ((fallbackProfiles ?? []) as RawProfile[])
        .filter((profile) => profile.portal_disabled !== true)
        .map(({ portal_disabled: _portalDisabled, ...profile }) => profile);
    },
  });

  const internalProfileIds = useMemo(() => {
    return new Set(profiles.map((p) => p.id));
  }, [profiles]);

  const myChannels = channels.filter((ch) => {
    // La membership personale è già verificata. Non far sparire la lista
    // mentre la query dei dettagli degli altri partecipanti è ancora in corso.
    if (!myMemberships.some((m) => m.channel_id === ch.id && m.user_id === userId)) return false;
    // Le conversazioni multiple della pagina /azienda/silvio-ai sono canali
    // 'silvio-ai' con titolo personalizzato: NON devono comparire nella lista
    // Chat (vivono solo in quella pagina). Qui resta SOLO il Silvio canonico
    // (description "Silvio —…", creato da ensure_user_silvio_channel).
    if (ch.name === "silvio-ai" && !/^\s*Silvio\s*[—–-]/.test(ch.description ?? "")) return false;
    if (ch.is_system) return true;
    if (profilesLoading) return true;

    const channelMemberIds = members
      .filter((m) => m.channel_id === ch.id)
      .map((m) => m.user_id);

    return channelMemberIds.length === 0 || channelMemberIds.every((id) => id === userId || internalProfileIds.has(id));
  });

  // Last message per visible channel for preview — avoid loading non-member/private previews.
  // v8.6.50 — Fix bug sidebar non sincronizzata con la chat aperta:
  //   prima la query aveva staleTime 30s ma niente refetchInterval né
  //   realtime sub globale. Quando l'edge function silvio-chat inseriva il
  //   messaggio Silvio, la realtime sub specifica del canale (`chat-${id}`)
  //   invalidava ma per race condition / filtri RLS sull'INSERT da
  //   service_role talvolta non scattava → sidebar restava sul vecchio
  //   "last message" mentre il pane mostrava i nuovi messaggi.
  // Fix: refetchInterval 15s + realtime sub globale su `internal_chat_messages`
  //   (vedi useEffect sotto) → l'aggiornamento avviene sempre entro 15s anche
  //   se la realtime channel-specific fallisce.
  // In ordine fisso: seguendo quello dell'elenco, ogni invio cambierebbe la chiave e svuoterebbe anteprime e non lette.
  const channelIds = useMemo(() => myChannels.map((c) => c.id).sort(), [myChannels]);
  const {
    data: sidebarState = { lastMessages: {}, unreadCounts: {} },
    refetch: refetchSidebarState,
    isPending: sidebarPending,
    failureCount: sidebarFailures,
  } = useQuery<{ lastMessages: Record<string, Message>; unreadCounts: Record<string, number> }>({
    queryKey: ["internal-chat-sidebar-state", companyId, userId, channelIds],
    placeholderData: (prima, query) => (query?.queryKey[1] === companyId && query?.queryKey[2] === userId ? prima : undefined),
    enabled: !!companyId && channelIds.length > 0,
    queryFn: async () => {
      const visibleChannelIds = new Set(channelIds);
      const rpc = supabase.rpc.bind(supabase) as unknown as (
        fn: string,
        args: Record<string, string>
      ) => Promise<RispostaRpc>;
      const { data: rpcRows, error: rpcError } = await rpc.call(
        supabase,
        "get_internal_chat_sidebar_state",
        { p_company_id: companyId!, p_user_id: userId! },
      );

      if (!rpcError && Array.isArray(rpcRows)) {
        const lastMessages: Record<string, Message> = {};
        const unreadCounts: Record<string, number> = {};

        for (const row of rpcRows as InternalChatSidebarRow[]) {
          if (!row.channel_id || !visibleChannelIds.has(row.channel_id)) continue;
          if (row.last_message) lastMessages[row.channel_id] = row.last_message;
          if ((row.unread_count ?? 0) > 0) unreadCounts[row.channel_id] = row.unread_count ?? 0;
        }

        return { lastMessages, unreadCounts };
      }

      const { data, error } = await supabase
        .from("internal_chat_messages")
        .select("*")
        .in("channel_id", channelIds)
        .order("created_at", { ascending: false })
        .limit(Math.max(channelIds.length * 8, 50));
      if (error) throw error;

      const unreadCounts: Record<string, number> = {};
      await Promise.all(myMemberships.map(async (m) => {
        if (!visibleChannelIds.has(m.channel_id)) return;
        let q = supabase
          .from("internal_chat_messages")
          .select("id", { count: "exact", head: true })
          .eq("channel_id", m.channel_id)
          .neq("sender_id", userId!);
        if (m.last_read_at) q = q.gt("created_at", m.last_read_at);
        const { count } = await q;
        if (count && count > 0) unreadCounts[m.channel_id] = count;
      }));

      return {
        lastMessages: latestMessageByChannel((data || []).map(normalizzaMetadatiMessaggio)),
        unreadCounts,
      };
    },
    staleTime: 10_000,
    refetchInterval: 15_000, // safety net: 1 fetch ogni 15s se realtime fallisce
  });
  const lastMessages = sidebarState.lastMessages;
  const unreadCounts = sidebarState.unreadCounts;
  /** Ultimi messaggi e non lette ci sono (o non arrivano): prima l'ordine dell'elenco non è quello vero. */
  const elencoPronto = channelIds.length === 0 || !sidebarPending || sidebarFailures > 0;

  /**
   * Segna letto FINO a un messaggio, non «adesso»: ciò che arriva un istante dopo resta da leggere. Non torna mai indietro,
   * nemmeno se la stessa persona ha già letto più avanti da un altro dispositivo.
   */
  const segnatoFino = useRef(new Map<string, string>());
  const markChannelRead = useCallback(async (channelId: string, finoA: string) => {
    if (!userId) return;
    const prima = segnatoFino.current.get(channelId);
    if (prima && !dopoDi(finoA, prima)) return;
    segnatoFino.current.set(channelId, finoA);
    const { error } = await supabase.from("internal_chat_members")
      .update({ last_read_at: finoA })
      .eq("channel_id", channelId).eq("user_id", userId)
      .or(`last_read_at.is.null,last_read_at.lt."${finoA}"`);
    if (error) {
      // Non è stato scritto: il prossimo tentativo deve poter ripartire.
      if (prima) segnatoFino.current.set(channelId, prima); else segnatoFino.current.delete(channelId);
      return;
    }
    queryClient.setQueryData<ChannelMember[]>(["internal-chat-my-memberships", companyId, userId], (righe) =>
      righe?.map((m) => (m.channel_id === channelId ? { ...m, last_read_at: finoA } : m)));
    queryClient.setQueriesData<StatoElenco>({ queryKey: ["internal-chat-sidebar-state", companyId, userId] }, (stato) => {
      if (!stato?.unreadCounts[channelId]) return stato;
      const { [channelId]: _letti, ...restanti } = stato.unreadCounts;
      return { ...stato, unreadCounts: restanti };
    });
    void refetchSidebarState();
    // Il numero sul menu dell'app è lo stesso conto: senza questo restava acceso fino al messaggio dopo.
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-unread-total", companyId, userId] });
  }, [userId, companyId, queryClient, refetchSidebarState]);

  return {
    channels: myChannels,
    allChannels: channels,
    members,
    profiles,
    companyId,
    userId,
    queryClient,
    unreadCounts,
    elencoPronto,
    markChannelRead,
    refetchUnread: refetchSidebarState,
    lastMessages,
    myMemberships,
    internalProfileIds,
    // PERF (v8.6.75) — Non bloccare il render aspettando `members`:
    // members serve solo per il count "8 partecipanti" mostrato nelle righe
    // gruppo della sidebar. La query .in("channel_id", memberChannelIds) su
    // internal_chat_members può tornare 200-500 righe (50 canali × 8 membri)
    // ed è la più lenta del bundle iniziale. Renderiamo la chat appena
    // memberships + channels sono pronti → percezione velocità +3-5s su
    // aziende con molti canali. Il count membri compare quando arriva
    // (rendering condizionale già robusto a `members === []`).
    isLoading: membershipsLoading || channelsLoading,
    isError: membershipsError || channelsError || membersError || profilesError,
    refetchChatData: () => {
      refetchMemberships();
      refetchChannels();
      refetchMembers();
      refetchProfiles();
    },
  };
}
