import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkArchitecture } from "./architecture.mjs";

function fixture(files, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"orire-architecture-"));
  try {
    fs.writeFileSync(path.join(root,"tsconfig.json"), JSON.stringify({compilerOptions:{module:"esnext",moduleResolution:"bundler",paths:{"@/*":["./src/*"]}},include:["src/**/*.ts"]}));
    for(const [name,content] of Object.entries(files)) {
      const p=path.join(root,"src",name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,content);
    }
    fn(checkArchitecture(root));
  } finally {fs.rmSync(root,{recursive:true,force:true});}
}
test("allows public contracts and inward dependencies",()=>fixture({
 "modules/identity/contracts/index.ts":"export type Actor = {id:string}",
 "modules/occ/domain/rule.ts":"import type {Actor} from '@/modules/identity/contracts'; export type Rule = Actor",
 "modules/occ/application/use.ts":"import type {Rule} from '../domain/rule'; export type Use = Rule",
 "app/page.ts":"import type {Actor} from '@/modules/identity/contracts'; export type Page = Actor"
},v=>assert.deepEqual(v,[])));
test("rejects alias and relative deep imports, reexports and import types",()=>fixture({
 "modules/occ/domain/rule.ts":"export type Rule = string",
 "modules/identity/domain/a.ts":"import type {Rule} from '../../occ/domain/rule'; export type A = Rule",
 "app/a.ts":"export type {Rule} from '@/modules/occ/domain/rule'",
 "app/b.ts":"export type B = import('@/modules/occ/domain/rule').Rule"
},v=>assert.equal(v.filter(x=>x.includes("cross-context/private")).length,3)));
test("rejects outer dependencies, ambient access and dynamic imports",()=>fixture({
 "modules/occ/infrastructure/db.ts":"export const db=1",
 "modules/occ/domain/rule.ts":"import {db} from '../infrastructure/db'; export const run=(p:string)=>import(p); export const x=process.env.X; export {db}"
},v=>{for(const s of ["outer layer","ambient runtime","nonliteral dynamic"])assert.ok(v.some(x=>x.includes(s)),s);}));
test("rejects governed cycles",()=>fixture({
 "modules/occ/domain/a.ts":"export {b} from './b'; export const a=1",
 "modules/occ/domain/b.ts":"export {a} from './a'; export const b=1"
},v=>assert.ok(v.some(x=>x.includes("dependency cycle")))));
test("rejects client access through an intermediate module",()=>fixture({
 "modules/occ/server.ts":"import 'server-only'; export const run=1",
 "app/bridge.ts":"export {run} from '@/composition/occ'",
 "composition/occ.ts":"import 'server-only'; export {run} from '@/modules/occ/server'",
 "app/client.ts":"'use client'; export {run} from './bridge'"
},v=>assert.ok(v.some(x=>x.includes("client reaches")))));

test("allows a client to invoke a Next server action without traversing its implementation",()=>fixture({
 "modules/billing/server.ts":"import 'server-only'; export async function read(){return 1}",
 "composition/billing.ts":"import 'server-only'; import {read} from '@/modules/billing/server'; export {read}",
 "app/actions/usage.ts":"'use server'; import {read} from '@/composition/billing'; export async function usage(){return read()}",
 "app/client.ts":"'use client'; import {usage} from './actions/usage'; export const call=usage"
},v=>assert.deepEqual(v,[])));
test("test framework exception does not permit a production inner-layer dependency",()=>fixture({
 "modules/billing/application/read.test.ts":"import {test} from 'vitest'; export {test}",
 "modules/billing/application/read.ts":"import {test} from 'vitest'; export {test}"
},v=>{assert.equal(v.filter(x=>x.includes("inner layer imports outside")).length,1);assert.ok(v.some(x=>x.includes("application/read.ts")));}));

test("only host composition may import a public server factory",()=>fixture({
 "modules/billing/server.ts":"import 'server-only'; export const create=()=>1",
 "composition/billing.ts":"import 'server-only'; import {create} from '@/modules/billing/server'; export const billing=create()",
 "app/route.ts":"import {create} from '@/modules/billing/server'; export const bypass=create()"
},v=>{assert.equal(v.filter(x=>x.includes("cross-context/private")).length,1);assert.ok(v.some(x=>x.includes("app/route.ts")));}));
test("rejects private composition imports and reverse host dependencies",()=>fixture({
 "modules/billing/domain/rule.ts":"export const rule=1",
 "modules/billing/server.ts":"import 'server-only'; import {x} from '@/composition/other'; export {x}",
 "composition/other.ts":"import 'server-only'; export const x=1",
 "composition/billing.ts":"import 'server-only'; import {rule} from '@/modules/billing/domain/rule'; export {rule}"
},v=>{assert.ok(v.some(x=>x.includes("composition must use public")));assert.ok(v.some(x=>x.includes("module must not import host")));}));

test("rejects unmarked facades and composition files",()=>fixture({
 "modules/billing/server.ts":"export const create=()=>1",
 "composition/billing.ts":"export const x=1"
},v=>assert.equal(v.filter(x=>x.includes("missing server-only marker")).length,2)));
test("rejects shared framework and computed dependencies",()=>fixture({
 "shared/helper.ts":"import React from 'react'; export const load=(p:string)=>import(p); export {React}"
},v=>{assert.ok(v.some(x=>x.includes("shared primitive")));assert.ok(v.some(x=>x.includes("nonliteral dynamic")));}));
