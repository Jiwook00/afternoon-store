import { randomUUID } from "node:crypto";
import { merchDefaults } from "@afternoon/catalog";
import { adminCall, openAdmin, type AdminClient } from "./support/admin";
import { randomIp, shopClient, startApp, type TestApp } from "./support/app";

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

interface MerchView {
  sets: { id: string; title: string; line: string; items: string[] }[];
  pairs: Record<string, string[]>;
  blurbs: Record<string, string>;
  badges: Record<string, string>;
  order: string[];
  edits: { kind: string; key: string; by: string }[];
}

interface LogRow {
  kind: string;
  key: string;
  action: string;
  by: string;
  at: string;
}

type Change = { kind: string; key: string; value: unknown };

const merchOf = async (session: string) =>
  (await shopClient(t.app, session).get("merch").expect(200)).body as MerchView;
const save = (md: AdminClient, changes: Change[]) =>
  md.post("merch", { changes });
const reset = (md: AdminClient, body: object) => md.post("merch/reset", body);
const blurb = (key: string, value: unknown): Change => ({
  kind: "blurbs",
  key,
  value,
});
const badge = (key: string, value: unknown): Change => ({
  kind: "badges",
  key,
  value,
});

const PRODUCT_IDS = merchDefaults.order;
const DEFAULT_JAM_BLURB = "과육을 살려 졸인 딸기 프리저브";
const DEFAULT_CAKE_BLURB = "르 블랑 버터로 구운 촘촘한 파운드";

/** 문구·배지·연결 상품·진열 순서 네 가지를 한 번에 저장한 MD */
async function mdWithFourEdits() {
  const md = await openAdmin(t.app, "MD");
  const res = await save(md, [
    blurb("jam", "  새 한 줄 소개  "),
    badge("jam", "한정"),
    { kind: "pairs", key: "matcha-financier", value: ["jam", "tea"] },
    { kind: "order", key: "all", value: ["jam", "tea"] },
  ]);
  expect(res.status).toBe(201);
  return md;
}

describe("E 권한", () => {
  it("E 비로그인 저장은 401", async () => {
    await adminCall(t.app, "post", "merch", {
      session: randomUUID(),
      ip: randomIp(),
      body: { changes: [blurb("jam", "x")] },
    }).expect(401);
  });

  it("E CS 저장은 403", async () => {
    const cs = await openAdmin(t.app, "CS");
    await save(cs, [blurb("jam", "x")]).expect(403);
    expect((await merchOf(cs.session)).blurbs["jam"]).toBe(DEFAULT_JAM_BLURB);
  });

  it("E CS 되돌리기는 403", async () => {
    const cs = await openAdmin(t.app, "CS");
    await reset(cs, { all: true }).expect(403);
  });

  it("E x-admin-demo 헤더 없는 POST는 403", async () => {
    const md = await openAdmin(t.app, "MD");
    await adminCall(t.app, "post", "merch/reset", {
      session: md.session,
      ip: md.ip,
      cookie: md.cookie,
      demo: false,
      body: { all: true },
    }).expect(403);
  });
});

