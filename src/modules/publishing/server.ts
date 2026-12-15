import "server-only";
import { enableShare, revokeShare, stampExport } from "./infrastructure/sharing";
export const publishingService = Object.freeze({ enableShare, revokeShare, stampExport });
