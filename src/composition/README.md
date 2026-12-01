# Host composition

Server-only composition roots assemble public domain service factories with concrete adapters. The Billing usage slice is the reference: billing.ts wires the factory with adapters/billingUsage.ts. The adapter resolves identity per invocation, never at module initialization. No mutable request state or service locator. Transport calls the composed service; browser callers use the existing Server Action. No private cross-context imports. Temporary legacy dependencies belong in the adapter, not the use case. Expand incrementally in subsequent domain migrations.