describe("E 저장 반영", () => {
  it("E MD 저장은 201이고 저장한 행 수를 돌려준다", async () => {
    const md = await openAdmin(t.app, "MD");
    const res = await save(md, [blurb("jam", "새 소개"), badge("jam", "한정")]);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ saved: 2 });
  });

  it("E 문구 앞뒤 공백을 정리해 저장한다", async () => {
    const md = await mdWithFourEdits();
    expect((await merchOf(md.session)).blurbs["jam"]).toBe("새 한 줄 소개");
  });

  it("E 배지가 상점 편성에 반영된다", async () => {
    const md = await mdWithFourEdits();
    expect((await merchOf(md.session)).badges["jam"]).toBe("한정");
  });

  it("E 연결 상품이 순서대로 반영된다", async () => {
    const md = await mdWithFourEdits();
    expect((await merchOf(md.session)).pairs["matcha-financier"]).toEqual([
      "jam",
      "tea",
    ]);
  });

  it("E 진열 순서는 정한 앞부분 뒤에 나머지를 기본 순서로 붙인다", async () => {
    const md = await mdWithFourEdits();
    expect((await merchOf(md.session)).order.slice(0, 3)).toEqual([
      "jam",
      "tea",
      "matcha-financier",
    ]);
  });

  it("E 진열 순서는 상품 9개를 모두 유지한다", async () => {
    const md = await mdWithFourEdits();
    const { order } = await merchOf(md.session);
    expect(order).toHaveLength(9);
    expect(new Set(order).size).toBe(9);
  });

  it("E 저장한 편성은 edits 4건으로 나온다(저장한 계정 표시)", async () => {
    const md = await mdWithFourEdits();
    const { edits } = await merchOf(md.session);
    expect(edits).toHaveLength(4);
    expect(edits.every((e) => e.by === "MD")).toBe(true);
  });

  it("E 다른 체험 공간은 기본값 그대로", async () => {
    const md = await mdWithFourEdits();
    const other = await merchOf(randomUUID());
    expect(other.blurbs["jam"]).toBe(DEFAULT_JAM_BLURB);
    expect(other.edits).toHaveLength(0);
    expect(md.session).not.toBe("");
  });
});

describe("E 검증 거절", () => {
  async function rejected(changes: unknown) {
    const md = await openAdmin(t.app, "MD");
    await md.post("merch", { changes }).expect(400);
    expect((await merchOf(md.session)).edits).toHaveLength(0);
  }

  it("E 자기 자신을 연결 상품으로 고르면 400", () =>
    rejected([{ kind: "pairs", key: "jam", value: ["jam"] }]));

  it("E 연결 상품이 4개면 400", () =>
    rejected([
      {
        kind: "pairs",
        key: "jam",
        value: ["tea", "cake", "butter", "matcha-baum"],
      },
    ]));

  it("E 없는 SKU가 든 세트는 400", () =>
    rejected([
      {
        kind: "sets",
        key: "all",
        value: [
          { id: "a", title: "t", line: "l", items: ["jam/small", "nope/x"] },
        ],
      },
    ]));

  it("E 세트에 상품이 1개면 400", () =>
    rejected([
      {
        kind: "sets",
        key: "all",
        value: [{ id: "a", title: "t", line: "l", items: ["jam/small"] }],
      },
    ]));

  it("E 없는 배지는 400", () => rejected([badge("jam", "세일")]));

  it("E 51자 문구는 400", () => rejected([blurb("jam", "가".repeat(51))]));

  it("E 빈 문구는 400", () => rejected([blurb("jam", "  ")]));

  it("E 같은 행을 두 번 담으면 400", () =>
    rejected([blurb("jam", "a"), blurb("jam", "b")]));

  it("E 빈 changes와 24개를 넘는 changes는 400", async () => {
    await rejected([]);
    // 서로 다른 유효한 행 25개: 한도만 넘는다
    const rows: Change[] = PRODUCT_IDS.flatMap((id) => [
      blurb(id, "문구 " + id),
      badge(id, "한정"),
      { kind: "pairs", key: id, value: [] },
    ]).slice(0, 25);
    expect(rows).toHaveLength(25);
    await rejected(rows);
    await save(await openAdmin(t.app, "MD"), rows.slice(0, 24)).expect(201);
    await rejected("jam");
  });

  it("E 알 수 없는 kind는 400", () =>
    rejected([{ kind: "prices", key: "jam", value: 1 }]));

  it("E 일부만 유효한 요청은 하나도 저장되지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [
      blurb("cake", "저장되면 안 됨"),
      badge("cake", "세일"),
    ]).expect(400);
    const merch = await merchOf(md.session);
    expect(merch.blurbs["cake"]).toBe(DEFAULT_CAKE_BLURB);
    expect(merch.edits).toHaveLength(0);
    const log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(log).toHaveLength(0);
  });
});

