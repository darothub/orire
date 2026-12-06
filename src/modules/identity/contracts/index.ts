/** Public identity DTO. Only a server-resolved actor may authorize operations. */
export interface VerifiedActor {
  readonly userId: string;
  readonly email: string;
}

/** A current account may browse without having verified its email. */
export type AccountAccess =
  | { readonly state: "unauthenticated" }
  | { readonly state: "unverified" | "verified"; readonly userId: string; readonly email: string };
