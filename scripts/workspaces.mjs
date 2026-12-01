// `npm run <스크립트> --workspaces`는 워크스페이스가 하나도 없으면 실패한다.
// 워크스페이스가 생기기 전(첫 커밋)에도 루트 검사가 돌도록 감싼다.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const script = process.argv[2];
if (!script) {
  console.error("사용법: node scripts/workspaces.mjs <스크립트 이름>");
  process.exit(2);
}

/** @type {unknown} */
const root = JSON.parse(readFileSync("package.json", "utf8"));
const globs =
  typeof root === "object" &&
  root !== null &&
  "workspaces" in root &&
  Array.isArray(root.workspaces)
    ? root.workspaces.filter((glob) => typeof glob === "string")
    : [];
const found = globs.flatMap((glob) => {
  const parent = glob.replace(/\/\*$/, "");
  if (!existsSync(parent)) return [];
  return readdirSync(parent).filter((name) =>
    existsSync(join(parent, name, "package.json")),
  );
});

if (found.length === 0) {
  console.log(`워크스페이스가 아직 없어 '${script}'를 건너뛴다`);
  process.exit(0);
}

const result = spawnSync(
  "npm",
  ["run", script, "--workspaces", "--if-present"],
  {
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);
process.exit(result.status ?? 1);