describe("E 기본값 규칙", () => {
  it("E 기본값과 같아진 편성은 행을 지운다", async () => {
    const md = await mdWithFourEdits();
    await save(md, [blurb("jam", DEFAULT_JAM_BLURB), badge("jam", "")]).expect(
      201,
    );
    const { edits } = await merchOf(md.session);
    expect(edits).toHaveLength(2);
    expect(edits.map((e) => e.kind).sort()).toEqual(["order", "pairs"]);
  });

  it("E 기본 배지를 지우면 상점에서 배지가 빠진다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [badge("tea-gift", "")]).expect(201);
    const { badges } = await merchOf(md.session);
    expect("tea-gift" in badges).toBe(false);
    expect(badges["butter-cookie"]).toBe("선물 추천");
  });

  it("E 기본 배지를 지운 편성은 행으로 남는다(edits)", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [badge("tea-gift", "")]).expect(201);
    const { edits } = await merchOf(md.session);
    expect(edits.some((e) => e.kind === "badges" && e.key === "tea-gift")).toBe(
      true,
    );
  });
});

describe("E 되돌리기", () => {
  it("E 일부만 되돌린다", async () => {
    const md = await mdWithFourEdits();
    const res = await reset(md, { targets: [{ kind: "blurbs", key: "jam" }] });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reset: 1 });
    const merch = await merchOf(md.session);
    expect(merch.blurbs["jam"]).toBe(DEFAULT_JAM_BLURB);
    expect(merch.badges["jam"]).toBe("한정");
  });

  it("E 지운 기본 배지를 되돌리면 기본 배지가 돌아온다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [badge("tea-gift", "")]).expect(201);
    await reset(md, { targets: [{ kind: "badges", key: "tea-gift" }] }).expect(
      201,
    );
    expect((await merchOf(md.session)).badges["tea-gift"]).toBe("선물 추천");
  });

  it("E 빈 되돌리기 대상은 400", async () => {
    const md = await openAdmin(t.app, "MD");
    await reset(md, { targets: [] }).expect(400);
    await reset(md, {}).expect(400);
    await reset(md, {
      targets: Array.from({ length: 25 }, () => ({
        kind: "blurbs",
        key: "jam",
      })),
    }).expect(400);
  });

  it("E 잘못된 kind를 되돌리려 하면 400", async () => {
    const md = await openAdmin(t.app, "MD");
    await reset(md, { targets: [{ kind: "prices", key: "jam" }] }).expect(400);
    await reset(md, { targets: [{ kind: "blurbs", key: 1 }] }).expect(400);
    await reset(md, { targets: [null] }).expect(400);
  });

  it("E 전체 되돌리기는 201", async () => {
    const md = await mdWithFourEdits();
    const res = await reset(md, { all: true });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reset: 4 });
  });

  it("E 전체 되돌린 뒤 edits는 0", async () => {
    const md = await mdWithFourEdits();
    await reset(md, { all: true }).expect(201);
    expect((await merchOf(md.session)).edits).toHaveLength(0);
  });

  it("E 진열 순서가 기본값으로 돌아온다", async () => {
    const md = await mdWithFourEdits();
    await reset(md, { all: true }).expect(201);
    expect((await merchOf(md.session)).order).toEqual(merchDefaults.order);
  });

  it("E 다른 체험 공간의 편성은 건드리지 않는다", async () => {
    const a = await mdWithFourEdits();
    const b = await openAdmin(t.app, "MD");
    await save(b, [blurb("jam", "내 체험 공간 문구")]).expect(201);
    await reset(a, { all: true }).expect(201);
    expect((await merchOf(b.session)).blurbs["jam"]).toBe("내 체험 공간 문구");
    expect((await merchOf(a.session)).blurbs["jam"]).toBe(DEFAULT_JAM_BLURB);
  });
});

