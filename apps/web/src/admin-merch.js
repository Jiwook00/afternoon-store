// MD 편성 편집 화면. 관리자에서 바꾸면 상점에 바로 보인다.
// - 편성(오후 한 상, 연결 상품, 한 줄 소개, 배지, 진열 순서)만 바꾼다. 가격·옵션·재고는 이 화면에서 다루지 않는다.
// - 검증은 catalog.cleanMerch 하나를 서버와 같이 쓴다. 서버가 거절하는 값은 여기서도 저장 버튼 전에 막힌다.
// - 순서·고르기는 버튼과 체크만 쓴다(드래그 없음, 모바일에서도 같은 조작).
import {
  art,
  badgeOptions,
  brands,
  cleanMerch,
  imagePath,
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
const clone = (value) => structuredClone(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
const productName = (id) => productById.get(id)?.name ?? id;
const badgeName = (value) => value || "없음";

function h(tag, attrs = {}, ...kids) {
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

// ── 상점 카드·세트 미리보기: shop.js의 card()·setCard()와 같은 마크업, 같은 스타일(shop-cards.css) ──
function priceLabel(p) {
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
function setHtml(set) {
  const items = set.items.map((key) => skuByKey.get(key)).filter(Boolean);
  const total = items.reduce((sum, x) => sum + x.variant.price, 0);
  return `<article class="set"><div class="setArt"><div class="panels">${items.map((x) => art(x.product)).join("")}</div><span class="photo"><img src="${imagePath.set(set.id)}" alt="" onerror="this.parentElement.remove()"></span></div>
  <h3>${esc(set.title)}</h3><p class="setLine">${esc(set.line)}</p>
  <ul class="setItems">${items.map((x) => `<li><span><small>${brandById.get(x.product.brand).name}</small>${esc(skuName(x))}</span><b>${money(x.variant.price)}</b></li>`).join("")}</ul>
  <div class="setFoot"><span>${items.length}가지 · ${money(total)}</span></div></article>`;
}

// ── 상태 ─────────────────────────────────────────────────────────────────
let saved; // 서버에 저장된(또는 기본) 편성
let draft; // 편집 중인 편성. 저장 전까지 서버에 가지 않는다
let logs = [];
let edits = new Set(); // 기본값과 다르게 저장된 행: "kind/key"
let tab = "sets";
let selected = "matcha-financier";
let notice = ""; // 마지막 저장 결과
let confirmReset = false;
const openDetails = new Set();

const pick = (m) => ({
  sets: clone(m.sets),
  order: clone(m.order),
  pairs: clone(m.pairs),
  blurbs: clone(m.blurbs),
  badges: Object.fromEntries(products.map((p) => [p.id, m.badges[p.id] ?? ""])),
});

async function readMerch() {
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
    if (!same(draft.pairs[p.id], saved.pairs[p.id]))
      add(
        "pairs",
        p.id,
        draft.pairs[p.id],
        `${p.name} 함께 곁들이면 좋은: ${saved.pairs[p.id].map(productName).join(", ") || "없음"} → ${draft.pairs[p.id].map(productName).join(", ") || "없음"}`,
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
          sets: "오늘의 오후 한 상: 제목·한 줄 소개를 채우고, 세트마다 상품 2~4개를 골라 주세요.",
          blurbs: `${productName(key)}: 한 줄 소개는 1~50자로 적어 주세요.`,
          pairs: `${productName(key)}: 연결 상품은 3개까지입니다.`,
        })[kind] ?? `${kind}/${key} 값을 확인해 주세요.`,
    );
}

const kindLabel = {
  blurbs: "한 줄 소개",
  badges: "배지",
  pairs: "연결 상품",
};
function logLine({ kind, key, action, by, at }) {
  const what =
    kind === "sets"
      ? "오늘의 오후 한 상"
      : kind === "order"
        ? "진열 순서"
        : `${productName(key)} ${kindLabel[kind]}`;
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
function picker({ id, items, chosen, min, max, noun, onChange }) {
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
export async function merchEditor(tools) {
  const { api, section, perform, message, updateShop } = tools;
  const [view, log] = await Promise.all([readMerch(), api("merch/log")]);
  saved = pick(view);
  edits = new Set(view.edits.map((e) => e.kind + "/" + e.key));
  logs = log;
  if (!draft) draft = clone(saved);
  confirmReset = false;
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
    const refresh = () => refreshers.forEach((fn) => fn());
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

    // 1. 오늘의 오후 한 상
    const setsPanel = h("div", {
      role: "tabpanel",
      "aria-label": "오늘의 오후 한 상",
    });
    setsPanel.append(
      h(
        "p",
        { class: "lead" },
        "맨 위 세트가 상점 홈의 첫 화면에 나옵니다. 세트마다 상품 2~4개를 고릅니다. 가격은 바꿀 수 없고, 담으면 상품 가격 그대로 계산됩니다.",
      ),
    );
    draft.sets.forEach((set, index) => {
      const field = (name, key, max) => {
        const count = h("small", { class: "count" });
        const input = h("input", {
          type: "text",
          class: "wide",
          maxlength: max,
          value: set[key],
          "data-focus": `set:${set.id}:${key}`,
          oninput: () => {
            set[key] = input.value;
            notice = "";
            refresh();
          },
        });
        refreshers.push(
          () => (count.textContent = `${set[key].trim().length}/${max}`),
        );
        return h(
          "label",
          { class: "field" },
          h("span", {}, name),
          input,
          count,
        );
      };
      const swap = (delta) => () => {
        const j = index + delta;
        [draft.sets[index], draft.sets[j]] = [draft.sets[j], draft.sets[index]];
        touch();
      };
      setsPanel.append(
        h(
          "fieldset",
          { class: "merchSet" },
          h(
            "legend",
            {},
            index === 0 ? "1번째 세트 · 홈 첫 화면" : `${index + 1}번째 세트`,
          ),
          h(
            "div",
            { class: "merchGrid" },
            h(
              "div",
              { class: "merchEdit" },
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
              field("제목", "title", 30),
              field("한 줄 소개", "line", 60),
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
            h(
              "div",
              { class: "merchPreview" },
              h("h3", {}, "상점 미리보기"),
              slot(() => setHtml(set), "previewBox"),
            ),
          ),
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

    // 2. 상품 진열·문구
    const productsPanel = h("div", {
      role: "tabpanel",
      "aria-label": "상품 진열·문구",
    });
    productsPanel.append(
      h(
        "p",
        { class: "lead" },
        "위에서부터 상점 전체 상품에 보이는 순서입니다. 상품을 눌러 한 줄 소개, 배지, 함께 곁들이면 좋은 상품을 고칩니다.",
      ),
    );
    const list = h("ol", { class: "rows order" });
    draft.order.forEach((id, i) => {
      const p = productById.get(id);
      const move = (delta) => () => {
        [draft.order[i], draft.order[i + delta]] = [
          draft.order[i + delta],
          draft.order[i],
        ];
        touch();
      };
      const edited = ["blurbs", "badges", "pairs"].some((k) =>
        edits.has(k + "/" + id),
      );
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
          h(
            "span",
            { class: "movers" },
            h(
              "button",
              {
                type: "button",
                "aria-label": p.name + " 위로",
                disabled: i === 0,
                "data-focus": `order:${id}:up`,
                onclick: move(-1),
              },
              "↑",
            ),
            h(
              "button",
              {
                type: "button",
                "aria-label": p.name + " 아래로",
                disabled: i === draft.order.length - 1,
                "data-focus": `order:${id}:down`,
                onclick: move(1),
              },
              "↓",
            ),
          ),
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
    const blurbCount = h("small", { class: "count" });
    const blurb = h("input", {
      type: "text",
      class: "wide",
      maxlength: 50,
      value: draft.blurbs[p.id],
      "data-focus": `blurb:${p.id}`,
      oninput: () => {
        draft.blurbs[p.id] = blurb.value;
        notice = "";
        refresh();
      },
    });
    refreshers.push(
      () => (blurbCount.textContent = `${draft.blurbs[p.id].trim().length}/50`),
    );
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
            h(
              "label",
              { class: "field" },
              h("span", {}, "한 줄 소개 (카드에 보입니다)"),
              blurb,
              blurbCount,
            ),
            badges,
            h("h3", {}, "함께 곁들이면 좋은 (상품 상세 아래, 3개까지)"),
            picker({
              id: "pairs-" + p.id,
              items: products
                .filter((x) => x.id !== p.id)
                .map((x) => ({
                  key: x.id,
                  label: x.name,
                  note: brandById.get(x.brand).name + " · " + priceLabel(x),
                  group: brandById.get(x.brand).name,
                })),
              chosen: draft.pairs[p.id],
              min: 0,
              max: 3,
              noun: "연결 상품",
              onChange: touch,
            }),
            h(
              "div",
              { class: "actions" },
              resetButton(
                `${p.name} 문구·배지·연결 기본값으로`,
                ["blurbs", "badges", "pairs"].map((kind) => ({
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
        h("h3", {}, "상품 상세 아래 '함께 곁들이면 좋은'"),
        slot(
          () =>
            draft.pairs[p.id].length
              ? `<div class="cards cols3 pairsPreview">${draft.pairs[p.id].map((id) => cardHtml(productById.get(id), draft)).join("")}</div>`
              : '<p class="empty">연결 상품이 없으면 이 구역이 상세 화면에서 사라집니다.</p>',
          "previewBox",
        ),
      ),
    );

    // 탭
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
      "aria-label": "편성",
    });
    for (const [key, label, kinds] of [
      ["sets", "오늘의 오후 한 상", ["sets"]],
      ["products", "상품 진열·문구", ["order", "blurbs", "badges", "pairs"]],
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
    setsPanel.hidden = tab !== "sets";
    productsPanel.hidden = tab !== "products";

    // 저장 전 변경 요약
    const summary = h(
      "section",
      { class: "merchSave" },
      h("h2", {}, "저장 전 변경 요약"),
    );
    const changeList = h("ul");
    const problemList = h("ul", { class: "problems", role: "alert" });
    const saveButton = h(
      "button",
      { type: "button", class: "primary" },
      "저장",
    );
    const cancelButton = h(
      "button",
      {
        type: "button",
        onclick: () => {
          draft = clone(saved);
          touch();
        },
      },
      "변경 취소",
    );
    const result = h("p", { class: "notice-line", role: "status" });
    refreshers.push(() => {
      const rows = changes();
      const bad = problems(rows);
      changeList.replaceChildren(
        ...(rows.length
          ? rows.flatMap((r) => r.lines).map((line) => h("li", {}, line))
          : [h("li", { class: "empty" }, "변경한 내용이 없습니다.")]),
      );
      problemList.replaceChildren(...bad.map((line) => h("li", {}, line)));
      saveButton.disabled = !rows.length || bad.length > 0;
      cancelButton.disabled = !rows.length;
      result.replaceChildren(
        ...(notice
          ? [
              notice + " ",
              h(
                "a",
                { href: "/", target: "afternoon-shop" },
                "상점에서 보기 →",
              ),
            ]
          : []),
      );
    });
    saveButton.onclick = () =>
      perform(async () => {
        const rows = changes();
        await api("merch", {
          changes: rows.map(({ kind, key, value }) => ({ kind, key, value })),
        });
        await reload(
          `${rows.length}건을 저장했습니다. 상점에 바로 반영됩니다.`,
        );
      });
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

    section(
      "편성",
      h(
        "p",
        { class: "lead" },
        "상점 앞단에 보이는 오후 한 상, 한 줄 소개, 배지, 연결 상품, 진열 순서를 MD가 직접 고릅니다. 저장하면 열려 있는 상점 화면에도 바로 반영됩니다. ",
        h("a", { href: "/", target: "afternoon-shop" }, "상점에서 보기 →"),
      ),
      tabs,
      setsPanel,
      productsPanel,
      summary,
      h(
        "section",
        { class: "merchReset" },
        h("h2", {}, "기본 편성으로 되돌리기"),
        h(
          "p",
          {},
          "저장된 변경은 상점 세션마다 따로 보관됩니다. 되돌리면 처음 편성으로 돌아갑니다.",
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
