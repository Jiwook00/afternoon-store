// 오후상점 상점 화면.
// - 판매 조건(가격·옵션·온도대)은 @afternoon/catalog, 재고·판매 상태·주문은 상점 세션 API(/api/shop/view).
// - 편성(배너, 오후 한 상, 홈 영역 순서, 함께 곁들이면 좋은, 한 줄 소개, 배지, 진열 순서)은 편성 API(/api/shop/merch)에서 읽는다.
//   하드코딩하지 않으므로 관리자에서 MD가 바꾸면 상점에 그대로 반영된다.
// - 이미지는 public/img/에 파일이 있으면 보이고, 없으면 브랜드 바탕색 판이 남는다.
import {
  newId,
  currentSession,
  sessionKey,
  sessionStorageKey,
} from "./session.js";
import { mountFreshStart } from "./fresh-start.js";
import {
  products,
  brands,
  art,
  quote,
  shipping,
  addresses,
  deliveryNotes,
  imagePath,
  merchDefaults,
  detailSections,
  bannerOf,
  bannerImages,
  stores,
  storesOf,
  canPickup,
  pickupSlots,
} from "@afternoon/catalog";

const main = document.querySelector("main");
const money = (value) => value.toLocaleString("ko-KR") + "원";
// 편성 문구는 관리자 입력이라 화면에 넣기 전에 반드시 이스케이프한다.
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const session = currentSession();
const storageKey = sessionStorageKey("afternoon.cart.v1", session);
const pendingKey = sessionStorageKey("afternoon.pending.v1", session);
const updateKey = "afternoon.shop-update.v1";
const choiceKey = "afternoon.checkout-choice.v1";
// 받는 방법(택배 배송 / 매장 픽업)은 장바구니에서 고르고 주문서까지 이어진다.
const receiveKey = sessionStorageKey("afternoon.receive.v1", session);
const adminOrderUrl = (id) => "/admin.html?order=" + encodeURIComponent(id);
const defaults = new Map(
  products.flatMap((p) => p.variants.map((v) => [v, v.stock])),
);
// 말차 진하기 색. 상품 사진의 가루 색과 같다.
const strength = { level1: "#c9d3a3", level3: "#8fa25e", level5: "#4f6a35" };

let lines = [];
let merch = structuredClone(merchDefaults);
// 관리자 홈·상품 상세 편성의 미리보기(/?preview). 관리자 창이 보낸 저장 전 초안을 저장된 편성 대신 쓰고, 같은 코드로 그린다.
// 미리보기 안의 링크·버튼은 움직이지 않고 Tab으로도 들어가지 않는다.
const preview =
  new URLSearchParams(location.search).has("preview") &&
  window.parent !== window;
let draftMerch = null;

const productById = (id) => products.find((p) => p.id === id);
const brandOf = (p) => brands.find((b) => b.id === p.brand);
const sku = (key) => {
  const [pid, vid] = String(key).split("/");
  const product = productById(pid);
  return { key, product, variant: product?.variants.find((v) => v.id === vid) };
};
const available = (p) => p.variants.some((v) => v.stock > 0);
const visible = () =>
  merch.order.map(productById).filter((p) => p && p.sale !== "숨김");
const isCold = (p) => p?.temp === "냉장";

// ── 매장 픽업 ────────────────────────────────────────────────────────────
// 매장은 한 곳이다(결정 022). 받을 수 있는 상품과 픽업 시간은 서버와 같은 catalog 함수로 정한다.
const pickupStore = stores.find((s) =>
  s.activities.some((a) => a.id === "pickup"),
);
const pickupBrands = () =>
  brands
    .filter((b) => pickupStore.brands.includes(b.id))
    .map((b) => b.name)
    .join("·");
const cannotPickup = () =>
  lines.filter((l) => !canPickup(pickupStore, l.product));
const wantsPickup = () => localStorage.getItem(receiveKey) === "pickup";
// 매장 픽업을 골랐어도 받을 수 없는 상품이 섞이면 택배 배송이다.
const receiving = () =>
  wantsPickup() && lines.length && !cannotPickup().length
    ? "pickup"
    : "delivery";
const seoulDay = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
// "2026-12-03T19:30+09:00" → { day: "내일", date: "12월 3일 (목)", time: "19:30" }
function pickupWhen(at, now = new Date()) {
  const day = at.slice(0, 10);
  return {
    day:
      day === seoulDay(now)
        ? "오늘"
        : day === seoulDay(new Date(now.getTime() + 86_400_000))
          ? "내일"
          : "",
    date: new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      weekday: "short",
    }).format(new Date(at)),
    time: at.slice(11, 16),
  };
}
// 픽업 번호는 새로 발급하지 않고 주문번호 앞 4자리를 대문자로 보여 준다(결정 022).
const pickupNumber = (id) => id.slice(0, 4).toUpperCase();
// 픽업 주문의 고객 표시. DB 상태(결제완료·픽업대기·수령완료)와 고객 문구가 다르다.
const pickupStages = [
  ["결제완료", "픽업 준비중"],
  ["픽업대기", "픽업 대기"],
  ["수령완료", "수령 완료"],
];
const stageLabel = (o) =>
  (o.receipt.pickup && new Map(pickupStages).get(o.stage)) || o.stage;

// ── 장바구니 저장 ────────────────────────────────────────────────────────
function restore() {
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    stored = {};
  }
  lines = [];
  for (const product of products)
    for (const variant of product.variants) {
      const key = product.id + "/" + variant.id;
      const qty = stored?.[key];
      if (Number.isInteger(qty) && qty > 0)
        lines.push({ key, product, variant, qty });
    }
  count();
}
function count() {
  document.querySelector("#count").textContent = lines.reduce(
    (n, line) => n + line.qty,
    0,
  );
}
function save() {
  localStorage.setItem(
    storageKey,
    JSON.stringify(
      Object.fromEntries(lines.map((line) => [line.key, line.qty])),
    ),
  );
  count();
}
// 재고 안에서만 담는다. 담은 수량을 돌려준다(0이면 못 담음).
function addToCart(product, variant, qty) {
  const existing = lines.find((l) => l.variant === variant);
  const room = variant.stock - (existing?.qty || 0);
  const added = Math.min(qty, room);
  if (added < 1) return 0;
  if (existing) existing.qty += added;
  else
    lines.push({
      key: product.id + "/" + variant.id,
      product,
      variant,
      qty: added,
    });
  save();
  return added;
}

