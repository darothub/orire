#!/usr/bin/env node
import {readFileSync} from "node:fs";
import {manifest, rolloutErrors} from "./lib/release-config.mjs";
import {attest,deployedValues} from "./lib/config-consistency.mjs";
const file=process.argv[2];
if(!file){console.error("Usage: node scripts/config-attestation.mjs <merged-env-file>");process.exit(2)}
try{
  // Only prints the domain-separated HMAC token; never env contents.
  const values=deployedValues(readFileSync(file,"utf8"),"production");
  if(rolloutErrors(Object.fromEntries(values)).length) throw new Error("Invalid rollout policy");
  console.log(process.argv[3]==="--manifest" ? manifest(values) : attest(values));
}catch{
  console.error("Cannot attest central-config: check AUTH_SECRET and decrypted bundle.");
  process.exit(1);
}
