import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { owner, inventory, compareLegacy, cycleEdges, compareRegression } from "./legacy-dependencies.mjs";

const edge={from:"src/lib/occ/chat.ts",to:"src/lib/plan/plan.ts"};
const adapter={from:"src/composition/adapters/billingUsage.ts",to:"src/lib/auth/auth.ts"};
const exception={...adapter,owner:"identity",reason:"Transition",removeBy:"R2.6"};
const graph=(debt=[],adapters=[])=>({debt,adapters});
test("classifies historical OCC endpoints by resource ownership",()=>{
  assert.equal(owner("src/app/api/occ/applications/route.ts"),"applications");
  assert.equal(owner("src/app/api/occ/versions/[id]/route.ts"),"documents");
  assert.equal(owner("src/app/api/occ/chat/route.ts"),"occ");
});
test("accepts baseline debt and removal, rejects new exact edges",()=>{
  assert.deepEqual(compareLegacy(graph([edge]),graph([edge]),[]),[]);
  assert.deepEqual(compareLegacy(graph(),graph([edge]),[]),[]);
  assert.match(compareLegacy(graph([{...edge,from:"src/lib/occ/new.ts"}]),graph([edge]),[])[0],/New cross-domain/);
});
test("requires scoped documented adapter exceptions",()=>{
  assert.deepEqual(compareLegacy(graph([], [adapter]),graph(),[exception]),[]);
  assert.match(compareLegacy(graph([], [adapter]),graph(),[])[0],/Unregistered/);
  assert.match(compareLegacy(graph(),graph(),[exception])[0],/Stale/);
  assert.ok(compareLegacy(graph([], [adapter]),graph(),[{...exception,removeBy:"never"}]).some(x=>x.includes("Invalid")));
});
test("inventory resolves aliases, relative reexports and literal dynamic imports",()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"orire-legacy-"));
  try {
    fs.writeFileSync(path.join(root,"tsconfig.json"),JSON.stringify({compilerOptions:{module:"esnext",moduleResolution:"bundler",paths:{"@/*":["./src/*"]}},include:["src/**/*.ts"]}));
    for(const [file,content] of Object.entries({
      "src/lib/plan/plan.ts":"export const plan=1",
      "src/lib/occ/chat.ts":"export {plan} from '../plan/plan'; export const load=()=>import('@/lib/plan/plan');",
      "src/lib/occ/other.ts":"export type Plan=typeof import('@/lib/plan/plan').plan;",
      "src/lib/occ/chat.test.ts":"import {plan} from '@/lib/plan/plan'; export {plan};"
    })){
      const p=path.join(root,file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,content);
    }
    const result=inventory(root);
    assert.equal(result.debt.length,2);
    assert.equal(result.files,3);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("enumerates all cyclic edges including self loops but not outgoing edges",()=>{
 const edges=[{from:"a",to:"b"},{from:"b",to:"a"},{from:"b",to:"c"},{from:"c",to:"c"}];
 assert.deepEqual(cycleEdges(edges),["a -> b","b -> a","c -> c"]);
});
test("rejects restored debt and new hidden dependencies against predecessor",()=>{
 const before={debt:[],cycles:[],unresolved:[],dynamic:[],unclassified:[]};
 const now={debt:[edge],cycles:["a -> b"],unresolved:["x -> y"],dynamic:["z"],unclassified:["q"]};
 assert.equal(compareRegression(now,before).length,5);
 assert.deepEqual(compareRegression(before,now),[]);
 assert.deepEqual(compareRegression(now,now),[]);
});
