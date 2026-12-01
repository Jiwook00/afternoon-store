// Jest 30은 Node 22에서 ESM 파일을 require하지 못한다(--experimental-vm-modules 없이는 CommonJS로만 실행).
// 테스트에서만 .mjs(@afternoon/catalog)를 CommonJS로 바꿔 읽는다. 배포된 API는 Node의 require(esm)로 원본을 읽는다.
// TypeScript는 .mjs 이름이면 항상 ESM으로 내보내므로 .js 이름으로 변환한다.
import ts from "typescript";

export default {
  /**
   * @param {string} sourceText
   * @param {string} sourcePath
   */
  process(sourceText, sourcePath) {
    const { outputText, sourceMapText } = ts.transpileModule(sourceText, {
      fileName: sourcePath.replace(/\.mjs$/, ".js"),
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2023,
        allowJs: true,
        sourceMap: true,
      },
    });
    return { code: outputText, map: sourceMapText };
  },
};
