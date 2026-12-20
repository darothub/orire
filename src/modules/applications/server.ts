import "server-only";
import { listApplications, createApplication, updateApplication, deleteApplication } from "./infrastructure/persistence";
import { readWorkspaceJob, saveWorkspaceJob } from "./infrastructure/workspaceJob";
export const applicationService = Object.freeze({ listApplications, createApplication, updateApplication, deleteApplication, readWorkspaceJob, saveWorkspaceJob });
