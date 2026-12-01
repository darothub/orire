# Billing context — first vertical slice

Browser-safe public contracts: contracts/index.ts. Server-only public facade: server.ts. Internal application and infrastructure layers are private. The display-only usage query delegates to existing authentication, E2E bypass and authoritative usage calculation. Do not use the result to authorize consumption. No prices, limits or persistence behavior changed. Current module-local wiring is transitional until R2.4.2 composition. Full billing ownership migration is R2.7.
