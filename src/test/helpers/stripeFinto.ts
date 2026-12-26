/** Al posto di «npm:stripe@14» nelle prove (vitest.config.ts): l'evento è il corpo della richiesta, nessuna rete. */
export default class StripeFinto {
  static createSubtleCryptoProvider() { return {}; }
  webhooks = { constructEventAsync: async (corpo: string) => JSON.parse(corpo) as unknown };
}
