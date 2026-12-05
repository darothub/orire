/** Public identity DTO. Only a server-resolved actor may authorize operations. */
export interface VerifiedActor {
  readonly userId: string;
  readonly email: string;
}
