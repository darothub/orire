import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { inventory, compareLegacy, compareRegression } from "./lib/legacy-dependencies.mjs";
const current=inventory(process.cwd());
if(process.argv.includes("--report")){
  console.log(JSON.stringify(current,null,2));
}else{
  // CI checks out a pinned, trusted baseline tree separately. No self-updating baseline.
  const index=JSON.parse(fs.readFileSync("docs/releases/v4/legacy-exceptions.json","utf8"));
  const root=process.env.ORIRE_ARCH_BASELINE;
  if(!root)throw new Error("Set ORIRE_ARCH_BASELINE to a checkout of "+index.baseline);
  const sha=execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
  if(sha!==index.baseline)throw new Error("Unexpected baseline revision: "+sha);
  if(execFileSync("git",["-C",root,"status","--porcelain","--untracked-files=no"],{encoding:"utf8"}).trim())throw new Error("Baseline checkout is modified");
  const baseline=inventory(root);
  const previousRoot=process.env.ORIRE_ARCH_PREVIOUS;
  const previousSha=process.env.ORIRE_ARCH_PREVIOUS_SHA;
  if(!previousRoot||!previousSha)throw new Error("Set ORIRE_ARCH_PREVIOUS and ORIRE_ARCH_PREVIOUS_SHA to the trusted target revision");
  if(execFileSync("git",["-C",previousRoot,"rev-parse","HEAD"],{encoding:"utf8"}).trim()!==previousSha)throw new Error("Unexpected predecessor revision");
  if(execFileSync("git",["-C",previousRoot,"status","--porcelain","--untracked-files=no"],{encoding:"utf8"}).trim())throw new Error("Predecessor checkout is modified");
  const previous=inventory(previousRoot);
  const errors=[...new Set([...compareLegacy(current,baseline,index.exceptions),...compareRegression(current,previous)])].sort();
  console.log("Legacy inventory:",JSON.stringify({files:current.files,owners:current.counts,edges:current.edges.length,crossDomain:current.debt.length,baselineCrossDomain:baseline.debt.length,adapterEdges:current.adapters.length,unresolved:current.unresolved.length,dynamic:current.dynamic.length,cyclicEdges:current.cycles.length,unclassified:current.unclassified.length,previousCrossDomain:previous.debt.length}));
  if(errors.length){console.error(errors.join("\n"));process.exitCode=1;}
}
