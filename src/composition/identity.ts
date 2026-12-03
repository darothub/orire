import "server-only";
import { requireCanonicalUser } from "@/lib/auth/canonicalUser";

/** Stateless host wiring for the canonical verified identity boundary. */
export const identity = Object.freeze({ requireCanonicalUser });
