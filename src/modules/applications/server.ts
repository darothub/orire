import "server-only";
import { listApplications, createApplication, updateApplication, deleteApplication } from "./infrastructure/persistence";
export const applicationService = Object.freeze({ listApplications, createApplication, updateApplication, deleteApplication });
