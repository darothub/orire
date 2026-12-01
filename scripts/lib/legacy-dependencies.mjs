import ts from "typescript";
import path from "node:path";

const slash = p => p.split(path.sep).join("/");
const testFile = p => /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
export function owner(p) {
  const moduleMatch = /^src\/modules\/([^/]+)\//.exec(p);
  if (moduleMatch) return moduleMatch[1];
  if (/^src\/composition\//.test(p)) return "composition";
  if (/^src\/shared\//.test(p)) return "shared";
  if (/^src\/lib\/(auth)\//.test(p) || /^src\/app\/api\/auth\//.test(p)) return "identity";
  if (/^src\/lib\/(billing|plan|entitlement)\//.test(p) || /^src\/app\/api\/billing\//.test(p) || /^src\/app\/actions\/(billing|usage)\.ts$/.test(p)) return "billing";
  if (/^src\/app\/api\/occ\/applications\//.test(p) || /^src\/lib\/occ\/applicationSave\./.test(p)) return "applications";
  if (/^src\/app\/api\/occ\/versions\//.test(p) || /^src\/lib\/occ\/versionPatch\./.test(p)) return "documents";
  if (/^src\/lib\/(cv|ingest|tailor)\//.test(p) || /^src\/app\/actions\/(cv|library|facts)\.ts$/.test(p) || /^src\/app\/api\/parse\//.test(p)) return "documents";
  if (/^src\/lib\/occ\//.test(p) || /^src\/app\/api\/occ\//.test(p)) return "occ";
  if (/^src\/lib\/templates\//.test(p)) return "templates";
  if (/^src\/lib\/(export|share)\//.test(p)) return "publishing";
  if (/^src\/lib\/(consent|legal|lifecycle)\//.test(p) || /^src\/app\/actions\/account\.ts$/.test(p)) return "privacy";
  if (/^src\/lib\/(db|config|obs|ratelimit|email|e2e|dev|ai|analytics)\//.test(p)) return "platform";
  if (/^src\/(app|components)\//.test(p) || /^src\/lib\/(store|home|v4)\//.test(p)) return "host";
  return "unclassified";
}
const domains = new Set(["identity","billing","documents","occ","applications","templates","publishing","privacy"]);
export function inventory(root) {
  const config = ts.readConfigFile(path.join(root,"tsconfig.json"),ts.sys.readFile);
  if(config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText,"\n"));
  const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,root);
  if(parsed.errors.length) throw new Error(parsed.errors.map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")).join("\n"));
  const rel=p=>slash(path.relative(root,p));
  const files=parsed.fileNames.filter(p=>rel(p).startsWith("src/")&&!p.endsWith(".d.ts")&&!testFile(p)).sort();
  const cache=ts.createModuleResolutionCache(root,x=>x,parsed.options);
  const edges=new Map(), unresolved=new Set(), dynamic=new Set();
  for(const file of files){
    const from=rel(file), source=ts.createSourceFile(file,ts.sys.readFile(file)??"",ts.ScriptTarget.Latest,true);
    function record(node){
      if(!node||!ts.isStringLiteralLike(node))return;
      const spec=node.text;
      const resolved=ts.resolveModuleName(spec,file,parsed.options,ts.sys,cache).resolvedModule;
      const to=resolved?rel(resolved.resolvedFileName):"";
      if(to.startsWith("src/")&&!to.endsWith(".d.ts")&&!testFile(to)){
        const key=from+" -> "+to;
        edges.set(key,{from,to,fromOwner:owner(from),toOwner:owner(to)});
      } else if(!resolved&&(spec.startsWith("@/")||spec.startsWith("."))&&!/\.(css|svg|png|jpg|webp|woff2?)$/.test(spec)) unresolved.add(from+" -> "+spec);
    }
    function visit(n){
      if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n))record(n.moduleSpecifier);
      else if(ts.isImportEqualsDeclaration(n)&&ts.isExternalModuleReference(n.moduleReference))record(n.moduleReference.expression);
      else if(ts.isImportTypeNode(n)&&ts.isLiteralTypeNode(n.argument))record(n.argument.literal);
      else if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(n.expression)&&n.expression.text==="require"))){
        if(n.arguments.length&&ts.isStringLiteralLike(n.arguments[0]))record(n.arguments[0]);
        else dynamic.add(from);
      }
      ts.forEachChild(n,visit);
    }
    visit(source);
  }
  const all=[...edges.values()].sort((a,b)=>(a.from+" -> "+a.to).localeCompare(b.from+" -> "+b.to));
  const debt=all.filter(e=>domains.has(e.fromOwner)&&domains.has(e.toOwner)&&e.fromOwner!==e.toOwner&&!/^src\/modules\/[^/]+\/contracts\/index\.[jt]sx?$/.test(e.to));
  const adapters=all.filter(e=>e.from.startsWith("src/composition/")&&e.to.startsWith("src/lib/"));
  const counts={};
  for(const f of files){const o=owner(rel(f));counts[o]=(counts[o]??0)+1;}
  return {files:files.length,counts,unclassified:files.map(rel).filter(p=>owner(p)==="unclassified"),cycles:cycleEdges(all),edges:all,debt,adapters,unresolved:[...unresolved].sort(),dynamic:[...dynamic].sort()};
}
export function compareLegacy(current,baseline,exceptions){
  const errors=[];
  const key=e=>e.from+" -> "+e.to;
  const baselineKeys=new Set(baseline.debt.map(key));
  const used=new Set();
  const allowed=new Map();
  for(const e of exceptions){
    if(!e.from||!e.to||!e.owner||!e.reason||!/^R2\.(?:[5-9]|1[0-5])$/.test(e.removeBy)||allowed.has(key(e)))errors.push("Invalid or duplicate exception: "+key(e));
    allowed.set(key(e),e);
  }
  for(const e of current.debt)if(!baselineKeys.has(key(e)))errors.push("New cross-domain legacy dependency: "+key(e));
  for(const e of current.adapters){
    const k=key(e);
    if(!allowed.has(k))errors.push("Unregistered composition adapter dependency: "+k);
    else used.add(k);
  }
  for(const k of allowed.keys())if(!used.has(k))errors.push("Stale exception: "+k);
  return errors.sort();
}

/** Strongly connected components: every internal edge of a cyclic component
 * participates in a cycle, including self-loops. Type-only edges are included. */
export function cycleEdges(edges) {
  const graph=new Map();
  for(const {from,to} of edges){
    if(!graph.has(from))graph.set(from,[]);
    if(!graph.has(to))graph.set(to,[]);
    graph.get(from).push(to);
  }
  const index=new Map(),low=new Map(),stack=[],active=new Set(),components=new Map();
  let next=0,component=0;
  function visit(node){
    index.set(node,next);low.set(node,next++);stack.push(node);active.add(node);
    for(const to of graph.get(node)){
      if(!index.has(to)){visit(to);low.set(node,Math.min(low.get(node),low.get(to)));}
      else if(active.has(to))low.set(node,Math.min(low.get(node),index.get(to)));
    }
    if(low.get(node)===index.get(node)){
      let member;
      do{member=stack.pop();active.delete(member);components.set(member,component);}while(member!==node);
      component++;
    }
  }
  for(const node of graph.keys())if(!index.has(node))visit(node);
  return edges.filter(e=>components.get(e.from)===components.get(e.to)).map(e=>e.from+" -> "+e.to).sort();
}

/** Compare against the immediate trusted predecessor as well as the original
 * ceiling. This prevents removed edges from being restored in later PRs. */
export function compareRegression(current,previous){
  const errors=[];
  const key=e=>e.from+" -> "+e.to;
  for(const [label,now,before] of [
    ["cross-domain dependency",current.debt.map(key),previous.debt.map(key)],
    ["cyclic dependency",current.cycles,previous.cycles],
    ["unresolved internal reference",current.unresolved,previous.unresolved],
    ["nonliteral dynamic dependency",current.dynamic,previous.dynamic],
    ["unclassified source file",current.unclassified,previous.unclassified]
  ]){
    const allowed=new Set(before);
    for(const entry of now)if(!allowed.has(entry))errors.push("New "+label+": "+entry);
  }
  return errors.sort();
}