// ── 공통 조각 ────────────────────────────────────────────────────────────
// 큰 사진 자리. 화면 폭에 맞는 파일(모바일은 -m)을 고르고, 없으면 데스크톱 파일로 한 번 더 시도한다.
// 그것도 없으면 사진 자리를 지워 아래의 바탕색 판이 보이게 한다.
function photo(src, mobileSrc) {
  const use =
    mobileSrc && matchMedia("(max-width: 760px)").matches ? mobileSrc : src;
  return `<span class="photo"><img src="${use}" alt="" data-photo${use !== src ? ` data-fallback="${src}"` : ""}></span>`;
}
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute("data-photo"))
      return;
    if (img.dataset.fallback) {
      img.src = img.dataset.fallback;
      delete img.dataset.fallback;
    } else img.parentElement.remove();
  },
  true,
);
function priceLabel(p) {
  const prices = p.variants.filter((v) => v.stock).map((v) => v.price);
  if (!prices.length) return "품절";
  return money(Math.min(...prices)) + (new Set(prices).size > 1 ? "~" : "");
}
function card(p) {
  const b = brandOf(p);
  const badge = merch.badges[p.id];
  const meta = [
    isCold(p) ? '<span class="cold">냉장</span>' : "상온",
    p.gift ? "선물 가능" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<a class="card${available(p) ? "" : " soldout"}" href="#product/${p.id}">${art(p)}<span class="cardBrand">${b.name}${badge ? `<span class="badge">${esc(badge)}</span>` : ""}</span><h3>${p.name}</h3><p class="blurb">${esc(merch.blurbs[p.id])}</p><span class="price">${priceLabel(p)}</span><span class="meta">${meta}</span></a>`;
}
function cards(list, cols = "") {
  return list.length
    ? `<div class="cards ${cols}">${list.map(card).join("")}</div>`
    : '<p class="empty">지금 보여 드릴 상품이 없습니다.</p>';
}
function brandTile(b) {
  return `<a class="brandTile" data-brand="${b.id}" href="#brand/${b.id}"><small>${b.category} · ${b.origin}</small><b>${b.name}</b><small>${b.reading}<br>${b.headline}</small></a>`;
}
function sectionHead(title, text = "", link = "") {
  return `<header class="sectionHead"><h2>${title}</h2>${text ? `<p>${text}</p>` : ""}${link}</header>`;
}
function step(qty, max, label = "") {
  return `<div class="step"><button type="button" data-change="-1" aria-label="${label}수량 줄이기" ${qty <= 1 ? "disabled" : ""}>−</button><b>${qty}</b><button type="button" data-change="1" aria-label="${label}수량 늘리기" ${qty >= max ? "disabled" : ""}>+</button></div>`;
}
function options(p, current) {
  return p.variants
    .map(
      (v) =>
        `<option value="${v.id}" ${v === current ? "selected" : ""} ${v.stock ? "" : "disabled"}>${v.label} · ${money(v.price)}${v.stock ? "" : " (품절)"}</option>`,
    )
    .join("");
}
function amounts(r, totalLabel = "결제 금액") {
  return `<dl class="amounts"><dt>상품 금액</dt><dd>${money(r.subtotal)}</dd><dt>배송비</dt><dd>${r.pickup ? "없음 · 매장 픽업" : r.fee ? money(r.fee) : "무료"}</dd><dt class="sum">${totalLabel}</dt><dd class="sum">${money(r.total)}</dd></dl>`;
}

// ── 홈 ──────────────────────────────────────────────────────────────────
// 배너는 MD가 고른 문구·준비된 사진·연결 상품. 따로 편성하지 않았으면 첫 번째 한 상을 따른다(bannerOf).
// 연결 상품이 숨김이면 한 상 목록으로 연결한다.
function hero() {
  const banner = bannerOf(merch);
  const linked = productById(banner.link);
  const product = linked && linked.sale !== "숨김" ? linked : null;
  const image =
    bannerImages.find((i) => i.id === banner.image) || bannerImages[0];
  const panels = product
    ? [product]
    : (merch.sets[0]?.items || [])
        .map(sku)
        .filter((x) => x.product)
        .map((x) => x.product);
  return `<section class="hero" aria-label="홈 배너" data-image="${esc(image.id)}"><div class="heroVisual"><div class="panels">${panels.map(art).join("")}</div>${photo(image.src, image.mobile)}</div>
  <div class="heroText"><span class="eyebrow">${product ? brandOf(product).name : "오늘의 오후 한 상"}</span><h1>${esc(banner.title)}</h1><p>${esc(banner.line)}</p><a class="more" href="${product ? "#product/" + product.id : "#sets"}">${product ? "상품 보기" : "한 상 보기"}</a></div></section>`;
}
function setCard(set) {
  const items = set.items.map(sku).filter((x) => x.variant);
  const total = items.reduce((sum, x) => sum + x.variant.price, 0);
  return `<article class="set"><div class="setArt"><div class="panels">${items.map((x) => art(x.product)).join("")}</div>${photo(imagePath.set(set.id))}</div>
  <h3>${esc(set.title)}</h3><p class="setLine">${esc(set.line)}</p>
  <ul class="setItems">${items
    .map(
      (x) =>
        `<li><a href="#product/${x.product.id}"><small>${brandOf(x.product).name}</small>${x.product.name}${x.product.variants.length > 1 ? " · " + x.variant.label : ""}</a><b class="${x.variant.stock ? "" : "out"}">${x.variant.stock && x.product.sale !== "숨김" ? money(x.variant.price) : "품절"}</b></li>`,
    )
    .join("")}</ul>
  <div class="setFoot"><span>${items.length}가지 · ${money(total)}</span><button type="button" class="button ghost" data-set="${esc(set.id)}">한 상 담기</button></div><p class="feedback" role="status"></p></article>`;
}
function addSet(set, button) {
  const status = button.closest(".set").querySelector("[role=status]");
  const missed = [];
  let added = 0;
  for (const { product, variant } of set.items.map(sku)) {
    if (!variant) continue;
    if (product.sale !== "숨김" && addToCart(product, variant, 1)) added++;
    else
      missed.push(
        product.name + (product.variants.length > 1 ? " " + variant.label : ""),
      );
  }
  status.innerHTML = !added
    ? "지금은 재고가 없어 담지 못했습니다."
    : (missed.length
        ? `${esc(missed.join(", "))}은(는) 품절이라 빼고 ${added}가지를 담았습니다. `
        : `${added}가지를 장바구니에 담았습니다. `) +
      '<a href="#cart">장바구니 보기</a>';
}
// 홈 영역은 MD가 정한 순서(merch.layout)로 놓는다. 소개 문구와 배너는 맨 위에 고정이다.
function home(anchor) {
  const list = visible();
  const sections = {
    sets: () =>
      `<section class="section" id="sets" data-home="sets">${sectionHead("오늘의 오후 한 상", "차 한 잔 옆에 함께 두면 좋은 것끼리, 브랜드를 넘나들어 골랐습니다.")}<div class="sets">${merch.sets.map(setCard).join("")}</div></section>`,
    brands: () =>
      `<section class="section" id="brands" data-home="brands">${sectionHead("브랜드", "말차 디저트와 베이크는 오후상점이 직접 만들고, 버터와 홍차는 산지에서 들여옵니다.")}<div class="brands">${brands.map(brandTile).join("")}</div></section>`,
    gift: () =>
      `<section class="section" data-home="gift">${sectionHead("선물하기 좋은", "상온으로 오래 두고 나눠 먹기 좋은 상자와 틴. 쇼핑백을 함께 보내 드립니다.", '<a class="more" href="#gift">선물 전체</a>')}${cards(list.filter((p) => p.gift))}</section>`,
    all: () =>
      `<section class="section" data-home="all">${sectionHead("전체 상품", `${list.length}가지`)}${cards(list)}</section>`,
  };
  main.innerHTML = `<div class="intro wrap">
    <p>말차 디저트, 프랑스 버터, 실론 홍차, 직접 구운 파운드. 오후의 차 한 상에 올릴 것들을 고르는 편집숍</p>
    <a href="https://github.com/Jiwook00/afternoon-store#처음-보신다면">코드·설계 보기 (GitHub)</a>
  </div>
  ${hero()}<div class="wrap">${merch.layout.map((id) => sections[id]?.() || "").join("")}</div>`;
  for (const button of main.querySelectorAll("[data-set]"))
    button.onclick = () =>
      addSet(
        merch.sets.find((s) => s.id === button.dataset.set),
        button,
      );
  if (anchor) main.querySelector("#" + anchor)?.scrollIntoView();
}
function listPage(kind) {
  const list = visible().filter((p) => kind !== "gift" || p.gift);
  const title = kind === "gift" ? "선물하기 좋은" : "전체 상품";
  const text =
    kind === "gift"
      ? "선물 가능 상품이 담기면 주문서에서 쇼핑백을 무료로 함께 받으실 수 있습니다."
      : "말차 디저트, 버터, 홍차, 베이크를 한곳에서 고릅니다.";
  main.innerHTML = `<div class="wrap"><h1 class="pageTitle">${title} <small>${list.length}가지</small></h1><p class="pageLead">${text}</p>${cards(list)}</div>`;
}

// ── 브랜드관 ─────────────────────────────────────────────────────────────
// 브랜드마다 특성 장치 하나. 상품 특성(진하기, 냉장, 선물 틴, 수입 버터로 굽기)을 화면 구조로 보여 준다.
const devices = {
  "uji-hours": () =>
    `<div class="device"><p class="deviceTitle">진하기를 고릅니다</p><div class="chips">${[
      ["level1", "1단계", "우유에 타서"],
      ["level3", "3단계", "처음이라면"],
      ["level5", "5단계", "물에 진하게"],
    ]
      .map(
        ([id, label, text]) =>
          `<span><i style="background:${strength[id]}"></i>${label}<small>${text}</small></span>`,
      )
      .join(
        "",
      )}</div><a class="more" href="#product/matcha-powder">말차 파우더 진하기 고르기</a></div>`,
  "le-blanc": () =>
    `<div class="device seal"><span class="stamp"><b>0–10℃</b><small>Chilled</small></span><p><b>냉장 포장으로 보냅니다</b><br>버터는 냉장 포장해 같은 주문의 다른 상품과 한 상자에 담아 보냅니다. 배송비는 같습니다.</p></div>`,
  "ceylon-day": () =>
    `<div class="device"><p class="deviceTitle">선물 틴 세 가지</p><div class="tins">${[
      ["#a5583f", "얼 그레이"],
      ["#4a2e22", "실론 블랙"],
      ["#8b9677", "밀크티 블렌드"],
    ]
      .map(
        ([color, name]) =>
          `<span><i style="background:${color}"></i>${name}</span>`,
      )
      .join(
        "",
      )}</div><a class="more" href="#product/tea-gift">선물 틴 3종 보기</a></div>`,
  "afternoon-bake": () =>
    `<a class="device link" href="#brand/le-blanc"><span class="mini" data-brand="le-blanc">Le Blanc</span><p><b>르 블랑 버터로 굽습니다</b><br>오후상점이 프랑스에서 들여오는 발효 버터로 파운드를 굽습니다. <span class="more">Le Blanc 브랜드관</span></p></a>`,
};
function brandPage(b) {
  const list = visible().filter((p) => p.brand === b.id);
  const mobile = imagePath.brand(b.id).replace(/\.jpg$/, "-m.jpg");
  main.innerHTML = `<section class="brandBanner" data-brand="${b.id}" aria-label="${b.name}"><div class="bannerLabel"><b>${b.name}</b><span>${b.reading} · ${b.category}</span></div>${photo(imagePath.brand(b.id), mobile)}</section>
  <div class="wrap"><nav class="crumbs" aria-label="위치"><a href="#shop">오후상점</a><a href="#brands">브랜드</a><span>${b.name}</span></nav>
  <section class="brandPage"><div class="brandWorld" data-brand="${b.id}"><p class="brandName">${b.name}</p><p class="reading">${b.reading} · ${b.category} · ${b.origin}</p><h1>${b.headline}</h1><p class="story">${b.story}</p>
  <dl class="facts">${b.facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>${devices[b.id]?.() || ""}${storesOf(b.id).map(storeArea).join("")}</div>
  <div class="brandGoods"><p class="goodsCount">상품 ${list.length}가지</p>${cards(list, "cols2")}</div></section>
  <section class="section">${sectionHead("다른 브랜드")}<div class="brands compact">${brands
    .filter((x) => x.id !== b.id)
    .map(brandTile)
    .join("")}</div></section></div>`;
}

// ── 매장 ─────────────────────────────────────────────────────────────────
// 가상 매장이다. 매장 영역마다 가상 매장 표시를 두고 주소·지도·전화번호를 쓰지 않는다.
// 문구는 무엇을, 몇 분, 예약이 필요한지만 쓴다. 공간의 인상은 사진 한 장이 맡는다.
const virtualStore = "가상 매장 · 방문할 수 없습니다";
// 브랜드관 특성 장치 아래 '매장에서'. 매장에 자리가 있는 브랜드에만 그린다(storesOf)
function storeArea(s) {
  const head = "storeArea-" + s.id;
  return `<section class="storeArea" aria-labelledby="${head}"><h2 id="${head}">매장에서</h2>
  <p class="storeName"><b>${s.name}</b><span class="virtual">${virtualStore}</span></p>
  <ul class="storeDoes">${s.activities.map((a) => `<li><b>${a.title}</b><span>${a.summary}</span></li>`).join("")}</ul>
  <a class="more" href="#store/${s.id}">매장 안내 보기</a></section>`;
}
// 읽는 순서는 가상 매장 표시 → 사진 한 장 → 운영 시간 → 자리 안내 → 하는 것 → 픽업·시음 예약 버튼(F16).
// 매장 픽업 주문은 매장 픽업을 고른 장바구니로 간다. 시음 예약은 기능이 붙기 전까지 버튼 자리만 두고 '준비 중'으로 표시한다.
function storePage(s) {
  const linked = brands.filter((b) => s.brands.includes(b.id));
  const home = linked[0];
  const pickup = products.filter(
    (p) => s.brands.includes(p.brand) && p.sale !== "숨김",
  );
  const mobile = imagePath.store(s.id).replace(/\.jpg$/, "-m.jpg");
  const facts = (list) =>
    `<dl class="storeFacts">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  main.innerHTML = `<div class="wrap storePage" data-brand="${home?.id ?? ""}"><nav class="crumbs" aria-label="위치"><a href="#shop">오후상점</a>${home ? `<a href="#brand/${home.id}">${home.name}</a>` : ""}<span>${s.name}</span></nav>
  <header class="storeHead"><h1>${s.name}</h1><p>${s.line}</p><p class="virtual" data-store-part="virtual">${virtualStore}<small>포트폴리오용 매장이라 주소·지도·전화번호가 없습니다.</small></p></header>
  <div class="storePhoto" data-store-part="photo"><span class="storePlate" aria-hidden="true">${s.name}</span>${photo(imagePath.store(s.id), mobile)}</div>
  <div class="storeInfo"><section data-store-part="hours" aria-labelledby="storeHours"><h2 id="storeHours">운영 시간</h2>${facts(s.hours)}</section>
  <section data-store-part="spots" aria-labelledby="storeSpots"><h2 id="storeSpots">자리 안내</h2><div class="floor"><ol aria-label="자리 안내">${s.spots
    .map(
      (spot) =>
        `<li><small>${spot.where}</small><b>${spot.name}</b><span>${spot.note}</span></li>`,
    )
    .join("")}</ol><span class="door">입구</span></div></section></div>
  <section class="storeDo" data-store-part="activities" aria-labelledby="storeDo"><h2 id="storeDo">매장에서 하는 것</h2><div class="activities">${s.activities
    .map(
      (a) =>
        `<article class="activity"><h3>${a.title}</h3><p>${a.detail}</p>${facts(a.facts)}${a.id === "pickup" ? `<p class="pickupGoods"><small>받을 수 있는 상품</small>${pickup.map((p) => `<a href="#product/${p.id}">${p.name}</a>`).join("")}</p>` : ""}</article>`,
    )
    .join("")}</div></section>
  <div class="activities storeActions" data-store-part="actions">${s.activities.map((a) => (a.id === "pickup" ? `<p><a class="button primary block" href="#cart" data-receive="pickup">${a.action}</a><small>받을 수 있는 상품을 담고 픽업 시간을 고릅니다</small></p>` : `<p><button type="button" class="button primary block" disabled>${a.action}</button><small>준비 중</small></p>`)).join("")}</div>
  ${linked.map((b) => `<a class="brandBand" data-brand="${b.id}" href="#brand/${b.id}"><b>${b.name}</b><span class="more">브랜드관 보기</span></a>`).join("")}</div>`;
  const toPickup = main.querySelector("[data-receive=pickup]");
  if (toPickup)
    toPickup.onclick = () => localStorage.setItem(receiveKey, "pickup");
}

// ── 상품 상세 ────────────────────────────────────────────────────────────
let refreshDetail;
// 편성(배지·함께 곁들이면 좋은·상세 영역 순서)은 MD가 관리자에서 바꾸면 이 화면에서도 바로 다시 그린다.
function badgeHtml(p) {
  const badge = merch.badges[p.id];
  return badge ? `<span class="badge">${esc(badge)}</span>` : "";
}
function pairsSection(p) {
  const pairs = (merch.pairs[p.id] || [])
    .map(productById)
    .filter((x) => x && x.sale !== "숨김");
  return pairs.length
    ? `<section class="section pairs" data-detail="pairs">${sectionHead("함께 곁들이면 좋은")}${cards(pairs, "cols3")}</section>`
    : "";
}
function storySection(p) {
  const b = brandOf(p);
  return `<a class="brandBand" data-detail="story" data-brand="${b.id}" href="#brand/${b.id}"><b>${b.name}</b><span>${b.headline}</span><span class="more">브랜드관 보기</span></a>`;
}
// 구매 영역 아래 영역(함께 곁들이면 좋은·브랜드 이야기)은 상품마다 MD가 정한 순서로 그리고, 빠진 영역은 숨긴다.
// 관리자 미리보기에서는 숨긴 영역과 상품이 없어 비는 영역 자리에 점선 상자를 둔다(상점에는 없다).
function detailMore(p) {
  const shown = merch.detail[p.id] ?? merchDefaults.detail[p.id] ?? [];
  const draw = { pairs: pairsSection, story: storySection };
  const note = (text) => `<p class="previewHidden">${text}</p>`;
  return [
    ...shown.map(
      (id) =>
        draw[id]?.(p) ||
        (preview && id === "pairs"
          ? note(
              "함께 곁들이면 좋은: 고른 상품이 없어 상점에는 보이지 않습니다",
            )
          : ""),
    ),
    ...(preview
      ? detailSections
          .filter((s) => !shown.includes(s.id))
          .map((s) => note(`숨긴 영역: ${s.label} · 상점에는 보이지 않습니다`))
      : []),
  ].join("");
}
function optionRows(p, current) {
  return p.variants
    .map(
      (v) =>
        `<button type="button" role="radio" aria-checked="${v === current}" data-variant="${v.id}" ${v.stock ? "" : "disabled"}>${strength[v.id] ? `<i style="background:${strength[v.id]}"></i>` : ""}<span>${v.label}</span><small>${v.stock ? (v.stock <= 3 ? v.stock + "개 남음" : "") : "품절"}</small><b>${money(v.price)}</b></button>`,
    )
    .join("");
}
function detail(p) {
  const b = brandOf(p);
  // 말차 진하기는 안내 문구("처음이라면 3단계")에 맞춰 3단계를 먼저 고른다.
  let variant =
    p.variants.find((v) => v.id === "level3" && v.stock) ||
    p.variants.find((v) => v.stock) ||
    p.variants[0];
  let qty = 1;
  main.innerHTML = `<div class="wrap"><nav class="crumbs" aria-label="위치"><a href="#shop">오후상점</a><a href="#brand/${b.id}">${b.name}</a><span>${p.name}</span></nav>
  <section class="detail"><div class="detailArt">${art(p)}</div><div class="detailInfo" data-brand="${b.id}">
  <a class="detailBrand" href="#brand/${b.id}">${b.name}</a><h1>${p.name}</h1><p class="english">${p.english}${badgeHtml(p)}</p>
  <p class="detailPrice">${priceLabel(p)}</p><p class="note">${p.note}</p>
  ${p.variants.length > 1 ? `<div class="options" role="radiogroup" aria-label="${p.id.startsWith("matcha") ? "진하기" : "구성"} 선택">${optionRows(p, variant)}</div>` : ""}
  ${p.guide ? `<p class="guide">${p.guide}</p>` : ""}<p class="stock" id="stock" role="status"></p>
  <div class="buy"><div id="quantity"></div><p class="total"><span>합계</span><b id="price"></b></p><button type="button" class="button primary" id="add">장바구니에 담기</button></div>
  <p class="feedback" id="feedback" role="status"></p>
  <dl class="specs"><dt>배송</dt><dd>${isCold(p) ? '<span class="cold">냉장</span> · 냉장 포장으로 한 상자 발송' : "상온 택배"} · ${money(shipping.threshold)} 이상 무료배송</dd>
  <dt>보관</dt><dd>${p.storage}</dd><dt>소비기한</dt><dd>${p.shelf}</dd><dt>원산지·제조</dt><dd>${b.source}</dd>${p.gift ? "<dt>선물</dt><dd>선물 가능 · 주문서에서 쇼핑백 무료 선택</dd>" : ""}</dl>
  </div></section>
  <div class="detailMore">${detailMore(p)}</div></div>`;
  const status = main.querySelector("#feedback");
  function update() {
    const inCart = lines.find((l) => l.variant === variant)?.qty || 0;
    const room = Math.max(0, variant.stock - inCart);
    qty = Math.max(1, Math.min(qty, room || 1));
    const add = main.querySelector("#add");
    add.textContent = !available(p)
      ? "품절"
      : !variant.stock
        ? "선택한 구성 품절"
        : room
          ? "장바구니에 담기"
          : "재고만큼 담았습니다";
    add.disabled = !room;
    main.querySelector("#stock").textContent = [
      !variant.stock
        ? "품절"
        : variant.stock <= 3
          ? `${variant.stock}개 남았습니다`
          : "",
      inCart ? `장바구니에 ${inCart}개` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    main.querySelector("#quantity").innerHTML = step(qty, room);
    main.querySelector("#price").textContent = money(variant.price * qty);
  }
  const picker = main.querySelector(".options");
  if (picker)
    picker.onclick = (e) => {
      const button = e.target.closest("[data-variant]");
      if (!button || button.disabled) return;
      variant = p.variants.find((v) => v.id === button.dataset.variant);
      for (const row of picker.children)
        row.setAttribute("aria-checked", row === button);
      qty = 1;
      status.textContent = "";
      update();
    };
  main.querySelector("#quantity").onclick = (e) => {
    const change = e.target.closest("[data-change]")?.dataset.change;
    if (change) {
      qty += Number(change);
      update();
    }
  };
  main.querySelector("#add").onclick = () => {
    const added = addToCart(p, variant, qty);
    status.innerHTML = added
      ? `${p.variants.length > 1 ? variant.label + " " : ""}${added}개를 담았습니다. <a href="#cart">장바구니 보기</a>`
      : "재고가 부족해 담지 못했습니다.";
    qty = 1;
    update();
  };
  refreshDetail = () => {
    main.querySelector(".english .badge")?.remove();
    main
      .querySelector(".english")
      .insertAdjacentHTML("beforeend", badgeHtml(p));
    main.querySelector(".detailMore").innerHTML = detailMore(p);
    if (picker) {
      if (!variant.stock) variant = p.variants.find((v) => v.stock) || variant;
      picker.innerHTML = optionRows(p, variant);
    }
    update();
  };
  update();
}

// ── 장바구니 ─────────────────────────────────────────────────────────────
// 무료배송까지 남은 금액에 맞춰 한 줄 제안. 추천 알고리즘이 아니라 장바구니 상품의 편성 pairs(MD가 고른 연결)에서 고른다.
function suggestion(remaining) {
  const inCart = new Set(lines.map((l) => l.product.id));
  const pick = (ids) => {
    const candidates = [...new Set(ids)]
      .filter((id) => !inCart.has(id))
      .map(productById)
      .filter((p) => p && p.sale === "판매중" && available(p))
      .map((product) => ({
        product,
        variant: product.variants
          .filter((v) => v.stock)
          .sort((a, b) => a.price - b.price)[0],
      }));
    return (
      candidates.find((c) => c.variant.price >= remaining) || candidates[0]
    );
  };
  // 연결 상품 안에서 남은 금액을 채우는 것을 먼저, 없으면 연결 상품 중 첫 번째. 연결이 다 담겼을 때만 진열 순서에서 고른다.
  return (
    pick(lines.flatMap((l) => merch.pairs[l.product.id] || [])) ||
    pick(merch.order)
  );
}
function lineRow({ product: p, variant: v, key, qty }) {
  const tags = [
    brandOf(p).name,
    isCold(p) ? '<span class="cold">냉장</span>' : "",
    p.gift ? "선물 가능" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<li class="lineItem" data-key="${key}"><a class="thumb" href="#product/${p.id}" tabindex="-1">${art(p)}</a><div class="lineBody"><span class="cardBrand">${tags}</span><a class="lineName" href="#product/${p.id}">${p.name}</a>
  ${p.variants.length > 1 ? `<select aria-label="${p.name} 구성 변경">${options(p, v)}</select>` : ""}
  <div class="lineFoot">${step(qty, v.stock, p.name + " ")}<b>${money(qty * v.price)}</b></div>${qty > v.stock ? `<small class="warn">남은 재고 ${v.stock}개. 수량을 줄여 주세요.</small>` : ""}</div>
  <button type="button" class="textLink remove">삭제</button></li>`;
}
// 받는 방법. 매장에서 받을 수 없는 상품이 섞이면 매장 픽업을 막고 그 상품과 이유를 보여 준다(F17).
function receiveChoice(pickup) {
  const blocked = [...new Set(cannotPickup().map((l) => l.product.name))];
  return `<fieldset class="receive"><legend>받는 방법</legend>
  <label class="check"><input type="radio" name="receive" value="delivery"${pickup ? "" : " checked"}><span>택배 배송<small>배송비 ${money(shipping.fee)} · ${money(shipping.threshold)} 이상 무료</small></span></label>
  <label class="check"><input type="radio" name="receive" value="pickup"${pickup ? " checked" : ""}${blocked.length ? " disabled" : ""}><span>매장 픽업<small>${pickupStore.name} · 배송비 없음</small></span></label>
  ${blocked.length ? `<p class="receiveBlocked">매장에서 받을 수 없는 상품: ${blocked.join(", ")}. ${pickupBrands()} 상품만 매장에서 받을 수 있습니다.</p>` : ""}</fieldset>`;
}
function cart() {
  if (!lines.length) {
    const goods = wantsPickup()
      ? `<p class="pickupGoods"><small>매장에서 받을 수 있는 상품</small>${products
          .filter((p) => canPickup(pickupStore, p) && p.sale !== "숨김")
          .map((p) => `<a href="#product/${p.id}">${p.name}</a>`)
          .join("")}</p>`
      : "";
    main.innerHTML = `<div class="wrap narrow"><h1 class="pageTitle">장바구니</h1><p class="empty">장바구니가 비어 있습니다.</p>${goods}<a class="button" href="#sets">오늘의 오후 한 상 보기</a></div>`;
    return;
  }
  const pickup = receiving() === "pickup";
  const totals = { ...quote(lines, { pickup }), pickup };
  const remaining = pickup
    ? 0
    : Math.max(0, shipping.threshold - totals.subtotal);
  const pick = remaining && suggestion(remaining);
  const short = lines.some((l) => l.qty > l.variant.stock);
  main.innerHTML = `<div class="wrap"><h1 class="pageTitle">장바구니 <small>${lines.reduce((n, l) => n + l.qty, 0)}개</small></h1><div class="basket"><section>
  ${lines.some((l) => isCold(l.product)) ? '<p class="coldNote"><span class="cold">냉장</span>냉장 상품이 있어 냉장 포장으로 한 상자에 함께 보냅니다. 배송비는 같습니다.</p>' : ""}
  <ul class="lines">${lines.map(lineRow).join("")}</ul><p class="feedback" id="feedback" role="status"></p></section>
  <aside class="summary">${receiveChoice(pickup)}${pickup ? "" : `<div class="freeShip"><b>${remaining ? money(remaining) + " 더 담으면 무료배송" : "무료배송으로 보내 드립니다"}</b><span class="meter"><i style="width:${Math.min(100, (totals.subtotal / shipping.threshold) * 100)}%"></i></span><small>${money(shipping.threshold)} 이상 무료배송</small></div>`}
  ${pick ? `<div class="suggest"><small>함께 곁들이면 좋은</small><a href="#product/${pick.product.id}">${art(pick.product)}<span>${pick.product.name}${pick.product.variants.length > 1 ? " · " + pick.variant.label : ""}<b>${money(pick.variant.price)}</b></span></a><button type="button" class="button ghost small" id="suggest">담기</button></div>` : ""}
  ${amounts(totals, "결제 예정 금액")}${short ? '<p class="warn">재고가 부족한 상품의 수량을 줄여 주세요.</p>' : '<a class="button primary block" href="#checkout">주문하기</a>'}</aside></div></div>`;
  for (const radio of main.querySelectorAll("[name=receive]"))
    radio.onchange = () => {
      localStorage.setItem(receiveKey, radio.value);
      cart();
    };
  if (pick)
    main.querySelector("#suggest").onclick = () => {
      addToCart(pick.product, pick.variant, 1);
      cart();
    };
  for (const item of main.querySelectorAll(".lineItem")) {
    const line = lines.find((l) => l.key === item.dataset.key);
    item.querySelector(".remove").onclick = () => {
      lines = lines.filter((l) => l !== line);
      save();
      cart();
    };
    const picker = item.querySelector("select");
    if (picker)
      picker.onchange = (e) => {
        const next = line.product.variants.find((v) => v.id === e.target.value);
        const existing = lines.find((l) => l.variant === next);
        if (line.qty + (existing?.qty || 0) > next.stock) {
          e.target.value = line.variant.id;
          main.querySelector("#feedback").textContent =
            "바꿀 구성의 재고는 " +
            next.stock +
            "개입니다. 수량을 줄여 주세요.";
          return;
        }
        if (existing) {
          existing.qty += line.qty;
          lines = lines.filter((l) => l !== line);
        } else {
          line.variant = next;
          line.key = line.product.id + "/" + next.id;
        }
        save();
        cart();
      };
    item.querySelector(".step").onclick = (e) => {
      const change = e.target.closest("[data-change]")?.dataset.change;
      if (change) {
        line.qty += Number(change);
        save();
        cart();
      }
    };
  }
}

// ── 주문서와 결제 ────────────────────────────────────────────────────────
const errorText = (error) =>
  error?.message === "Failed to fetch"
    ? "서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요."
    : error?.message || "요청을 처리하지 못했습니다.";
async function api(path, body) {
  const response = await fetch("/api/shop/" + path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: { "x-shop-session": session, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Object.assign(Error(error.message || "요청을 처리하지 못했습니다."), {
      code: error.code,
    });
  }
  return response.json();
}
function miniItems(items) {
  return `<ul class="miniItems">${items
    .map(
      (i) =>
        `<li><span>${isCold(sku(i.key).product) ? '<span class="cold">냉장</span> ' : ""}${esc(i.name)}<small>${esc(i.label)} · ${i.qty}개</small></span><b>${money(i.price * i.qty)}</b></li>`,
    )
    .join("")}</ul>`;
}
const receiptItems = () =>
  lines.map((l) => ({
    key: l.key,
    name: l.product.name,
    label: l.variant.label,
    price: l.variant.price,
    qty: l.qty,
  }));
const orderName = () =>
  lines[0].product.name + (lines.length > 1 ? ` 외 ${lines.length - 1}건` : "");
// 지금 고를 수 있는 픽업 시간. 날짜마다 묶고, 항목은 "내일 19:30"처럼 읽힌다.
function slotOptions() {
  const now = new Date();
  const days = new Map();
  for (const at of pickupSlots(pickupStore, now)) {
    const when = pickupWhen(at, now);
    const key = [when.day, when.date].filter(Boolean).join(" · ");
    days.set(key, [
      ...(days.get(key) || []),
      `<option value="${at}">${when.day || when.date} ${when.time}</option>`,
    ]);
  }
  return [...days]
    .map(
      ([day, list]) => `<optgroup label="${day}">${list.join("")}</optgroup>`,
    )
    .join("");
}
function checkout() {
  if (!lines.length || lines.some((l) => l.qty > l.variant.stock)) {
    main.innerHTML =
      '<div class="wrap narrow"><h1 class="pageTitle">주문서</h1><p class="empty">장바구니의 상품과 재고를 먼저 확인해 주세요.</p><a class="button" href="#cart">장바구니로 이동</a></div>';
    return;
  }
  const pickup = receiving() === "pickup";
  const totals = { ...quote(lines, { pickup }), pickup };
  const cold = lines.some((l) => isCold(l.product));
  const gift = lines.some((l) => l.product.gift);
  const giftBag = gift
    ? '<label class="check"><input type="checkbox" name="giftBag"><span>쇼핑백 함께 받기 <small>무료 · 선물 가능 상품 수만큼 넣어 드립니다</small></span></label>'
    : "";
  const { first, last } = pickupStore.pickup;
  const receive = pickup
    ? `<section class="formBlock" aria-labelledby="pickupHead"><h2 id="pickupHead">매장 픽업</h2><p class="storeName"><b>${pickupStore.name}</b><span class="virtual">${virtualStore}</span></p>
  <label class="field"><span>픽업 시간</span><select name="pickupAt">${slotOptions()}</select></label><p class="hint">주문 1시간 뒤부터 오늘과 내일 ${first}~${last} 중에 고릅니다. 이름 대신 주문 완료 화면의 픽업 번호로 받습니다.</p></section>
  ${giftBag ? `<div class="formBlock"><h2>포장</h2>${giftBag}</div>` : ""}`
    : `<div class="formBlock"><h2>배송</h2><label class="field"><span>받을 곳</span><select name="address">${addresses.map((a) => `<option>${a}</option>`).join("")}</select></label>
  <label class="field"><span>요청사항</span><select name="note">${deliveryNotes.map((n) => `<option>${n}</option>`).join("")}</select></label><p class="hint">실제 개인정보를 받지 않도록 샘플 배송지 중에서 고릅니다.</p></div>
  <div class="formBlock"><h2>포장</h2>${cold ? '<p class="packLine"><span class="cold">냉장</span>냉장 포장으로 한 상자에 함께 보냅니다.</p>' : '<p class="packLine">상온 상자로 보냅니다.</p>'}
  ${giftBag}</div>`;
  main.innerHTML = `<div class="wrap"><a class="back" href="#cart">← 장바구니</a><h1 class="pageTitle">주문서</h1><form class="basket" id="orderForm"><section>
  <div class="formBlock"><h2>주문 상품 <small>${lines.length}건</small></h2>${miniItems(receiptItems())}</div>
  ${receive}</section>
  <aside class="summary"><h2>결제 금액</h2>${amounts(totals)}<button class="button primary block" value="toss">${money(totals.total)} 결제하기</button>
  <p class="payNote">토스페이먼츠 테스트 결제창이 열립니다. 실제로 청구되지 않습니다.</p><button class="textLink" value="virtual">결제창 없이 가상 결제로 주문</button><p class="warn" role="alert"></p></aside></form></div>`;
  const form = main.querySelector("form");
  // 결제창을 닫고 돌아와도 고른 샘플 배송지와 쇼핑백 선택을 유지한다.
  const choice = JSON.parse(sessionStorage.getItem(choiceKey) || "null");
  if (choice) {
    if (form.address && addresses.includes(choice.address))
      form.address.value = choice.address;
    if (form.note && deliveryNotes.includes(choice.note))
      form.note.value = choice.note;
    if (
      form.pickupAt &&
      [...form.pickupAt.options].some((o) => o.value === choice.pickupAt)
    )
      form.pickupAt.value = choice.pickupAt;
    if (form.giftBag) form.giftBag.checked = !!choice.giftBag;
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter || form.querySelector("button");
    if (form.dataset.submitting) return;
    form.dataset.submitting = "true";
    for (const submit of form.querySelectorAll("button"))
      submit.disabled = true;
    const alert = form.querySelector("[role=alert]");
    alert.textContent = "";
    try {
      const payload = {
        items: lines
          .map(({ key, qty }) => ({ key, qty }))
          .sort((a, b) => a.key.localeCompare(b.key)),
        // 매장 픽업이면 배송지 대신 매장과 픽업 시간을 보낸다. 배송비는 서버가 다시 정한다.
        ...(pickup
          ? { pickup: { store: pickupStore.id, at: form.pickupAt.value } }
          : { address: form.address.value, note: form.note.value }),
        // 선물 가능 상품이 있을 때만 의미가 있다.
        giftBag: !!form.giftBag?.checked,
        simulateFailure: false,
      };
      sessionStorage.setItem(
        choiceKey,
        JSON.stringify({
          address: payload.address,
          note: payload.note,
          pickupAt: payload.pickup?.at,
          giftBag: payload.giftBag,
        }),
      );
      if (button.value === "toss") {
        const order = await api("orders", {
          ...payload,
          id: newId(),
          method: "toss",
          amount: totals.total,
        });
        await openToss(order, totals);
        return;
      }
      // 가상 결제: 같은 장바구니로 다시 눌러도 같은 주문번호로 보내 한 번만 주문된다(서버 멱등).
      const fingerprint = JSON.stringify(payload);
      let pending = JSON.parse(localStorage.getItem(pendingKey) || "null");
      if (pending?.fingerprint !== fingerprint) {
        pending = { fingerprint, id: newId() };
        localStorage.setItem(pendingKey, JSON.stringify(pending));
      }
      const order = await api("orders", { ...payload, id: pending.id });
      lines = [];
      save();
      localStorage.removeItem(pendingKey);
      localStorage.removeItem(receiveKey);
      sessionStorage.removeItem(choiceKey);
      localStorage.setItem(updateKey, newId());
      location.hash = "#complete/" + order.id;
    } catch (error) {
      // 주문서를 연 사이 고른 픽업 시간이 지났으면 지금 고를 수 있는 시간으로 다시 채운다.
      if (error.code === "PICKUP_TIME" && form.pickupAt)
        form.pickupAt.innerHTML = slotOptions();
      alert.textContent = errorText(error);
      delete form.dataset.submitting;
      for (const submit of form.querySelectorAll("button"))
        submit.disabled = false;
    }
  };
}
async function openToss(order, totals) {
  if (!window.TossPayments)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://js.tosspayments.com/v2/standard";
      script.onload = resolve;
      script.onerror = () =>
        reject(Error("토스 결제위젯을 불러올 수 없습니다."));
      document.head.append(script);
    });
  const widgets = TossPayments(order.client).widgets({
    customerKey: TossPayments.ANONYMOUS,
  });
  const name = orderName();
  main.innerHTML = `<div class="wrap"><a class="back" href="#checkout">← 주문서</a><h1 class="pageTitle">결제</h1><div class="basket"><section class="tossBox"><div id="methods"></div><div id="agreement"></div></section>
  <aside class="summary"><h2>${name}</h2>${amounts(totals)}<button type="button" class="button primary block" disabled>${money(order.amount)} 결제하기</button><p class="payNote">토스페이먼츠 테스트 결제입니다. 실제로 청구되지 않습니다.</p><p class="warn" role="alert"></p></aside></div></div>`;
  const button = main.querySelector("aside button");
  try {
    await widgets.setAmount({ currency: "KRW", value: order.amount });
    await Promise.all([
      widgets.renderPaymentMethods({ selector: "#methods" }),
      widgets.renderAgreement({ selector: "#agreement" }),
    ]);
    button.disabled = false;
    button.onclick = async () => {
      button.disabled = true;
      try {
        sessionStorage.setItem(
          "toss.cart." + order.id,
          localStorage.getItem(storageKey),
        );
        await widgets.requestPayment({
          windowTarget: "self",
          orderId: order.id,
          orderName: name,
          successUrl: location.origin + "/?payment=success",
          failUrl: location.origin + "/?payment=fail",
        });
      } catch {
        main.querySelector("[role=alert]").textContent =
          "결제창을 닫았거나 결제를 시작하지 못했습니다.";
        button.disabled = false;
      }
    };
  } catch {
    main.querySelector("[role=alert]").textContent =
      "결제 수단을 불러올 수 없습니다.";
  }
}
// 토스 결제창에서 돌아온 뒤: 서버가 토스에 승인을 요청하고 주문서 금액과 대조한 뒤에만 주문이 된다.
async function returnToss(params) {
  if (params.get("payment") !== "success") {
    history.replaceState(null, "", "/#checkout");
    await render();
    main
      .querySelector(".pageTitle")
      ?.insertAdjacentHTML(
        "afterend",
        "<p class='warn' role='status'>결제를 취소했거나 인증에 실패했습니다. 다시 결제해 주세요.</p>",
      );
    return;
  }
  main.innerHTML =
    "<div class='wrap narrow'><h1 class='pageTitle'>결제 승인 확인 중</h1><p role='status'>결제 결과를 확인하고 있습니다.</p></div>";
  const id = params.get("orderId");
  try {
    await api("toss/confirm", {
      orderId: id,
      amount: Number(params.get("amount")),
      paymentKey: params.get("paymentKey"),
    });
    if (
      localStorage.getItem(storageKey) ===
      sessionStorage.getItem("toss.cart." + id)
    )
      localStorage.removeItem(storageKey);
    sessionStorage.removeItem("toss.cart." + id);
    sessionStorage.removeItem(choiceKey);
    localStorage.removeItem(receiveKey);
    localStorage.setItem(updateKey, newId());
    history.replaceState(null, "", "/#complete/" + id);
    await render();
  } catch (error) {
    main.querySelector("[role=status]").textContent = errorText(error);
    main
      .querySelector(".wrap")
      .insertAdjacentHTML(
        "beforeend",
        '<div class="actions"><button type="button" class="button primary">같은 결제 다시 확인</button><a class="button" href="/#cart">장바구니</a></div>',
      );
    main.querySelector("button").onclick = () => returnToss(params);
  }
}