describe("E 범위·기록", () => {
  it("E 다른 체험 공간 헤더로는 저장할 수 없다(401)", async () => {
    const md = await openAdmin(t.app, "MD");
    await adminCall(t.app, "post", "merch", {
      session: randomUUID(),
      ip: md.ip,
      cookie: md.cookie,
      body: { changes: [blurb("jam", "x")] },
    }).expect(401);
  });

  it("E 변경 기록은 최근 8줄까지", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(
      md,
      ["jam", "cake", "tea", "butter", "matcha-baum", "tea-gift"].map((key) =>
        blurb(key, "문구 " + key),
      ),
    ).expect(201);
    await save(md, [badge("jam", "한정"), badge("cake", "신상품")]).expect(201);
    await save(md, [badge("tea", "한정")]).expect(201);
    const log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(log).toHaveLength(8);
  });

  it("E 가장 최근 기록은 저장이고 계정이 남는다. 되돌리기는 reset으로 남는다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [blurb("jam", "문구")]).expect(201);
    let log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(log[0]).toMatchObject({
      kind: "blurbs",
      key: "jam",
      action: "save",
      by: "MD",
    });
    await reset(md, { all: true }).expect(201);
    log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(log[0]).toMatchObject({ action: "reset", by: "MD" });
  });

  it("E CS는 변경 기록을 열람할 수 없다(403)", async () => {
    const cs = await openAdmin(t.app, "CS");
    await cs.get("merch/log").expect(403);
  });
});

interface HomeView extends MerchView {
  banner: { title: string; line: string; image: string; link: string } | null;
  layout: string[];
}
const homeOf = async (session: string) =>
  (await shopClient(t.app, session).get("merch").expect(200)).body as HomeView;
const BANNER = {
  title: "  버터를 바르는 오후  ",
  line: "르 블랑 발효 버터를 파운드에 얇게",
  image: "brand-le-blanc",
  link: "butter",
};
const banner = (value: unknown): Change => ({
  kind: "banner",
  key: "all",
  value,
});
const layout = (value: unknown): Change => ({
  kind: "layout",
  key: "all",
  value,
});
const DEFAULT_LAYOUT = ["sets", "brands", "gift", "all"];

