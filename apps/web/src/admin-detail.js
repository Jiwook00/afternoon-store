// MD 상품 상세 편성 화면(F15). 상품 하나를 골라 구매 영역 아래 영역(함께 곁들이면 좋은·브랜드 이야기)의
// 순서와 표시, 연결 상품을 고친다. 사진·옵션·가격·구매 영역은 고정이다.
// - 저장·되돌리기는 고른 상품의 detail·pairs 행만 다룬다. 저장 뒤에도 같은 상품에 머무른다.
// - 미리보기는 실제 상품 상세(/?preview#product/<id>)를 iframe으로 띄우고 초안을 postMessage로 넘긴다(홈 편성과 같은 방식).
//   상품을 바꾸면 iframe은 그대로 두고 보고 있을 상품(route)만 함께 보낸다.
// @ts-check
import {
  brands,
  cleanMerch,
  detailSections,
  products,
} from "@afternoon/catalog";
import {
  clone,
  h,
  pick,
  picker,
  priceLabel,
  productName,
  readMerch,
  same,
  shopMerch,
} from "./admin-merch.js";

/** @typedef {import("@afternoon/catalog").Merch} Merch */
/** @typedef {import("@afternoon/catalog").Product} Product */
/**
 * @typedef {object} Tools admin.js가 넘기는 공용 도구
 * @property {(path: string, body?: unknown) => Promise<unknown>} api
 * @property {(title: string, ...content: Node[]) => void} section
 * @property {(work: () => Promise<unknown>, busy?: string) => Promise<void>} perform
 * @property {HTMLElement} message
 * @property {() => void} updateShop
 */
/** @typedef {{ kind: "detail" | "pairs", key: string, value: string[], line: string }} Row */

const productById = new Map(products.map((p) => [p.id, p]));
const brandName = (/** @type {Product} */ p) =>
  brands.find((b) => b.id === p.brand)?.name ?? "";
const sectionLabel = new Map(detailSections.map((s) => [s.id, s.label]));
/** @param {string} id */
const productOf = (id) => {
  const p = productById.get(id);
  if (!p) throw new Error("없는 상품입니다: " + id);
  return p;
};

/**
 * 보이는 영역을 순서대로, 숨긴 영역은 괄호로
 * @param {string[]} ids
 */
function detailText(ids) {
  const hidden = detailSections.filter((s) => !ids.includes(s.id));
  if (!ids.length) return "모두 숨김";
  return (
    ids.map((id) => sectionLabel.get(id)).join(", ") +
    (hidden.length ? ` (숨김: ${hidden.map((s) => s.label).join(", ")})` : "")
  );
}
/** @param {string[]} ids */
const pairsText = (ids) => ids.map(productName).join(", ") || "없음";

// ── 상태 ─────────────────────────────────────────────────────────────────
/** @type {Merch} 서버에 저장된(또는 기본) 편성 전체 */
let saved;
/** @type {Set<string>} 기본값과 다르게 저장된 행: "kind/key" */
let edits = new Set();
let selected = ""; // 편집 중인 상품 id
/** @type {{ id: string, detail: string[], pairs: string[] } | undefined} 저장 전까지 서버에 가지 않는다 */
let draft;
let asking = ""; // 미저장 변경이 있을 때 옮겨 가려는 상품 id
let notice = "";
/** @type {string[]} */
let savedLines = [];
let saving = false;
/** @type {((e: MessageEvent) => void) | undefined} */
let onPreviewMessage;

/** @param {string} id */
const fresh = (id) => ({
  id,
  detail: clone(saved.detail[id] ?? []),
  pairs: clone(saved.pairs[id] ?? []),
});

/**
 * 고른 상품의 저장할 행과 사람이 읽을 변경 요약
 * @param {{ detail: string[], pairs: string[] }} current
 * @returns {Row[]}
 */
