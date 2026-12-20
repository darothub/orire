import "server-only";
import { loadWorking, saveWorking, saveBoundWorking } from "./infrastructure/working";
import { readCvResource, createCvResource, updateCvResource, activateCvResource } from "./infrastructure/sharedCv";
import {
  activateLibraryVersion,
  createLibraryVersion,
  deleteLibraryVersion,
  duplicateLibraryVersion,
  listLibrary,
  updateLibraryMetadata,
} from "./infrastructure/library";
import { loadFacts, mergeFactLedger } from "./infrastructure/facts";
import { approveRevision, listRevisionSources, undoRevision } from "./infrastructure/revisions";

/** Authenticated host entry points supply the actor to these operations. */
export const documentService = Object.freeze({
  loadWorking, saveWorking, saveBoundWorking,
  readCvResource, createCvResource, updateCvResource, activateCvResource,
  activateLibraryVersion, createLibraryVersion, deleteLibraryVersion,
  duplicateLibraryVersion, listLibrary, updateLibraryMetadata,
  loadFacts, mergeFactLedger,
  approveRevision, listRevisionSources, undoRevision,
});
