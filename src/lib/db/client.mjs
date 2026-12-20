import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/** Convert Prisma 6 URL controls into pg's pool configuration without leaking
 * connection credentials or falling back to pg's ambient environment.
 * @param {string | undefined} databaseUrl
 */
export function postgresConnectionOptions(databaseUrl) {
  let url;
  try {
    if (!databaseUrl) throw new Error();
    url = new URL(databaseUrl);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || url.pathname.length < 2) throw new Error();
  } catch {
    throw new Error("DATABASE_URL must be an explicit PostgreSQL connection URL");
  }

  const parameters = url.searchParams;
  const schema = parameters.get("schema") || "public";
  /**
   * @param {string} key
   * @param {number} fallback
   * @param {number} [minimum]
   */
  function integer(key, fallback, minimum = 0) {
    const value = parameters.get(key);
    if (value === null) return fallback;
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum || Number(value) > 2_147_483) {
      throw new Error("Invalid PostgreSQL connection option: " + key);
    }
    parameters.delete(key);
    return Number(value);
  }

  // pg has one acquire/connect deadline; use the shorter nonzero limit.
  // Keep the connection pool small by default for serverless runtimes while
  // respecting an explicit legacy limit. Keep the prior idle/lifetime defaults.
  const max = integer("connection_limit", 5, 1);
  const connectSeconds = integer("connect_timeout", 5);
  const acquireSeconds = integer("pool_timeout", 10);
  const deadlines = [connectSeconds, acquireSeconds].filter(value => value > 0);
  const connectionTimeoutMillis = deadlines.length ? Math.min(...deadlines) * 1000 : 0;
  const idleTimeoutMillis = integer("max_idle_connection_lifetime", 300) * 1000;
  const maxLifetimeSeconds = integer("max_connection_lifetime", 0);
  parameters.delete("schema");
  // The pg adapter uses unnamed queries; retain the pooled hostname without
  // carrying the old Rust-engine-specific PgBouncer switch into pg.
  parameters.delete("pgbouncer");

  return {
    pool: {
      connectionString: url.toString(),
      max,
      connectionTimeoutMillis,
      idleTimeoutMillis,
      maxLifetimeSeconds,
    },
    schema,
  };
}

/**
 * The same explicit adapter for the server singleton, isolated E2E clients
 * and manual Node scripts. The CLI separately uses DIRECT_URL for migrations.
 * @param {string | undefined} [databaseUrl]
 * @param {import("@prisma/client").Prisma.LogLevel[]} [log]
 */
export function createPrismaClient(databaseUrl = process.env.DATABASE_URL, log = ["error"]) {
  const { pool, schema } = postgresConnectionOptions(databaseUrl);
  return new PrismaClient({ adapter: new PrismaPg(pool, { schema }), log });
}