describe("F14 홈 편성 저장 계약", () => {
  it("F14 편성값이 없는 체험은 배너 없음(첫 한 상을 따름)과 기본 영역 순서", async () => {
    const view = await homeOf(randomUUID());
    expect(view.banner).toBeNull();
    expect(view.layout).toEqual(DEFAULT_LAYOUT);
  });

  it("F14 배너 문구·준비된 이미지·연결 상품을 정리해 저장한다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [banner(BANNER)]).expect(201);
    expect((await homeOf(md.session)).banner).toEqual({
      ...BANNER,
      title: "버터를 바르는 오후",
    });
  });

  it("F14 배너 연결은 '오늘의 오후 한 상' 목록도 고를 수 있다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [banner({ ...BANNER, link: "sets" })]).expect(201);
    expect((await homeOf(md.session)).banner?.link).toBe("sets");
  });

  it("F14 준비되지 않은 이미지, 없는 상품, 빈 문구, 31자 제목의 배너는 400", async () => {
    const md = await openAdmin(t.app, "MD");
    for (const value of [
      { ...BANNER, image: "https://example.com/a.jpg" },
      { ...BANNER, image: "/img/products/tea.jpg" },
      { ...BANNER, link: "no-such-product" },
      { ...BANNER, title: "  " },
      { ...BANNER, title: "가".repeat(31) },
      { ...BANNER, line: "가".repeat(61) },
      "말차와 얼 그레이",
    ])
      await save(md, [banner(value)]).expect(400);
    await save(md, [{ kind: "banner", key: "jam", value: BANNER }]).expect(400);
    expect((await homeOf(md.session)).edits).toHaveLength(0);
  });

  it("F14 영역 순서는 고른 앞부분 뒤에 나머지를 기본 순서로 붙인다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [layout(["brands", "nope", "brands"])]).expect(201);
    expect((await homeOf(md.session)).layout).toEqual([
      "brands",
      "sets",
      "gift",
      "all",
    ]);
  });

  it("F14 배너·한 상·영역 순서·진열 순서를 한 번에 저장하고 하나라도 틀리면 아무것도 저장하지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    const sets = merchDefaults.sets.map((set, i) =>
      i === 0
        ? { ...set, items: ["tea/ten", "matcha-financier/box4", "jam/small"] }
        : set,
    );
    await save(md, [
      banner(BANNER),
      { kind: "sets", key: "all", value: sets },
      layout(["all", "sets"]),
      banner({ ...BANNER, image: "nope" }),
    ]).expect(400);
    expect((await homeOf(md.session)).edits).toHaveLength(0);

    await save(md, [
      banner(BANNER),
      { kind: "sets", key: "all", value: sets },
      layout(["all", "sets"]),
    ]).expect(201);
    const view = await homeOf(md.session);
    expect(view.sets[0]?.items).toEqual([
      "tea/ten",
      "matcha-financier/box4",
      "jam/small",
    ]);
    expect(view.layout).toEqual(["all", "sets", "brands", "gift"]);
    expect(view.edits.map((e) => e.kind).sort()).toEqual([
      "banner",
      "layout",
      "sets",
    ]);
  });

  it("F14 기본 영역 순서로 저장하면 행을 지운다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [layout(["brands"])]).expect(201);
    await save(md, [layout(DEFAULT_LAYOUT)]).expect(201);
    expect((await homeOf(md.session)).edits).toHaveLength(0);
  });

  it("F14 배너와 영역 순서를 따로 되돌린다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [banner(BANNER), layout(["brands"])]).expect(201);
    await reset(md, { targets: [{ kind: "banner", key: "all" }] }).expect(201);
    let view = await homeOf(md.session);
    expect(view.banner).toBeNull();
    expect(view.layout[0]).toBe("brands");
    await reset(md, { targets: [{ kind: "layout", key: "all" }] }).expect(201);
    view = await homeOf(md.session);
    expect(view.layout).toEqual(DEFAULT_LAYOUT);
    const log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(log.slice(0, 2).map((l) => `${l.kind}:${l.action}`)).toEqual([
      "layout:reset",
      "banner:reset",
    ]);
  });

  it("F14 이전 형식의 배너·영역 순서 행은 건너뛰고 기본 배치를 쓴다", async () => {
    const session = randomUUID();
    await t.pool.query(
      `INSERT INTO shop_merch(session,kind,key,value,updated_by) VALUES
       ($1,'banner','all',$2,'MD'),($1,'layout','all',$3,'MD')`,
      [
        session,
        JSON.stringify({ title: "옛 배너", image: "/img/home/hero.jpg" }),
        JSON.stringify("brands"),
      ],
    );
    const view = await homeOf(session);
    expect(view.banner).toBeNull();
    expect(view.layout).toEqual(DEFAULT_LAYOUT);
    expect(view.edits).toHaveLength(0);
  });

  it("F14 다른 체험 공간의 홈 편성은 기본값 그대로", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [banner(BANNER), layout(["brands"])]).expect(201);
    const other = await homeOf(randomUUID());
    expect(other.banner).toBeNull();
    expect(other.layout).toEqual(DEFAULT_LAYOUT);
  });
});

interface DetailView extends MerchView {
  detail: Record<string, string[]>;
}
const detailOf = async (session: string) =>
  (await shopClient(t.app, session).get("merch").expect(200))
    .body as DetailView;
const detail = (key: string, value: unknown): Change => ({
  kind: "detail",
  key,
  value,
});
const DEFAULT_DETAIL = ["pairs", "story"];

