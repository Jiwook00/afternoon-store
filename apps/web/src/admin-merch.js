// MD 홈 편성 화면(F14). 저장하면 열려 있는 상점에 바로 보인다.
// - 편성(배너, 오후 한 상, 홈 영역 순서, 한 줄 소개, 배지, 진열 순서)만 바꾼다. 연결 상품은 상품 상세 편성(admin-detail.js)에서 고른다. 가격·옵션·재고는 다루지 않는다.
// - 검증은 catalog.cleanMerch 하나를 서버와 같이 쓴다. 서버가 거절하는 값은 여기서도 저장 버튼 전에 막힌다.
// - 순서·고르기는 버튼과 체크만 쓴다(드래그 없음, 모바일에서도 같은 조작).
// - 미리보기는 실제 상점 홈(/?preview)을 iframe으로 띄우고 저장 전 초안을 postMessage로 넘긴다.
//   상점과 같은 shop.js가 그리므로 미리보기와 저장 뒤 상점이 같은 마크업이다. 상점 탭에는 저장 전까지 아무것도 가지 않는다.
import {
  art,
  badgeOptions,
  bannerImages,
  bannerOf,
  brands,
  cleanMerch,
  homeSections,
  products,
} from "@afternoon/catalog";
import { currentSession } from "./session.js";

const money = (value) => value.toLocaleString("ko-KR") + "원";
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
// 아래 export에는 JSDoc 타입을 붙인다. 이 파일은 아직 검사하지 않지만(결정 009), 가져다 쓰는 상품 상세 편성은 검사한다
/** @typedef {import("@afternoon/catalog").Merch} Merch */
/** @typedef {import("@afternoon/catalog").Product} Product */
/** @typedef {Node | string | null | undefined | false} Kid */
/** @type {<T>(value: T) => T} */
export const clone = (value) => structuredClone(value);
/** @type {(a: unknown, b: unknown) => boolean} */
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const productById = new Map(products.map((p) => [p.id, p]));
const brandById = new Map(brands.map((b) => [b.id, b]));
const skus = products.flatMap((product) =>
  product.variants.map((variant) => ({
    key: product.id + "/" + variant.id,
    product,
    variant,
  })),
);
const skuByKey = new Map(skus.map((s) => [s.key, s]));
const skuName = (s) =>
  s.product.name +
  (s.product.variants.length > 1 ? " · " + s.variant.label : "");
const skuLabel = (key) =>
  skuByKey.has(key) ? skuName(skuByKey.get(key)) : key;
/** @type {(id: string) => string} */
export const productName = (id) => productById.get(id)?.name ?? id;
const badgeName = (value) => value || "없음";

/**
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {...(Kid | Kid[])} kids
 * @returns {HTMLElement}
 */
export function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === undefined || value === null) continue;
    if (name === "class") node.className = value;
    else if (name === "html") node.innerHTML = value;
    else if (name.startsWith("on")) node[name] = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(
    ...kids
      .flat()
      .filter((kid) => kid !== undefined && kid !== null && kid !== false),
  );
  return node;
}

// ── 상점 카드 미리보기: shop.js의 card()와 같은 마크업, 같은 스타일(shop-cards.css) ──
/**
 * @param {Product} p
 * @returns {string}
 */
