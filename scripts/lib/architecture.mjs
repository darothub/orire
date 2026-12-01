import ts from "typescript";
import path from "node:path";

export const contexts = ["identity","billing","documents","occ","applications","templates","publishing","privacy"];
const slash = p => p.split(path.sep).join("/");
const moduleInfo = p => {
  const m = /^src\/modules\/([^/]+)\/(.+)$/.exec(p);
  return m ? { context: m[1], part: m[2], layer: m[2].split("/")[0] } : null;
};
const contract = m => m && /^contracts\/index\.tsx?$/.test(m.part);
const facade = m => m && /^server\.tsx?$/.test(m.part);
export function checkArchitecture(root, configFile = "tsconfig.json") {
  const config = ts.readConfigFile(path.join(root, configFile), ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  if (parsed.errors.length) throw new Error(parsed.errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n"));
  const violations = new Set(), edges = new Map(), clientRoots = new Set(), serverRoots = new Set();
  const actionRoots = new Set();
  const relative = p => slash(path.relative(root,p));
  const cache = ts.createModuleResolutionCache(root, x => x, parsed.options);
  const add = (from, message) => violations.add(from + ": " + message);
  const files = parsed.fileNames.filter(f => /^src\//.test(relative(f)) && /\.[cm]?[jt]sx?$/.test(f) && !f.endsWith(".d.ts"));
  for (const file of files) {
    const from = relative(file), a = moduleInfo(from), source = ts.createSourceFile(file, ts.sys.readFile(file) ?? "", ts.ScriptTarget.Latest, true);
    const imports = [];
    const governed = Boolean(a || from.startsWith("src/composition/") || from.startsWith("src/shared/"));
    if (a && !contexts.includes(a.context)) add(from,"unknown context "+a.context);
    if (source.statements.some(s => ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === "use client")) clientRoots.add(from);
    if (from.startsWith("src/app/") && source.statements.some(s => ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === "use server")) actionRoots.add(from);
    function collect(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) imports.push(node.moduleSpecifier);
      } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        if (node.moduleReference.expression) imports.push(node.moduleReference.expression);
      } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
        imports.push(node.argument.literal);
      } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        if (node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) imports.push(node.arguments[0]);
        else if (governed) add(from,"nonliteral dynamic dependency");
      }
      if (a && ["domain","contracts","application","agents"].includes(a.layer) && ts.isIdentifier(node) && ["process","globalThis"].includes(node.text)) add(from,"ambient runtime access in inner layer: "+node.text);
      ts.forEachChild(node,collect);
    }
    collect(source);
    if ((facade(a) || from.startsWith("src/composition/")) && !imports.some(n=>ts.isStringLiteralLike(n)&&n.text==="server-only")) add(from,"missing server-only marker");
    for (const node of imports) {
      if (!ts.isStringLiteralLike(node)) continue;
      const spec = node.text;
      if (spec === "server-only") serverRoots.add(from);
      const resolved = ts.resolveModuleName(spec,file,parsed.options,ts.sys,cache).resolvedModule;
      const to = resolved ? relative(resolved.resolvedFileName) : "";
      const b = moduleInfo(to);
      if (to.startsWith("src/")) { if (!edges.has(from)) edges.set(from,new Set()); edges.get(from).add(to); }
      if (a && ["domain","contracts","application","agents"].includes(a.layer)) {
        if (!b && !to.startsWith("src/shared/") && !(spec === "vitest" && /\.test\.tsx?$/.test(from))) add(from,"inner layer imports outside domain/shared: "+spec);
        if (b && b.context === a.context && !["domain","contracts",...(a.layer==="application"||a.layer==="agents"?["application","agents"]:[])].includes(b.layer)) add(from,"inner layer imports outer layer: "+spec);
        if (b && b.context === a.context && a.layer==="contracts" && b.layer!=="contracts") add(from,"contract imports implementation: "+spec);
      }
      if (from.startsWith("src/composition/") && b && !contract(b) && !facade(b)) add(from,"composition must use public module entry: "+spec);
      if (a && to.startsWith("src/composition/")) add(from,"module must not import host composition: "+spec);
      if (b && (!a || a.context !== b.context)) {
        if (!contract(b) && !(facade(b) && !a && from.startsWith("src/composition/"))) add(from,"cross-context/private import: "+spec);
      }
      if (from.startsWith("src/shared/") && (b || (to && to.startsWith("src/") && !to.startsWith("src/shared/")) || /^(next|react|react-dom|zustand|@prisma\/client|stripe|server-only)(\/|$)/.test(spec))) add(from,"shared primitive depends on application: "+spec);
      if (governed && (spec.startsWith("@/") || spec.startsWith(".")) && !resolved) add(from,"unresolved internal import: "+spec);
    }
  }
  // Reject cycles involving at least one newly governed module, not legacy-only cycles.
  const seen=new Set(), active=new Set(), stack=[];
  function visit(n) {
    if (active.has(n)) { const cycle=stack.slice(stack.indexOf(n)); if(cycle.some(moduleInfo)) add(n,"dependency cycle: "+[...cycle,n].join(" -> ")); return; }
    if(seen.has(n))return;
    seen.add(n);active.add(n);stack.push(n);
    for(const next of edges.get(n)??[])visit(next);
    stack.pop();active.delete(n);
  }
  for(const n of edges.keys())visit(n);
  for(const start of clientRoots) {
    const visited=new Set();
    function walk(n) {
      if(visited.has(n))return;visited.add(n);
      // Next.js compiles module-level server actions into client RPC references.
      // Their implementation is not part of the browser graph.
      if(actionRoots.has(n))return;
      const m=moduleInfo(n);
      if((m && !contract(m)) || (n.startsWith("src/composition/")) || (serverRoots.has(n) && m)) {add(start,"client reaches server/private module: "+n);return;}
      for(const next of edges.get(n)??[])walk(next);
    }
    walk(start);
  }
  return [...violations].sort();
}
