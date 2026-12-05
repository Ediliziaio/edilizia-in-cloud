import type { PGlite } from "@electric-sql/pglite";
import { createRequire } from "node:module";
import { resolve } from "node:path";

interface Client {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(
    sql: string,
    args?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}
/** Real PostgreSQL transport for the fixture's exec/query/close subset. The
 * historical-source comparisons retain their separate disposable PGlite DBs.
 * No hosted connection string or production credential is accepted. */
export async function authorizationEmailNativeDatabase(): Promise<
  PGlite | undefined
> {
  if (process.env.EIC_AUTH_MARKETING_EMAIL_PG !== "1") return undefined;
  if (
    process.env.EIC_AUTH_LOCAL_TEST !== "1" ||
    process.env.EIC_AUTH_ORDERS_PG_PORT !== "6546"
  )
    throw Error("Only the dedicated local authorization cluster is accepted");
  const pg = createRequire(import.meta.url)(
    resolve("scripts/fixtures/authorization-runtime/node_modules/pg"),
  ) as {
    Client: new (config: Record<string, unknown>) => Client;
    types: {
      getTypeParser(oid: number, format?: string): (value: string) => unknown;
    };
  };
  const config = {
    host: "127.0.0.1",
    port: 6546,
    user: "postgres",
    connectionTimeoutMillis: 3000,
    types: {
      getTypeParser: (oid: number, format?: string) =>
        oid === 20
          ? (value: string) => {
              const number = Number(value);
              if (!Number.isSafeInteger(number))
                throw Error("Fixture integer exceeds the safe range");
              return number;
            }
          : pg.types.getTypeParser(oid, format),
    },
  };
  const control = new pg.Client({ ...config, database: "postgres" });
  await control.connect();
  const database = "authorization_marketing_email_fixture";
  let client: Client | undefined;
  let created = false;
  try {
    if (
      !/^17\./.test(
        String(
          Object.values(
            (await control.query("SHOW server_version")).rows[0],
          )[0],
        ),
      )
    )
      throw Error("PostgreSQL 17 is required");
    await control.query(`CREATE DATABASE ${database}`);
    created = true;
    client = new pg.Client({ ...config, database });
    await client.connect();
    await client.query("SET statement_timeout='10s'");
  } catch (error) {
    await client?.end();
    if (created) await control.query(`DROP DATABASE ${database} WITH (FORCE)`);
    await control.end();
    throw error;
  }
  const session = client;
  // The SQL fixture uses exactly these three methods with either transport.
  return {
    exec: (sql: string) => session.query(sql),
    query: (sql: string, args?: unknown[]) => session.query(sql, args),
    close: async () => {
      await session.end();
      await control.query(`DROP DATABASE ${database} WITH (FORCE)`);
      await control.end();
    },
  } as unknown as PGlite;
}