function changes(current) {
  /** @type {Row[]} */
  const rows = [];
  const before = {
    detail: saved.detail[selected] ?? [],
    pairs: saved.pairs[selected] ?? [],
  };
  if (!same(current.detail, before.detail))
    rows.push({
      kind: "detail",
      key: selected,
      value: current.detail,
      line: `상세 영역: ${detailText(before.detail)} → ${detailText(current.detail)}`,
    });
  if (!same(current.pairs, before.pairs))
    rows.push({
      kind: "pairs",
      key: selected,
      value: current.pairs,
      line: `함께 곁들이면 좋은 상품: ${pairsText(before.pairs)} → ${pairsText(current.pairs)}`,
    });
  return rows;
}
/** @param {Row[]} rows */
function problems(rows) {
  return rows
    .filter(
      ({ kind, key, value }) => cleanMerch(kind, key, value) === undefined,
    )
    .map(({ kind }) =>
      kind === "pairs"
        ? "연결 상품은 3개까지 고를 수 있습니다."
        : "상세 영역을 확인해 주세요.",
    );
}
/** @param {string} selector */
const focusOn = (selector) =>
  /** @type {HTMLElement | null} */ (document.querySelector(selector))?.focus({
    preventScroll: true,
  });

// ── 화면 ─────────────────────────────────────────────────────────────────
// 1280px: 상품 선택 → 영역 순서·표시 → 연결 상품, 아래 저장. 옆에 상품 상세 미리보기.
// 390px: 상품 선택 → 영역 순서·표시 → 미리보기 → 저장.
/** @param {Tools} tools */
export async function detailEditor(tools) {
  const { api, section, perform, message, updateShop } = tools;
  const view = await readMerch();
  saved = pick(view);
  edits = new Set(view.edits.map((e) => e.kind + "/" + e.key));
  selected ||= saved.order[0] ?? products[0]?.id ?? "";
  if (draft?.id !== selected) draft = fresh(selected);
  asking = "";
  saving = false;

  // 미리보기는 한 번만 만든다. 편집할 때마다 다시 그리면 iframe이 새로 불러와진다
  const frame = /** @type {HTMLIFrameElement} */ (
    h("iframe", {
      src: "/?preview#product/" + selected,
      title: "상품 상세 미리보기 (저장 전 편집 내용)",
      loading: "eager",
    })
  );
  const postDraft = () => {
    if (!draft) return;
    const merch = shopMerch(saved);
    merch.detail[selected] = clone(draft.detail);
    merch.pairs[selected] = clone(draft.pairs);
    frame.contentWindow?.postMessage(
      {
        type: "afternoon.merch-draft",
        merch,
        anchor: ".specs",
        route: "product/" + selected,
      },
      location.origin,
    );
  };
  if (onPreviewMessage) window.removeEventListener("message", onPreviewMessage);
  onPreviewMessage = (e) => {
    /** @type {unknown} */
    const raw = e.data;
    const data = /** @type {{ type?: unknown } | null} */ (raw);
    if (
      e.origin === location.origin &&
      e.source === frame.contentWindow &&
      data?.type === "afternoon.preview-ready"
    )
      postDraft();
  };
  window.addEventListener("message", onPreviewMessage);

  const editHost = h("div", { class: "homeMerchEdit" });
  const footHost = h("div", { class: "homeMerchFoot" });
  section(
    "상품 상세 편성",
    h(
      "p",
      { class: "lead" },
      "상품을 골라 상세 화면 아래쪽 영역의 순서와 표시, 함께 곁들이면 좋은 상품을 고릅니다. 편집한 내용은 미리보기에만 보이고, ‘이 상품 편성 저장’을 누르면 열려 있는 그 상품 상세에 바로 반영됩니다.",
    ),
    h(
      "div",
      { class: "homeMerch" },
      editHost,
      h(
        "aside",
        { class: "homePreview", "aria-label": "상품 상세 미리보기" },
        h("h2", {}, "상품 상세 미리보기"),
        h(
          "p",
          { class: "lead" },
          "저장 전 편집 내용입니다. 점선 상자는 미리보기에만 보입니다.",
        ),
        frame,
      ),
      footHost,
    ),
  );
  draw();

  /** @param {string} text */
  async function reload(text) {
    const next = await readMerch();
    saved = pick(next);
    edits = new Set(next.edits.map((e) => e.kind + "/" + e.key));
    draft = fresh(selected);
    notice = text;
    updateShop();
    draw();
  }
  /** @param {string} id */
  function switchTo(id) {
    selected = id;
    draft = fresh(id);
    asking = "";
    notice = "";
    savedLines = [];
    draw();
  }
  function touch() {
    notice = "";
    draw();
  }

  function draw() {
    if (!draft) return;
    const current = draft;
    const focus = /** @type {HTMLElement | null} */ (document.activeElement)
      ?.dataset.focus;
    const scroll = window.scrollY;
    const p = productOf(selected);
    const rows = changes(current);
    const dirty = rows.length > 0;

    // 상품 선택. 저장하지 않은 변경이 있으면 바로 옮기지 않고 묻는다
    const select = /** @type {HTMLSelectElement} */ (
      h(
        "select",
        {
          id: "detailProduct",
          "data-focus": "product",
          onchange: () => {
            const next = select.value;
            if (!dirty) {
              switchTo(next);
              return;
            }
            select.value = selected;
            asking = next;
            draw();
          },
        },
        saved.order.map((id) => {
          const x = productOf(id);
          const edited = edits.has("detail/" + id) || edits.has("pairs/" + id);
          return h(
            "option",
            { value: id, selected: id === selected },
            `${x.name} · ${brandName(x)}${edited ? " · 편성됨" : ""}`,
          );
        }),
      )
    );
    const ask = asking
      ? h(
          "div",
          { class: "switchAsk", role: "group", "aria-labelledby": "detailAsk" },
          h(
            "p",
            { id: "detailAsk" },
            `저장하지 않은 변경이 있습니다. ${productName(asking)}(으)로 바꾸면 ${p.name}의 변경이 사라집니다.`,
          ),
          h(
            "div",
            { class: "actions" },
            h(
              "button",
              {
                type: "button",
                "data-focus": "ask:go",
                onclick: () => {
                  switchTo(asking);
                },
              },
              "변경 버리고 이동",
            ),
            h(
              "button",
              {
                type: "button",
                class: "primary",
                "data-focus": "ask:stay",
                onclick: () => {
                  asking = "";
                  draw();
                  focusOn("#detailProduct");
                },
              },
              "이 상품 계속 편집",
            ),
          ),
        )
      : null;

    // 영역 순서와 표시. 사진·옵션·가격·구매는 맨 위에 고정한 줄로만 보인다
    const list = h(
      "ol",
      { class: "rows detailRows" },
      h("li", { class: "fixed" }, h("span", {}, "사진·옵션·가격·구매 (고정)")),
    );
    const shown = current.detail;
    for (const s of [
      ...detailSections
        .filter((x) => shown.includes(x.id))
        .sort((a, b) => shown.indexOf(a.id) - shown.indexOf(b.id)),
      ...detailSections.filter((x) => !shown.includes(x.id)),
    ]) {
      const i = shown.indexOf(s.id);
      const visible = i >= 0;
      /** @param {number} delta */
      const move = (delta) => () => {
        const other = shown[i + delta];
        if (other === undefined) return;
        shown[i + delta] = s.id;
        shown[i] = other;
        touch();
      };
      list.append(
        h(
          "li",
          { class: visible ? false : "hiddenRow" },
          h(
            "label",
            {},
            h("input", {
              type: "checkbox",
              checked: visible,
              "aria-label": s.label + " 표시",
              "data-focus": `show:${s.id}`,
              onchange: () => {
                if (visible) shown.splice(i, 1);
                else shown.push(s.id);
                touch();
              },
            }),
            h(
              "span",
              {},
              s.label,
              visible ? null : " ",
              visible ? null : h("small", { class: "tag" }, "숨김"),
            ),
          ),
          h(
            "span",
            { class: "movers" },
            h(
              "button",
              {
                type: "button",
                "aria-label": s.label + " 위로",
                disabled: !visible || i === 0,
                "data-focus": `move:${s.id}:up`,
                onclick: move(-1),
              },
              "↑",
            ),
            h(
              "button",
              {
                type: "button",
                "aria-label": s.label + " 아래로",
                disabled: !visible || i === shown.length - 1,
                "data-focus": `move:${s.id}:down`,
                onclick: move(1),
              },
              "↓",
            ),
          ),
        ),
      );
    }

    editHost.replaceChildren(
      h(
        "div",
        { class: "field" },
        h("label", { for: "detailProduct" }, "상품"),
        select,
        h(
          "small",
          { class: "hint" },
          "저장하지 않은 변경은 상품을 바꾸면 사라집니다. 바꾸기 전에 묻습니다.",
        ),
      ),
      ask ?? "",
      h(
        "section",
        { class: "merchProduct" },
        h("h2", {}, "편집 중: " + p.name),
        h("p", { class: "lead" }, brandName(p) + " · " + priceLabel(p)),
        h("h3", {}, "영역 순서와 표시"),
        h(
          "p",
          { class: "lead" },
          "위에서부터 상세 화면에 보이는 순서입니다. 체크를 끄면 상점 상세에서 숨깁니다.",
        ),
        list,
        h("h3", {}, "함께 곁들이면 좋은 상품 (3개까지)"),
        picker({
          id: "detail-pairs-" + p.id,
          items: products
            .filter((x) => x.id !== p.id)
            .map((x) => ({
              key: x.id,
              label: x.name,
              note: brandName(x) + " · " + priceLabel(x),
              group: brandName(x),
            })),
          chosen: current.pairs,
          min: 0,
          max: 3,
          noun: "연결 상품",
          onChange: touch,
        }),
      ),
    );

    // 저장 전 변경 요약과 저장. 결과는 같은 자리에 남는다
    const bad = problems(rows);
    const saveButton = /** @type {HTMLButtonElement} */ (
      h(
        "button",
        {
          type: "button",
          class: "primary",
          "data-focus": "save",
          disabled: saving || !dirty || bad.length > 0,
        },
        saving ? "저장 중…" : "이 상품 편성 저장",
      )
    );
    const cancelButton = h(
      "button",
      {
        type: "button",
        "data-focus": "cancel",
        disabled: saving || !dirty,
        onclick: () => {
          draft = fresh(selected);
          touch();
        },
      },
      "변경 취소",
    );
    const result = h(
      "div",
      { class: "notice-line", role: "status", tabindex: "-1" },
      notice ? h("p", {}, notice) : null,
      notice && savedLines.length
        ? h(
            "ul",
            {},
            savedLines.map((line) => h("li", {}, line)),
          )
        : null,
    );
    // 저장 중에는 화면이 inert이고 버튼도 잠근다. 실패하면 초안을 그대로 두고 다시 누를 수 있다
    saveButton.onclick = async () => {
      if (saving) return;
      saving = true;
      saveButton.disabled = true;
      saveButton.textContent = "저장 중…";
      await perform(async () => {
        try {
          await api("merch", {
            changes: rows.map(({ kind, key, value }) => ({ kind, key, value })),
          });
        } finally {
          saving = false;
        }
        savedLines = rows.map((r) => r.line);
        await reload(
          `${p.name} 편성을 저장했습니다. 열린 상품 상세에 바로 반영됩니다.`,
        );
      }, "상품 상세 편성을 저장하는 중입니다.");
      if (draft && !changes(draft).length) focusOn(".merchSave [role=status]");
      else {
        saveButton.disabled = false;
        saveButton.textContent = "이 상품 편성 저장";
        saveButton.focus();
      }
    };

    const hasSaved = edits.has("detail/" + p.id) || edits.has("pairs/" + p.id);
    const resetButton = h(
      "button",
      {
        type: "button",
        "data-focus": "reset",
        disabled: !hasSaved || dirty,
        title: !hasSaved
          ? "이미 기본 배치입니다"
          : dirty
            ? "저장하지 않은 변경이 있습니다. 먼저 저장하거나 변경 취소를 눌러 주세요"
            : false,
        onclick: () =>
          perform(async () => {
            await api("merch/reset", {
              targets: ["detail", "pairs"].map((kind) => ({
                kind,
                key: p.id,
              })),
            });
            savedLines = [];
            await reload(
              `${p.name} 배치를 기본값으로 되돌렸습니다. 열린 상품 상세에 바로 반영됩니다.`,
            );
          }),
      },
      "이 상품 배치 되돌리기",
    );

    footHost.replaceChildren(
      h(
        "section",
        { class: "merchSave" },
        h("h2", {}, "저장 전 변경 요약"),
        h("p", { class: "saveTarget" }, h("b", {}, "저장 대상: " + p.name)),
        h(
          "ul",
          {},
          rows.length
            ? rows.map((r) => h("li", {}, r.line))
            : h("li", { class: "empty" }, "변경한 내용이 없습니다."),
        ),
        h(
          "ul",
          { class: "problems", role: "alert" },
          bad.map((line) => h("li", {}, line)),
        ),
        h("div", { class: "actions" }, saveButton, cancelButton),
        result,
      ),
      h(
        "section",
        { class: "merchReset" },
        h("h2", {}, "기본 배치로 되돌리기"),
        h(
          "p",
          {},
          `${p.name}의 영역 순서·표시와 연결 상품만 처음 배치로 돌립니다. 다른 상품과 홈 편성은 그대로입니다.`,
        ),
        h("div", { class: "actions" }, resetButton),
      ),
    );
    postDraft();
    window.scrollTo(0, scroll);
    if (focus) focusOn(`[data-focus="${CSS.escape(focus)}"]`);
    message.textContent = "";
  }
}