export function priceLabel(p) {
  const prices = p.variants.map((v) => v.price);
  return money(Math.min(...prices)) + (new Set(prices).size > 1 ? "~" : "");
}
function cardHtml(p, draft) {
  const b = brandById.get(p.brand);
  const badge = draft.badges[p.id];
  const meta = [
    p.temp === "냉장" ? '<span class="cold">냉장</span>' : "상온",
    p.gift ? "선물 가능" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<div class="card">${art(p)}<span class="cardBrand">${b.name}${badge ? `<span class="badge">${esc(badge)}</span>` : ""}</span><h3>${p.name}</h3><p class="blurb">${esc(draft.blurbs[p.id])}</p><span class="price">${priceLabel(p)}</span><span class="meta">${meta}</span></div>`;
}

// ── 상태 ─────────────────────────────────────────────────────────────────
let saved; // 서버에 저장된(또는 기본) 편성
let draft; // 편집 중인 편성. 저장 전까지 서버에 가지 않는다
let logs = [];
let edits = new Set(); // 기본값과 다르게 저장된 행: "kind/key"
let tab = "banner";
let selected = "matcha-financier";
let notice = ""; // 마지막 저장 결과
let savedLines = []; // 마지막으로 저장한 변경 요약
let saving = false;
let onPreviewMessage;
let confirmReset = false;
const openDetails = new Set();
// 미리보기 창에 보낼 편성. 배지 ""(기본 배지를 뗌)는 상점이 읽는 형태(키 없음)로 바꾼다
/** @type {(m: Merch) => Merch} */
export const shopMerch = (m) => ({
  ...clone(m),
  badges: Object.fromEntries(
    Object.entries(m.badges).filter(([, badge]) => badge),
  ),
});

const sectionName = new Map(homeSections.map((s) => [s.id, s.label]));
const imageName = (id) => bannerImages.find((i) => i.id === id)?.label ?? id;
const linkName = (link) =>
  link === "sets" ? "오늘의 오후 한 상" : productName(link);
// 탭별로 미리보기를 옮길 상점 홈 위치
const anchors = {
  banner: "",
  sets: "#sets",
  layout: "[data-home]",
  products: '[data-home="all"]',
};

/** @type {(m: Merch) => Merch} */
export const pick = (m) => ({
  banner: m.banner ? clone(m.banner) : null,
  layout: clone(m.layout),
  sets: clone(m.sets),
  order: clone(m.order),
  pairs: clone(m.pairs),
  detail: clone(m.detail),
  blurbs: clone(m.blurbs),
  badges: Object.fromEntries(products.map((p) => [p.id, m.badges[p.id] ?? ""])),
});

/** @returns {Promise<Merch & { edits: { kind: string, key: string }[] }>} */
export async function readMerch() {
  const response = await fetch("/api/shop/merch", {
    cache: "no-store",
    headers: { "x-shop-session": currentSession() },
  });
  if (!response.ok) throw new Error("편성을 불러오지 못했습니다.");
  return response.json();
}

// 저장할 행과 사람이 읽을 변경 요약을 함께 만든다.
function changes() {
  const rows = [];
  const add = (kind, key, value, ...lines) =>
    rows.push({ kind, key, value, lines });
  if (!same(draft.banner, saved.banner)) {
    const before = bannerOf(saved);
    const after = bannerOf(draft);
    const lines = [];
    if (before.title !== after.title)
      lines.push(`배너 제목: "${before.title}" → "${after.title}"`);
    if (before.line !== after.line)
      lines.push(`배너 소개: "${before.line}" → "${after.line}"`);
    if (before.image !== after.image)
      lines.push(
        `배너 사진: ${imageName(before.image)} → ${imageName(after.image)}`,
      );
    if (before.link !== after.link)
      lines.push(
        `배너 연결: ${linkName(before.link)} → ${linkName(after.link)}`,
      );
    if (!lines.length)
      lines.push("배너: 첫 번째 한 상을 따르던 배너를 따로 편성");
    add("banner", "all", draft.banner, ...lines);
  }
  if (!same(draft.sets, saved.sets)) {
    const lines = [];
    const before = new Map(saved.sets.map((s) => [s.id, s]));
    if (
      !same(
        draft.sets.map((s) => s.id),
        saved.sets.map((s) => s.id),
      )
    )
      lines.push(
        "세트 순서: " +
          saved.sets.map((s) => s.title).join(", ") +
          " → " +
          draft.sets.map((s) => before.get(s.id)?.title ?? s.title).join(", "),
      );
    for (const set of draft.sets) {
      const old = before.get(set.id);
      if (!old) continue;
      if (old.title !== set.title)
        lines.push(`세트 제목: "${old.title}" → "${set.title}"`);
      if (old.line !== set.line)
        lines.push(`"${set.title}" 한 줄 소개: "${old.line}" → "${set.line}"`);
      if (!same(old.items, set.items))
        lines.push(
          `"${set.title}" 구성: ${old.items.map(skuLabel).join(", ")} → ${set.items.map(skuLabel).join(", ")}`,
        );
    }
    add("sets", "all", draft.sets, ...lines);
  }
  if (!same(draft.layout, saved.layout))
    add(
      "layout",
      "all",
      draft.layout,
      "홈 영역 순서: " +
        saved.layout.map((id) => sectionName.get(id)).join(", ") +
        " → " +
        draft.layout.map((id) => sectionName.get(id)).join(", "),
    );
  if (!same(draft.order, saved.order)) {
    const moved = draft.order
      .map((id, i) => [id, saved.order.indexOf(id), i])
      .filter(([, from, to]) => from !== to);
    add(
      "order",
      "all",
      draft.order,
      "진열 순서: " +
        moved
          .slice(0, 4)
          .map(
            ([id, from, to]) =>
              `${productName(id)} ${from + 1}번째 → ${to + 1}번째`,
          )
          .join(", ") +
        (moved.length > 4 ? ` 외 ${moved.length - 4}개` : ""),
    );
  }
  for (const p of products) {
    if (draft.blurbs[p.id] !== saved.blurbs[p.id])
      add(
        "blurbs",
        p.id,
        draft.blurbs[p.id],
        `${p.name} 한 줄 소개: "${saved.blurbs[p.id]}" → "${draft.blurbs[p.id]}"`,
      );
    if (draft.badges[p.id] !== saved.badges[p.id])
      add(
        "badges",
        p.id,
        draft.badges[p.id],
        `${p.name} 배지: ${badgeName(saved.badges[p.id])} → ${badgeName(draft.badges[p.id])}`,
      );
  }
  return rows;
}
function problems(rows) {
  return rows
    .filter(
      ({ kind, key, value }) => cleanMerch(kind, key, value) === undefined,
    )
    .map(
      ({ kind, key }) =>
        ({
          banner: "배너: 제목(30자까지)과 소개(60자까지)를 채워 주세요.",
          sets: "오늘의 오후 한 상: 제목·한 줄 소개를 채우고, 세트마다 상품 2~4개를 골라 주세요.",
          blurbs: `${productName(key)}: 한 줄 소개는 1~50자로 적어 주세요.`,
        })[kind] ?? `${kind}/${key} 값을 확인해 주세요.`,
    );
}

const kindLabel = {
  blurbs: "한 줄 소개",
  badges: "배지",
  pairs: "연결 상품",
  detail: "상세 영역",
};
function logLine({ kind, key, action, by, at }) {
  const what =
    {
      sets: "오늘의 오후 한 상",
      order: "진열 순서",
      banner: "홈 배너",
      layout: "홈 영역 순서",
    }[kind] ?? `${productName(key)} ${kindLabel[kind]}`;
  const when = new Date(at).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${when} · ${by} · ${what} ${action === "reset" ? "기본값으로 되돌림" : "저장"}`;
}

// ── 고르기 목록: 체크로 고르고 위·아래 버튼으로 순서를 바꾼다 ───────────────────
// selected 배열을 직접 고치고 onChange()로 다시 그린다. 고른 것은 순서대로 위에, 나머지는 접어 둔 목록에 둔다.
/**
 * @param {object} options
 * @param {string} options.id
 * @param {{ key: string, label: string, note: string, group: string }[]} options.items
 * @param {string[]} options.chosen 고른 순서. 이 배열을 직접 고친다
 * @param {number} options.min
 * @param {number} options.max
 * @param {string} options.noun
 * @param {() => void} options.onChange
 * @returns {HTMLElement}
 */
export function picker({ id, items, chosen, min, max, noun, onChange }) {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const rows = h("ul", { class: "rows" });
  chosen.forEach((key, i) => {
    const item = byKey.get(key);
    const move = (delta) => () => {
      [chosen[i], chosen[i + delta]] = [chosen[i + delta], chosen[i]];
      onChange();
    };
    rows.append(
      h(
        "li",
        {},
        h(
          "label",
          {},
          h("input", {
            type: "checkbox",
            checked: true,
            disabled: chosen.length <= min,
            title: chosen.length <= min ? `${min}개 이상 있어야 합니다` : false,
            "data-focus": `${id}:${key}:check`,
            onchange: () => {
              chosen.splice(i, 1);
              onChange();
            },
          }),
          h("span", {}, item.label, h("small", {}, item.note)),
        ),
        h(
          "span",
          { class: "movers" },
          h(
            "button",
            {
              type: "button",
              "aria-label": item.label + " 위로",
              disabled: i === 0,
              "data-focus": `${id}:${key}:up`,
              onclick: move(-1),
            },
            "↑",
          ),
          h(
            "button",
            {
              type: "button",
              "aria-label": item.label + " 아래로",
              disabled: i === chosen.length - 1,
              "data-focus": `${id}:${key}:down`,
              onclick: move(1),
            },
            "↓",
          ),
        ),
      ),
    );
  });
  if (!chosen.length)
    rows.append(h("li", { class: "empty" }, "고른 상품이 없습니다."));
  const rest = h("details", {
    open: openDetails.has(id),
    ontoggle: (e) =>
      e.target.open ? openDetails.add(id) : openDetails.delete(id),
  });
  rest.append(h("summary", {}, `${noun} 더 고르기 (${chosen.length}/${max})`));
  const groups = new Map();
  for (const item of items.filter((i) => !chosen.includes(i.key)))
    groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  for (const [group, list] of groups) {
    const ul = h("ul", { class: "rows" });
    for (const item of list)
      ul.append(
        h(
          "li",
          {},
          h(
            "label",
            {},
            h("input", {
              type: "checkbox",
              disabled: chosen.length >= max,
              title:
                chosen.length >= max ? `${max}개까지 고를 수 있습니다` : false,
              "data-focus": `${id}:${item.key}:check`,
              onchange: () => {
                chosen.push(item.key);
                onChange();
              },
            }),
            h("span", {}, item.label, h("small", {}, item.note)),
          ),
        ),
      );
    rest.append(h("h4", {}, group), ul);
  }
  return h("div", { class: "picker" }, rows, rest);
}

// ── 화면 ─────────────────────────────────────────────────────────────────
// 1280px: 편집(대상 탭 → 편집 → 변경 요약·저장) 옆에 상점 홈 미리보기. 390px: 대상 → 편집 → 미리보기 → 변경 요약·저장.
export async function merchEditor(tools) {
  const { api, section, perform, message, updateShop } = tools;
  const [view, log] = await Promise.all([readMerch(), api("merch/log")]);
  saved = pick(view);
  edits = new Set(view.edits.map((e) => e.kind + "/" + e.key));
  logs = log;
  if (!draft) draft = clone(saved);
  // 연결 상품·상세 배치는 상품 상세 편성이 고친다. 홈 초안에는 늘 저장값을 둔다
  draft.pairs = clone(saved.pairs);
  draft.detail = clone(saved.detail);
  confirmReset = false;
  saving = false;

  // 미리보기는 한 번만 만든다. 편집할 때마다 다시 그리면 iframe이 새로 불러와진다
  const frame = h("iframe", {
    src: "/?preview#shop",
    title: "상점 홈 미리보기 (저장 전 편집 내용)",
    loading: "eager",
  });
  const postDraft = () =>
    frame.contentWindow?.postMessage(
      {
        type: "afternoon.merch-draft",
        merch: shopMerch(draft),
        anchor: anchors[tab],
      },
      location.origin,
    );
  if (onPreviewMessage) window.removeEventListener("message", onPreviewMessage);
  onPreviewMessage = (e) => {
    if (
      e.origin === location.origin &&
      e.source === frame.contentWindow &&
      e.data?.type === "afternoon.preview-ready"
    )
      postDraft();
  };
  window.addEventListener("message", onPreviewMessage);

  const editHost = h("div", { class: "homeMerchEdit" });
  const footHost = h("div", { class: "homeMerchFoot" });
  section(
    "홈 편성",
    h(
      "p",
      { class: "lead" },
      "상점 홈의 배너, 오늘의 오후 한 상, 영역 순서, 상품 진열과 문구를 고릅니다. 편집한 내용은 상점 홈 미리보기에만 보이고, ‘홈 편성 저장’을 누르면 열려 있는 상점 홈에 바로 반영됩니다. ",
      h("a", { href: "/", target: "afternoon-shop" }, "상점에서 보기 →"),
    ),
    h(
      "div",
      { class: "homeMerch" },
      editHost,
      h(
        "aside",
        { class: "homePreview", "aria-label": "상점 홈 미리보기" },
        h("h2", {}, "상점 홈 미리보기"),
        h(
          "p",
          { class: "lead" },
          "저장 전 편집 내용입니다. 재고와 판매 상태는 지금 상점과 같습니다.",
        ),
        frame,
      ),
      footHost,
    ),
  );
  draw();

  async function reload(text) {
    const next = await readMerch();
    saved = pick(next);
    edits = new Set(next.edits.map((e) => e.kind + "/" + e.key));
    logs = await api("merch/log");
    draft = clone(saved);
    notice = text;
    confirmReset = false;
    updateShop();
    draw();
  }
  function touch() {
    notice = "";
    draw();
  }

  function draw() {
    const focus = document.activeElement?.dataset?.focus;
    const scroll = window.scrollY;
    const refreshers = [];
    const refresh = () => {
      refreshers.forEach((fn) => fn());
      postDraft();
    };
    const slot = (html, className) => {
      const node = h("div", { class: className });
      refreshers.push(() => (node.innerHTML = html()));
      return node;
    };
    const dirtyOf = (kinds) =>
      kinds
        ? changes().some((c) => kinds.includes(c.kind))
        : changes().length > 0;
    const resetButton = (label, targets, hint) => {
      const button = h(
        "button",
        {
          type: "button",
          "data-focus": "reset:" + label,
          onclick: () =>
            perform(async () => {
              await api("merch/reset", { targets });
              await reload(label + " 완료. 상점에 바로 반영됩니다.");
            }),
        },
        label,
      );
      refreshers.push(() => {
        const has = targets.some((t) => edits.has(t.kind + "/" + t.key));
        button.disabled = !has || dirtyOf();
        button.title = !has
          ? "이미 기본 편성입니다"
          : dirtyOf()
            ? "저장하지 않은 변경이 있습니다. 먼저 저장하거나 변경 취소를 눌러 주세요"
            : hint || "";
      });
      return button;
    };
    const textField = (name, max, read, write, focusKey) => {
      const count = h("small", { class: "count" });
      const input = h("input", {
        type: "text",
        class: "wide",
        maxlength: max,
        value: read(),
        "data-focus": focusKey,
        oninput: () => {
          write(input.value);
          notice = "";
          refresh();
        },
      });
      refreshers.push(
        () => (count.textContent = `${read().trim().length}/${max}`),
      );
      return h("label", { class: "field" }, h("span", {}, name), input, count);
    };
    const movers = (label, list, i, focusKey) => {
      const move = (delta) => () => {
        [list[i], list[i + delta]] = [list[i + delta], list[i]];
        touch();
      };
      return h(
        "span",
        { class: "movers" },
        h(
          "button",
          {
            type: "button",
            "aria-label": label + " 위로",
            disabled: i === 0,
            "data-focus": focusKey + ":up",
            onclick: move(-1),
          },
          "↑",
        ),
        h(
          "button",
          {
            type: "button",
            "aria-label": label + " 아래로",
            disabled: i === list.length - 1,
            "data-focus": focusKey + ":down",
            onclick: move(1),
          },
          "↓",
        ),
      );
    };

    // 1. 배너: 문구·준비된 사진·연결 상품. 따로 편성하기 전에는 첫 번째 한 상을 따른다
    const bannerPanel = h("div", { role: "tabpanel", "aria-label": "배너" });
    const editBanner = (patch) => {
      draft.banner = { ...bannerOf(draft), ...patch };
    };
    const follows = h(
      "p",
      { class: "hint" },
      "지금은 첫 번째 한 상의 제목과 소개를 따릅니다. 고치면 배너를 따로 편성합니다.",
    );
    refreshers.push(() => (follows.hidden = Boolean(draft.banner)));
    const link = h("select", {
      id: "bannerLink",
      "data-focus": "banner:link",
      onchange: () => {
        editBanner({ link: link.value });
        notice = "";
        refresh();
      },
    });
    link.append(
      h(
        "option",
        { value: "sets", selected: bannerOf(draft).link === "sets" },
        "오늘의 오후 한 상 (한 상 목록)",
      ),
    );
    for (const b of brands)
      link.append(
        h(
          "optgroup",
          { label: b.name },
          products
            .filter((p) => p.brand === b.id)
            .map((p) =>
              h(
                "option",
                { value: p.id, selected: bannerOf(draft).link === p.id },
                p.name,
              ),
            ),
        ),
      );
    const images = h(
      "fieldset",
      { class: "bannerImages" },
      h("legend", {}, "배너 사진"),
    );
    for (const image of bannerImages)
      images.append(
        h(
          "label",
          {},
          h("input", {
            type: "radio",
            name: "banner-image",
            value: image.id,
            checked: bannerOf(draft).image === image.id,
            "data-focus": "banner:image:" + image.id,
            onchange: () => {
              editBanner({ image: image.id });
              notice = "";
              refresh();
            },
          }),
          h("img", { src: image.src, alt: "", loading: "lazy" }),
          h("span", {}, image.label),
        ),
      );
    bannerPanel.append(
      h(
        "p",
        { class: "lead" },
        "홈 맨 위에 보이는 배너입니다. 준비된 사진 중에서 고르고, 누르면 열릴 곳을 정합니다.",
      ),
      follows,
      textField(
        "배너 제목",
        30,
        () => bannerOf(draft).title,
        (value) => editBanner({ title: value }),
        "banner:title",
      ),
      textField(
        "배너 소개",
        60,
        () => bannerOf(draft).line,
        (value) => editBanner({ line: value }),
        "banner:line",
      ),
      h(
        "div",
        { class: "field" },
        h("label", { for: "bannerLink" }, "연결 상품"),
        link,
      ),
      images,
      h(
        "div",
        { class: "actions" },
        resetButton(
          "배너 기본값으로",
          [{ kind: "banner", key: "all" }],
          "첫 번째 한 상을 따르는 기본 배너로 돌아갑니다",
        ),
      ),
    );

    // 2. 오늘의 오후 한 상: 세트 순서, 제목·소개, 담을 상품과 내부 순서
    const setsPanel = h("div", {
      role: "tabpanel",
      "aria-label": "오늘의 오후 한 상",
    });
    setsPanel.append(
      h(
        "p",
        { class: "lead" },
        "배너를 따로 편성하지 않으면 맨 위 세트가 배너에 나옵니다. 세트마다 상품 2~4개를 고르고 위·아래로 순서를 정합니다. 가격은 바꿀 수 없고, 담으면 상품 가격 그대로 계산됩니다.",
      ),
    );
    draft.sets.forEach((set, index) => {
      const swap = (delta) => () => {
        const j = index + delta;
        [draft.sets[index], draft.sets[j]] = [draft.sets[j], draft.sets[index]];
        touch();
      };
      setsPanel.append(
        h(
          "fieldset",
          { class: "merchSet" },
          h("legend", {}, `${index + 1}번째 세트`),
          h(
            "div",
            { class: "actions" },
            h(
              "button",
              {
                type: "button",
                disabled: index === 0,
                "data-focus": `set:${set.id}:up`,
                onclick: swap(-1),
              },
              "세트 위로",
            ),
            h(
              "button",
              {
                type: "button",
                disabled: index === draft.sets.length - 1,
                "data-focus": `set:${set.id}:down`,
                onclick: swap(1),
              },
              "세트 아래로",
            ),
          ),
          textField(
            "제목",
            30,
            () => set.title,
            (value) => (set.title = value),
            `set:${set.id}:title`,
          ),
          textField(
            "한 줄 소개",
            60,
            () => set.line,
            (value) => (set.line = value),
            `set:${set.id}:line`,
          ),
          h("h3", {}, "구성"),
          picker({
            id: "set-" + set.id,
            items: skus.map((s) => ({
              key: s.key,
              label: skuName(s),
              note:
                brandById.get(s.product.brand).name +
                " · " +
                money(s.variant.price),
              group: brandById.get(s.product.brand).name,
            })),
            chosen: set.items,
            min: 2,
            max: 4,
            noun: "상품",
            onChange: touch,
          }),
        ),
      );
    });
    setsPanel.append(
      h(
        "div",
        { class: "actions" },
        resetButton("오늘의 오후 한 상 기본값으로", [
          { kind: "sets", key: "all" },
        ]),
      ),
    );

    // 3. 홈 영역 순서
    const layoutPanel = h("div", {
      role: "tabpanel",
      "aria-label": "홈 영역 순서",
    });
    const areas = h("ol", { class: "rows order" });
    draft.layout.forEach((id, i) => {
      const label = sectionName.get(id);
      areas.append(
        h(
          "li",
          {},
          h(
            "span",
            { class: "pickProduct" },
            h("span", { class: "n" }, String(i + 1)),
            h("span", {}, label),
          ),
          movers(label, draft.layout, i, "layout:" + id),
        ),
      );
    });
    layoutPanel.append(
      h(
        "p",
        { class: "lead" },
        "상단 소개와 배너는 맨 위에 고정입니다. 그 아래 네 영역의 순서를 위·아래 버튼으로 바꿉니다.",
      ),
      areas,
      h(
        "div",
        { class: "actions" },
        resetButton("홈 영역 순서 기본값으로", [
          { kind: "layout", key: "all" },
        ]),
      ),
    );

    // 4. 상품 진열·문구
    const productsPanel = h("div", {
      role: "tabpanel",
      "aria-label": "상품 진열·문구",
    });
    productsPanel.append(
      h(
        "p",
        { class: "lead" },
        "위에서부터 상점 전체 상품에 보이는 순서입니다. 상품을 눌러 한 줄 소개와 배지를 고칩니다. 상품 상세의 ‘함께 곁들이면 좋은’은 ‘상품 상세 편성’에서 고릅니다.",
      ),
    );
    const list = h("ol", { class: "rows order" });
    draft.order.forEach((id, i) => {
      const p = productById.get(id);
      const edited = ["blurbs", "badges"].some((k) => edits.has(k + "/" + id));
      list.append(
        h(
          "li",
          { "aria-current": id === selected ? "true" : false },
          h(
            "button",
            {
              type: "button",
              class: "pickProduct",
              "data-focus": `product:${id}`,
              onclick: () => {
                selected = id;
                draw();
              },
            },
            h("span", { class: "n" }, String(i + 1)),
            h(
              "span",
              {},
              p.name,
              h(
                "small",
                {},
                brandById.get(p.brand).name +
                  (draft.badges[id] ? " · " + draft.badges[id] : "") +
                  (edited ? " · 수정됨" : ""),
              ),
            ),
          ),
          movers(p.name, draft.order, i, "order:" + id),
        ),
      );
    });
    productsPanel.append(
      list,
      h(
        "div",
        { class: "actions" },
        resetButton("진열 순서 기본값으로", [{ kind: "order", key: "all" }]),
      ),
    );

    const p = productById.get(selected);
    const badges = h("fieldset", { class: "badges" }, h("legend", {}, "배지"));
    for (const value of ["", ...badgeOptions])
      badges.append(
        h(
          "label",
          {},
          h("input", {
            type: "radio",
            name: "badge-" + p.id,
            value,
            checked: draft.badges[p.id] === value,
            onchange: () => {
              draft.badges[p.id] = value;
              notice = "";
              refresh();
            },
          }),
          " " + badgeName(value),
        ),
      );
    productsPanel.append(
      h(
        "section",
        { class: "merchProduct" },
        h("h2", {}, p.name),
        h(
          "div",
          { class: "merchGrid" },
          h(
            "div",
            { class: "merchEdit" },
            textField(
              "한 줄 소개 (카드에 보입니다)",
              50,
              () => draft.blurbs[p.id],
              (value) => (draft.blurbs[p.id] = value),
              `blurb:${p.id}`,
            ),
            badges,
            h(
              "div",
              { class: "actions" },
              resetButton(
                `${p.name} 문구·배지 기본값으로`,
                ["blurbs", "badges"].map((kind) => ({
                  kind,
                  key: p.id,
                })),
              ),
            ),
          ),
          h(
            "div",
            { class: "merchPreview" },
            h("h3", {}, "상점 카드"),
            slot(
              () => `<div class="cards one">${cardHtml(p, draft)}</div>`,
              "previewBox",
            ),
          ),
        ),
      ),
    );

    // 편집 대상 탭
    const dot = (kinds) => {
      const node = h(
        "span",
        {
          class: "dot",
          "aria-label": "저장하지 않은 변경",
          title: "저장하지 않은 변경",
        },
        "●",
      );
      refreshers.push(() => (node.hidden = !dirtyOf(kinds)));
      return node;
    };
    const tabs = h("div", {
      class: "actions tabs",
      role: "tablist",
      "aria-label": "편집 대상",
    });
    const panels = {
      banner: bannerPanel,
      sets: setsPanel,
      layout: layoutPanel,
      products: productsPanel,
    };
    for (const [key, label, kinds] of [
      ["banner", "배너", ["banner"]],
      ["sets", "오늘의 오후 한 상", ["sets"]],
      ["layout", "홈 영역 순서", ["layout"]],
      ["products", "상품 진열·문구", ["order", "blurbs", "badges"]],
    ])
      tabs.append(
        h(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(tab === key),
            "data-focus": "tab:" + key,
            onclick: () => {
              tab = key;
              draw();
            },
          },
          label,
          " ",
          dot(kinds),
        ),
      );
    for (const [key, panel] of Object.entries(panels))
      panel.hidden = tab !== key;

    // 저장 전 변경 요약과 저장. 저장 결과는 같은 자리에 남는다
    const summary = h(
      "section",
      { class: "merchSave" },
      h("h2", {}, "저장 전 변경 요약"),
    );
    const changeList = h("ul");
    const problemList = h("ul", { class: "problems", role: "alert" });
    const saveButton = h("button", {
      type: "button",
      class: "primary",
      "data-focus": "save",
    });
    const cancelButton = h(
      "button",
      {
        type: "button",
        "data-focus": "cancel",
        onclick: () => {
          draft = clone(saved);
          touch();
        },
      },
      "변경 취소",
    );
    const result = h("div", {
      class: "notice-line",
      role: "status",
      tabindex: "-1",
    });
    refreshers.push(() => {
      const rows = changes();
      const bad = problems(rows);
      changeList.replaceChildren(
        ...(rows.length
          ? rows.flatMap((r) => r.lines).map((line) => h("li", {}, line))
          : [h("li", { class: "empty" }, "변경한 내용이 없습니다.")]),
      );
      problemList.replaceChildren(...bad.map((line) => h("li", {}, line)));
      saveButton.textContent = saving ? "저장 중…" : "홈 편성 저장";
      saveButton.disabled = saving || !rows.length || bad.length > 0;
      cancelButton.disabled = saving || !rows.length;
      result.replaceChildren(
        ...(notice
          ? [
              h(
                "p",
                {},
                notice + " ",
                h(
                  "a",
                  { href: "/", target: "afternoon-shop" },
                  "상점에서 보기 →",
                ),
              ),
              savedLines.length
                ? h(
                    "ul",
                    {},
                    savedLines.map((line) => h("li", {}, line)),
                  )
                : null,
            ]
          : []),
      );
    });
    // 저장 중에는 화면이 inert이고 버튼도 잠근다. 실패하면 초안을 그대로 두고 다시 누를 수 있다
    saveButton.onclick = async () => {
      if (saving) return;
      const rows = changes();
      saving = true;
      refresh();
      await perform(async () => {
        try {
          await api("merch", {
            changes: rows.map(({ kind, key, value }) => ({ kind, key, value })),
          });
        } finally {
          saving = false;
        }
        savedLines = rows.flatMap((r) => r.lines);
        await reload(
          `${rows.length}건을 저장했습니다. 열린 상점 홈에 바로 반영됩니다.`,
        );
      }, "홈 편성을 저장하는 중입니다.");
      // 성공하면 초안이 저장값과 같아진다. 결과 줄로, 실패하면 저장 버튼으로 포커스를 돌린다
      if (!changes().length)
        document.querySelector(".merchSave [role=status]")?.focus();
      else {
        refresh();
        saveButton.focus();
      }
    };
    summary.append(
      changeList,
      problemList,
      h("div", { class: "actions" }, saveButton, cancelButton),
      result,
    );

    // 되돌리기와 기록
    const resetAll = h("div", { class: "actions" });
    const askButton = h(
      "button",
      { type: "button" },
      "전체 기본 편성으로 되돌리기",
    );
    refreshers.push(() => {
      askButton.disabled = !edits.size || dirtyOf();
      askButton.title = !edits.size
        ? "이미 기본 편성입니다"
        : dirtyOf()
          ? "저장하지 않은 변경이 있습니다. 먼저 저장하거나 변경 취소를 눌러 주세요"
          : "";
    });
    if (confirmReset)
      resetAll.append(
        h(
          "button",
          {
            type: "button",
            class: "primary",
            onclick: () =>
              perform(async () => {
                await api("merch/reset", { all: true });
                await reload(
                  "기본 편성으로 되돌렸습니다. 상점에 바로 반영됩니다.",
                );
              }),
          },
          `정말 되돌리기 (저장된 ${edits.size}건 삭제)`,
        ),
        h(
          "button",
          {
            type: "button",
            onclick: () => {
              confirmReset = false;
              draw();
            },
          },
          "취소",
        ),
      );
    else
      askButton.onclick = () => {
        confirmReset = true;
        draw();
      };
    if (!confirmReset) resetAll.append(askButton);
    const history = h(
      "section",
      { class: "merchLog" },
      h("h2", {}, "최근 변경 기록"),
    );
    history.append(
      logs.length
        ? h(
            "ul",
            {},
            logs.map((entry) => h("li", {}, logLine(entry))),
          )
        : h("p", { class: "empty" }, "아직 변경한 적이 없습니다."),
    );

    editHost.replaceChildren(tabs, ...Object.values(panels));
    footHost.replaceChildren(
      summary,
      h(
        "section",
        { class: "merchReset" },
        h("h2", {}, "기본 편성으로 되돌리기"),
        h(
          "p",
          {},
          "저장된 변경은 체험 공간마다 따로 보관됩니다. 되돌리면 처음 편성으로 돌아갑니다.",
        ),
        resetAll,
      ),
      history,
    );
    refresh();
    window.scrollTo(0, scroll);
    if (focus)
      document
        .querySelector(`[data-focus="${CSS.escape(focus)}"]`)
        ?.focus({ preventScroll: true });
    message.textContent = "";
  }
}