// ── 주문 완료·내역·상세 ──────────────────────────────────────────────────
const stages = ["결제완료", "배송준비중", "배송중", "배송완료"];
function orderSummary(o) {
  const items = o.receipt.items;
  return (
    esc(items[0].name) + (items.length > 1 ? ` 외 ${items.length - 1}건` : "")
  );
}
function ordersPage(orders) {
  main.innerHTML = `<div class="wrap narrow"><h1 class="pageTitle">주문 내역</h1>${
    orders.length
      ? `<ul class="orderRows">${orders
          .map(
            (o) =>
              `<li><a href="#order/${o.id}"><time>${new Date(o.created).toLocaleDateString("ko-KR")}</time><span class="orderName">${orderSummary(o)}</span><span>${money(o.receipt.total)}</span><b>${stageLabel(o)}</b></a></li>`,
          )
          .join("")}</ul>`
      : '<p class="empty">아직 주문 내역이 없습니다.</p><a class="button" href="#shop">상품 둘러보기</a>'
  }</div>`;
}
function stageView(o) {
  if (o.stage === "취소완료")
    return `<p class="stageNote">주문을 취소했습니다 · 가상 환불 ${money(o.receipt.total)}</p>`;
  if (o.stage === "승인 확인 중")
    return '<p class="stageNote">결제 승인 결과를 확인하고 있습니다. 확인되면 결제완료로 바뀝니다.</p>';
  const steps = o.receipt.pickup ? pickupStages : stages.map((s) => [s, s]);
  const at = steps.findIndex(([stage]) => stage === o.stage);
  return `<ol class="steps">${steps.map(([, label], i) => `<li class="${i < at ? "done" : i === at ? "current" : ""}"${i === at ? ' aria-current="step"' : ""}>${label}</li>`).join("")}</ol>`;
}
// 픽업 주문의 받는 정보: 픽업 번호(주문번호 앞 4자리), 시간, 매장 페이지 링크.
function pickupSection(order) {
  const { pickup, giftBag } = order.receipt;
  const s = stores.find((x) => x.id === pickup.store);
  const when = pickupWhen(String(pickup.at));
  return `<section class="formBlock pickupInfo" aria-labelledby="pickupHead"><h2 id="pickupHead">매장 픽업</h2>
  <p class="pickupNumber"><small>픽업 번호</small><b>${esc(pickupNumber(order.id))}</b></p>
  <dl class="specs tight"><dt>픽업 시간</dt><dd>${[when.day, when.date, when.time].filter(Boolean).join(" ")}</dd>
  <dt>매장</dt><dd>${s ? `<a href="#store/${s.id}">${s.name}</a> · ${virtualStore}` : esc(pickup.store)}</dd>${giftBag ? "<dt>포장</dt><dd>쇼핑백 함께</dd>" : ""}</dl></section>`;
}
function orderView(order, complete) {
  if (!order) {
    main.innerHTML =
      '<div class="wrap narrow"><h1 class="pageTitle">주문을 찾을 수 없습니다.</h1><a class="button" href="#orders">주문 내역 보기</a></div>';
    return;
  }
  const r = order.receipt;
  const cold = r.items.some((i) => isCold(sku(i.key).product));
  const done = complete && order.stage === "결제완료";
  const canCancel = order.stage === "결제완료" && r.method !== "toss";
  const canReorder = ["배송완료", "수령완료", "취소완료"].includes(order.stage);
  main.innerHTML = `<div class="wrap narrow">${complete ? "" : '<a class="back" href="#orders">← 주문 내역</a>'}
  <h1 class="pageTitle">${done ? "주문이 완료됐어요" : order.stage === "승인 확인 중" && complete ? "결제 승인을 확인하고 있어요" : "주문 상세"}</h1>
  <p class="identifier">주문번호 ${order.id} · ${new Date(order.created).toLocaleString("ko-KR")}</p>${stageView(order)}
  <div class="orderGrid"><section class="formBlock"><h2>주문 상품</h2>${miniItems(r.items)}</section>
  ${
    r.pickup
      ? pickupSection(order)
      : `<section class="formBlock"><h2>배송</h2><dl class="specs tight"><dt>받을 곳</dt><dd>${esc(r.address)}</dd><dt>요청사항</dt><dd>${esc(r.note)}</dd>
  <dt>포장</dt><dd>${[cold ? '<span class="cold">냉장</span> 포장 · 한 상자' : "상온 상자", r.giftBag ? "쇼핑백 함께" : ""].filter(Boolean).join(" · ")}</dd>${order.tracking ? `<dt>송장</dt><dd>${esc(order.tracking)}</dd>` : ""}</dl></section>`
  }
  <section class="formBlock"><h2>결제</h2>${amounts(r)}<p class="hint">${r.method === "toss" ? `토스페이먼츠 테스트 결제 · 승인 금액 ${money(r.approvedAmount ?? r.total)}` : "가상 결제"}</p></section></div>
  <div class="actions">${complete ? '<a class="button primary" href="#orders">주문 내역 보기</a><a class="button" href="#shop">계속 쇼핑하기</a>' : ""}${canCancel ? '<button type="button" class="button" id="cancelOrder">주문 취소</button>' : ""}${canReorder ? '<button type="button" class="button" id="reorder">같은 구성 다시 담기</button>' : ""}</div>
  <p class="feedback" role="status"></p>
  <p class="adminLink"><a href="${adminOrderUrl(order.id)}">관리자에서 이 주문 보기 →</a></p></div>`;
  const status = main.querySelector("[role=status]");
  const cancel = main.querySelector("#cancelOrder");
  if (cancel)
    cancel.onclick = async () => {
      cancel.disabled = true;
      try {
        await api("orders/" + order.id + "/cancel", {});
        localStorage.setItem(updateKey, newId());
        await render();
      } catch (error) {
        status.textContent = errorText(error);
        cancel.disabled = false;
      }
    };
  const reorder = main.querySelector("#reorder");
  if (reorder)
    reorder.onclick = () => {
      const items = r.items.map((i) => ({ ...sku(i.key), qty: i.qty }));
      const short = items.some(
        (i) =>
          !i.variant ||
          i.product.sale === "숨김" ||
          i.qty + (lines.find((l) => l.variant === i.variant)?.qty || 0) >
            i.variant.stock,
      );
      if (short) {
        status.textContent = "같은 구성을 담을 재고가 부족합니다.";
        return;
      }
      for (const i of items) addToCart(i.product, i.variant, i.qty);
      location.hash = "#cart";
    };
}

