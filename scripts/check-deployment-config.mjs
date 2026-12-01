import { snapshotErrors } from "./lib/release-config.mjs";

if (process.env.VERCEL_ENV === "production") {
  const errors = snapshotErrors(process.env);
  if (errors.length) {
    for (const error of errors) console.error("Release gate:", error);
    process.exitCode = 1;
  } else {
    console.log("Production configuration snapshot verified.");
  }
}
