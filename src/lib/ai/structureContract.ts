import type { ParsedCV } from "@/lib/ingest/parse";
import type { ProviderId } from "@/lib/ai/types";

export interface StructureResponse {
  ok: boolean;
  provider: ProviderId;
  model: string;
  parsed?: ParsedCV;
  error?: { provider: ProviderId; status?: number; message: string };
}
