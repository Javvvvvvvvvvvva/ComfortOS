import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const edgeRateLimitWindows = sqliteTable(
  "edge_rate_limit_windows",
  {
    scope: text("scope").notNull(),
    clientHash: text("client_hash").notNull(),
    windowStartMs: integer("window_start_ms").notNull(),
    requestCount: integer("request_count").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.scope, table.clientHash, table.windowStartMs],
    }),
    index("idx_edge_rate_limit_windows_expires_at_ms").on(table.expiresAtMs),
  ],
);

// Separate from rate-limit identities. No visitor keys, arbitrary JSON or raw URLs.
export const serviceEvents = sqliteTable("service_events", {
  slot: integer("slot").primaryKey(),
  occurredMs: integer("occurred_ms").notNull(),
  trace: text("trace").notNull(),
  operation: text("operation").notNull(),
  status: integer("status").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  outcome: text("outcome").notNull(),
  candidateCount: integer("candidate_count"),
  routingRequests: integer("routing_requests"),
  limitedData: integer("limited_data"),
  buildingsOk: integer("buildings_ok"),
  observationFresh: integer("observation_fresh"),
  alertsAvailable: integer("alerts_available"),
  providerAuthErrors: integer("provider_auth_errors").notNull(),
  providerRateLimits: integer("provider_rate_limits").notNull(),
});