// ── 화면 전환 ────────────────────────────────────────────────────────────
function markNav(route) {
  const section = route.startsWith("brand")
    ? "#brands"
    : route.startsWith("order") || route.startsWith("complete")
      ? "#orders"
      : "#" + route;
  for (const link of document.querySelectorAll(".shopHead nav a"))
    if (link.getAttribute("href") === section)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
}
let version = 0;
async function render(sync = false) {
  const current = ++version;
  const route = location.hash.replace(/^#/, "") || "shop";
  const [name, arg] = route.split("/");
  try {
    const withOrders =
      ["orders", "complete", "order"].includes(name) ||
      (name === "checkout" && localStorage.getItem(pendingKey));
    const [{ stock, sales, orders }, merchView] = await Promise.all([
      api("view/" + (withOrders ? "orders" : "stock")),
      // 편성을 못 읽어도 상점은 기본 편성으로 연다.
      api("merch").catch(() => null),
    ]);
    if (current !== version) return;
    if (draftMerch) merch = draftMerch;
    else if (merchView) merch = merchView;
    for (const p of products) {
      p.sale = sales[p.id] || "판매중";
      for (const v of p.variants) {
        v.physical = stock[p.id + "/" + v.id] ?? defaults.get(v);
        v.stock = p.sale === "판매중" ? v.physical : 0;
      }
    }
    restore();
    const product = name === "product" && productById(arg);
    const brand = name === "brand" && brands.find((b) => b.id === arg);
    const shopStore = name === "store" && stores.find((s) => s.id === arg);
    let title = "";
    if (product?.sale === "숨김")
      main.innerHTML =
        '<div class="wrap narrow"><h1 class="pageTitle">지금은 볼 수 없는 상품입니다.</h1><a class="button" href="#all">전체 상품 보기</a></div>';
    else if (
      product &&
      sync === true &&
      main.dataset.route === route &&
      refreshDetail
    )
      refreshDetail();
    else if (product) {
      detail(product);
      title = product.name;
    } else if (brand) {
      brandPage(brand);
      title = brand.name;
    } else if (shopStore) {
      storePage(shopStore);
      title = shopStore.name;
    } else if (name === "gift" || name === "all") {
      listPage(name);
      title = name === "gift" ? "선물" : "전체 상품";
    } else if (name === "cart") {
      cart();
      title = "장바구니";
    } else if (name === "checkout") {
      // 가상 결제 응답을 받기 전에 새로고침했다면, 이미 들어간 주문을 찾아 완료 화면으로 보낸다.
      const pending = JSON.parse(localStorage.getItem(pendingKey) || "null");
      const previous = pending && orders.find((o) => o.id === pending.id);
      if (previous) {
        lines = [];
        save();
        localStorage.removeItem(pendingKey);
        location.hash = "#complete/" + previous.id;
        return;
      }
      checkout();
      title = "주문서";
    } else if (name === "orders") {
      ordersPage(orders);
      title = "주문 내역";
    } else if (name === "complete" || name === "order") {
      orderView(
        orders.find((o) => o.id === arg),
        name === "complete",
      );
      title = name === "complete" ? "주문 완료" : "주문 상세";
    } else if (!(sync === true && main.dataset.route === route))
      home(["sets", "brands"].includes(name) ? name : "");
    else home();
    document.title = title ? title + " · 오후상점" : "오후상점";
    main.dataset.route = route;
    markNav(name);
    if (preview && draftView?.route && draftView.route !== route) showDraft();
    else if (preview) quiet();
  } catch {
    if (current === version) {
      main.innerHTML =
        '<div class="wrap narrow"><h1 class="pageTitle">상점을 불러오지 못했습니다.</h1><button type="button" class="button" id="retry">다시 시도</button></div>';
      main.querySelector("#retry").onclick = () => render();
    }
  }
}
// ── 관리자 미리보기 ──────────────────────────────────────────────────────
// 상품 상세 편성은 보고 있을 상품(route)을 함께 보낸다. 창을 다시 불러오지 않고 그 상세를 그린다
let draftView = null;
let lastAnchor = "";
function showDraft() {
  const route = draftView.route || main.dataset.route;
  if (route !== main.dataset.route) {
    history.replaceState(null, "", location.search + "#" + route);
    main.dataset.route = route;
  }
  const [name, arg] = route.split("/");
  const product = name === "product" && productById(arg);
  if (product) detail(product);
  else home();
  quiet();
  // 편집 대상이 바뀌었을 때만 그 영역으로 옮긴다. 이 창 안에서만 스크롤한다(관리자 화면은 그대로)
  const anchor = route + " " + draftView.anchor;
  if (anchor === lastAnchor) return;
  lastAnchor = anchor;
  const target = draftView.anchor && main.querySelector(draftView.anchor);
  window.scrollTo(
    0,
    target ? target.getBoundingClientRect().top + window.scrollY : 0,
  );
}
function quiet() {
  for (const node of document.querySelectorAll("a, button, input, select"))
    node.tabIndex = -1;
}
if (preview) {
  document.documentElement.dataset.preview = "";
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("a, button")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener("message", (e) => {
    if (
      e.origin !== location.origin ||
      e.source !== window.parent ||
      e.data?.type !== "afternoon.merch-draft"
    )
      return;
    draftMerch = merch = e.data.merch;
    draftView = { route: e.data.route || "", anchor: e.data.anchor || "" };
    // 첫 화면을 그리기 전이면 render()가 끝난 뒤 이 초안으로 다시 그린다
    if (main.dataset.route) showDraft();
  });
  window.parent.postMessage(
    { type: "afternoon.preview-ready" },
    location.origin,
  );
}

const returned = new URLSearchParams(location.search);
if (returned.has("payment")) void returnToss(returned);
else void render();
window.addEventListener("hashchange", () => {
  window.scrollTo(0, 0);
  void render();
  main.focus({ preventScroll: true });
});
// 다른 탭에서 새 상점 세션을 시작했으면 이 탭도 그 세션으로 다시 연다.
function checkSession() {
  if (localStorage.getItem(sessionKey) === session) return false;
  history.replaceState(null, "", location.pathname + "#shop");
  location.reload();
  return true;
}
window.addEventListener("pageshow", checkSession);
// 같은 브라우저의 다른 탭(관리자 포함)에서 재고·판매 상태·편성이 바뀌면 바로 다시 그린다.
window.addEventListener("storage", (e) => {
  if (e.key === sessionKey && checkSession()) return;
  if (!e.key || e.key === storageKey || e.key === updateKey) void render(true);
});

for (const trigger of document.querySelectorAll("button[data-fresh-start]")) {
  mountFreshStart({
    trigger,
    host: trigger.parentElement,
    note: "확인하면 홈으로 이동합니다.",
    to: "/",
  });
}
