// Campo e Tesoreria non emettono una revisione finanziaria per ogni passaggio.
// React Query sospende gli intervalli senza osservatori, in background o offline.
export const sincronizzazioneSpese = {
  refetchInterval: 15_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: "always",
  refetchOnReconnect: "always",
  refetchOnMount: "always",
} as const;
