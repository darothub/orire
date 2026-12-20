import { describe, expect, it } from "vitest";
import { createPrismaClient, postgresConnectionOptions } from "./client.mjs";

describe("Prisma PostgreSQL adapter configuration", () => {
  it("uses explicit runtime URL and bounded serverless pool defaults", () => {
    const { pool, schema } = postgresConnectionOptions("postgresql://user:pass@localhost/orire_e2e_ci?schema=public");
    expect(schema).toBe("public");
    expect(pool).toEqual({
      connectionString: "postgresql://user:pass@localhost/orire_e2e_ci",
      max: 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 300000, maxLifetimeSeconds: 0,
    });
  });
  it("maps legacy parameters, retains pooled hostname and secure TLS options", () => {
    const { pool, schema } = postgresConnectionOptions(
      "postgresql://synthetic:dummy@example-pooler.test/orire?sslmode=verify-full&schema=tenant&connection_limit=3&pool_timeout=2&connect_timeout=9&max_idle_connection_lifetime=20&max_connection_lifetime=60&pgbouncer=true",
    );
    expect(schema).toBe("tenant");
    expect(pool).toEqual({
      connectionString: "postgresql://synthetic:dummy@example-pooler.test/orire?sslmode=verify-full",
      max: 3, connectionTimeoutMillis: 2000, idleTimeoutMillis: 20000, maxLifetimeSeconds: 60,
    });
  });
  it("does not allow missing/invalid URLs to reach ambient pg defaults or expose credentials", () => {
    for (const value of [undefined, "", "not-a-url", "https://synthetic:secret@example.test/orire", "postgresql://localhost"]) {
      expect(() => postgresConnectionOptions(value)).toThrow("DATABASE_URL must be an explicit PostgreSQL connection URL");
    }
    for (const value of ["0", "-1", "abc", "99999999999999999999"]) {
      expect(() => postgresConnectionOptions("postgresql://user:secret@localhost/orire?connection_limit=" + value))
        .toThrow("Invalid PostgreSQL connection option: connection_limit");
    }
  });
  it("constructs and disconnects without trying to open a database connection", async () => {
    const db = createPrismaClient("postgresql://synthetic:dummy@127.0.0.1:1/orire_e2e_ci");
    expect(typeof db.user.findUnique).toBe("function");
    await db.$disconnect();
  });
});
