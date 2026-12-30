// Un disservizio di GoTrue non stabilisce se la sessione sia valida o scaduta.
export function servizioAuthIndisponibile(
  error: { name: string; status?: number } | null,
): boolean {
  return !!error && (
    error.name === "AuthRetryableFetchError" ||
    error.status === 0 ||
    (error.status ?? 0) >= 500
  );
}
