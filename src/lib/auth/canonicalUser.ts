import "server-only";
import { identity } from "@/composition/identity";

/** Transitional compatibility entry point; no independent identity policy. */
export const requireCanonicalUser = identity.requireCanonicalUser;
