// catalog.mjs를 CommonJS(dist/catalog.cjs)로도 내보낸다.
// Vercel 함수 런타임은 ESM을 require()로 읽지 못하므로(ERR_REQUIRE_ESM) API는 이 파일을 읽고,
// 화면(Vite)은 원본 catalog.mjs를 그대로 읽는다. 값과 로직은 원본 하나다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const root = join(import.meta.dirname, "..");
const source = readFileSync(join(root, "src", "catalog.mjs"), "utf8");

const { outputText, diagnostics } = ts.transpileModule(source, {
  // .mjs 이름이면 TypeScript가 항상 ESM으로 내보내므로 .js 이름으로 알려 준다
  fileName: "catalog.js",
  reportDiagnostics: true,
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2023,
    allowJs: true,
    removeComments: false,
  },
});
if (diagnostics?.length)
  throw new Error(
    diagnostics
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
      .join("\n"),
  );

mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(join(root, "dist", "catalog.cjs"), outputText);
console.log("packages/catalog/dist/catalog.cjs");
