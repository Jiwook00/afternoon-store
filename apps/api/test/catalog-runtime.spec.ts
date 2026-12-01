import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(__dirname, "..", "..", "..");
const api = join(__dirname, "..");

// Vercel 함수 런타임은 ESM 파일을 require()로 읽지 못한다(ERR_REQUIRE_ESM). 로컬 Node 22는 읽어서
// 테스트·로컬 실행은 통과하고 배포에서만 죽는다. require(esm)을 끈 Node로 같은 조건을 만든다.
describe("H1 배포 런타임에서 catalog 읽기", () => {
  it("H1 require(esm) 없이도 API가 @afternoon/catalog를 불러온다", () => {
    execFileSync("npm", ["run", "build", "-w", "@afternoon/catalog"], {
      cwd: root,
      stdio: "pipe",
    });
    const out = execFileSync(
      process.execPath,
      [
        "--no-experimental-require-module",
        "-e",
        `const c = require("@afternoon/catalog");
         process.stdout.write(JSON.stringify({
           quote: c.quote([{ variant: { price: 8500 }, qty: 1 }]),
           products: c.products.length,
         }));`,
      ],
      { cwd: api, encoding: "utf8" },
    );
    expect(JSON.parse(out)).toEqual({
      quote: { subtotal: 8500, fee: 3000, total: 11500 },
      products: 9,
    });
  });
});