describe("F15 상품 상세 편성 저장 계약", () => {
  it("F15 편성값이 없는 체험은 모든 상품이 기본 배치(연결 상품 → 브랜드 이야기)", async () => {
    const view = await detailOf(randomUUID());
    expect(Object.keys(view.detail).sort()).toEqual([...PRODUCT_IDS].sort());
    for (const id of PRODUCT_IDS)
      expect(view.detail[id]).toEqual(DEFAULT_DETAIL);
  });

  it("F15 순서를 바꾸거나 영역을 숨기면 저장한 상품에만 반영된다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [
      detail("butter", ["story", "pairs"]),
      detail("jam", ["pairs"]),
    ]).expect(201);
    const view = await detailOf(md.session);
    expect(view.detail["butter"]).toEqual(["story", "pairs"]);
    expect(view.detail["jam"]).toEqual(["pairs"]);
    expect(view.detail["cake"]).toEqual(DEFAULT_DETAIL);
  });

  it("F15 두 영역을 모두 숨길 수 있다(빈 배열)", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [detail("tea", [])]).expect(201);
    expect((await detailOf(md.session)).detail["tea"]).toEqual([]);
  });

  it("F15 모르는 영역, 중복, 배열이 아닌 값, 없는 상품, 구매 영역은 400", async () => {
    const md = await openAdmin(t.app, "MD");
    for (const change of [
      detail("butter", ["story", "nope"]),
      detail("butter", ["story", "story"]),
      detail("butter", "story"),
      detail("butter", ["buy", "pairs", "story"]),
      detail("nope", DEFAULT_DETAIL),
      detail("all", DEFAULT_DETAIL),
    ])
      await save(md, [change]).expect(400);
    expect((await detailOf(md.session)).edits).toHaveLength(0);
  });

  it("F15 기본 배치로 저장하면 행을 지운다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [detail("butter", ["story"])]).expect(201);
    await save(md, [detail("butter", DEFAULT_DETAIL)]).expect(201);
    expect((await detailOf(md.session)).edits).toHaveLength(0);
  });

  it("F15 연결 상품과 배치를 한 번에 저장하고 하나라도 틀리면 아무것도 저장하지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [
      { kind: "pairs", key: "butter", value: ["jam"] },
      detail("butter", ["story", "pairs"]),
      detail("butter-cookie", ["nope"]),
    ]).expect(400);
    let view = await detailOf(md.session);
    expect(view.edits).toHaveLength(0);
    await save(md, [
      { kind: "pairs", key: "butter", value: ["jam"] },
      detail("butter", ["story", "pairs"]),
    ]).expect(201);
    view = await detailOf(md.session);
    expect(view.pairs["butter"]).toEqual(["jam"]);
    expect(view.detail["butter"]).toEqual(["story", "pairs"]);
  });

  it("F15 ‘이 상품 배치 되돌리기’는 그 상품의 배치·연결 상품만 기본값으로 돌린다", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [
      detail("butter", ["story"]),
      { kind: "pairs", key: "butter", value: ["jam"] },
      detail("jam", ["story", "pairs"]),
      blurb("butter", "버터 새 소개"),
    ]).expect(201);
    await reset(md, {
      targets: [
        { kind: "detail", key: "butter" },
        { kind: "pairs", key: "butter" },
      ],
    }).expect(201);
    const view = await detailOf(md.session);
    expect(view.detail["butter"]).toEqual(DEFAULT_DETAIL);
    expect(view.pairs["butter"]).toEqual(merchDefaults.pairs["butter"]);
    expect(view.detail["jam"]).toEqual(["story", "pairs"]);
    expect(view.blurbs["butter"]).toBe("버터 새 소개");
    const log = (await md.get("merch/log").expect(200)).body as LogRow[];
    expect(
      log
        .slice(0, 2)
        .map((l) => `${l.kind}/${l.key}:${l.action}`)
        .sort(),
    ).toEqual(["detail/butter:reset", "pairs/butter:reset"]);
  });

  it("F15 이전 형식의 배치 행은 건너뛰고 기본 배치를 쓴다", async () => {
    const session = randomUUID();
    await t.pool.query(
      `INSERT INTO shop_merch(session,kind,key,value,updated_by) VALUES
       ($1,'detail','butter',$2,'MD'),($1,'detail','jam',$3,'MD')`,
      [session, JSON.stringify({ order: ["story"] }), JSON.stringify(["buy"])],
    );
    const view = await detailOf(session);
    expect(view.detail["butter"]).toEqual(DEFAULT_DETAIL);
    expect(view.detail["jam"]).toEqual(DEFAULT_DETAIL);
    expect(view.edits).toHaveLength(0);
  });

  it("F15 다른 체험 공간의 상품 상세 배치는 기본값 그대로", async () => {
    const md = await openAdmin(t.app, "MD");
    await save(md, [detail("butter", ["story"])]).expect(201);
    expect((await detailOf(randomUUID())).detail["butter"]).toEqual(
      DEFAULT_DETAIL,
    );
  });
});
