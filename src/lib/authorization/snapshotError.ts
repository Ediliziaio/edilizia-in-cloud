/** Transport availability is different from an authoritative access denial.
 * Only a previously verified read may survive these explicit temporary errors;
 * initial grants and all new mutations still require a successful check. */
export class AuthorizationSnapshotError extends Error {
  readonly temporary: boolean;
  constructor(error: { message: string; code?: string }, status: number) {
    super(error.message, { cause: error });
    this.name = "AuthorizationSnapshotError";
    const code = error.code ?? "";
    this.temporary =
      status !== 401 &&
      status !== 403 &&
      !/^(?:28|42501|PGRST30)/.test(code) &&
      ([0, 408, 429, 502, 503, 504].includes(status) ||
        [
          "57014",
          "53300",
          "08000",
          "08001",
          "08003",
          "08006",
          "PGRST000",
          "PGRST001",
          "PGRST002",
        ].includes(code));
  }
}
export const isTemporarySnapshotError = (error: unknown) =>
  error instanceof AuthorizationSnapshotError && error.temporary;
