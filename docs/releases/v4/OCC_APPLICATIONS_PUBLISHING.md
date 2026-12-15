# R2.9–R2.11 consolidated domain migration — first slice

OCC engine pre-release 0.1.0 and internal contract major 1 are source metadata, not approved releases or new external API. Chat delegates provider execution and reply validation to an application use case; host retains identity, meter, AI switch, rate limiting, fake-provider routing and refunds. Interview, advice, match, history, durable proposal provenance and independent evaluation remain outstanding.

Applications now own validation and CRUD through a facade. Serializable creation checks the owned document reference and the 200-record cap. Existing application records survive document deletion; the optional reference is historical, not a foreign key. No status-transition restrictions or schema changes. The owned reference is checked within the same transaction, rather than a separate preflight.

Template catalogue is browser-safe domain metadata with a compatibility re-export. Publishing share enable/revoke and export timestamps are owner-scoped through a facade. Concurrent enables converge on one token; revocation removes the current token. Existing renderer, public share read path and download-meter semantics remain unchanged. Full PDF/Word/share URL and billing journey acceptance remains outstanding.

Added provider-port unit and database concurrency/ownership tests. Hosted validation required. No UI, production configuration or database migration changes. This slice is not closure of R2.9–R2.11.
