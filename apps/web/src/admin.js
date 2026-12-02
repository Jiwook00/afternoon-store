import { art, brands, products } from "@afternoon/catalog";
import { merchEditor } from "./admin-merch.js";
import { mountFreshStart } from "./fresh-start.js";
import { currentSession, newId, sessionKey } from "./session.js";

const task = document.querySelector("#task");
const toolbar = document.querySelector("#toolbar");
const message = document.querySelector("#message");
const orderParam = new URLSearchParams(location.search).get("order");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
let destination = uuid.test(orderParam) ? { order: orderParam } : null;
let role;

const money = (value) => value.toLocaleString("ko-KR") + "원";
const date = (value) => new Date(value).toLocaleString("ko-KR");
const saleLabel = (value) => (value === "판매중지" ? "품절" : value);

function element(tag, label) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  return node;
}
function button(label, work) {
  const node = element("button", label);
  node.type = "button";
  node.onclick = () => perform(work);
  return node;
}
function section(title, ...content) {
  task.replaceChildren(element("h1", title), ...content);
}
function updateShop() {
  localStorage.setItem("afternoon.shop-update.v1", newId());
}
async function api(path, body) {
  const response = await fetch("/api/admin/" + path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "x-admin-demo": "1",
      "x-shop-session": currentSession(),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      new Error(data.message || "요청을 처리하지 못했습니다."),
      {
        status: response.status,
      },
    );
  return data;
}
async function perform(work) {
  task.inert = toolbar.inert = true;
  message.textContent = "";
  try {
    await work();
  } catch (error) {
    if (error.status === 401) accounts();
    message.textContent = error.message;
  } finally {
    task.inert = toolbar.inert = false;
  }
}
function accounts() {
  toolbar.hidden = true;
  const choices = element("div");
  choices.className = "actions";
  for (const account of destination?.order ? ["CS", "MD"] : ["MD", "CS"]) {
    const choice = button(
      account === "MD" ? "MD · 상품과 재고" : "CS · 주문과 배송",
      () => login(account),
    );
    if (destination?.order && account === "CS") choice.className = "primary";
    choices.append(choice);
  }
  section("체험 계정 선택", choices);
}
async function login(account) {
  await api("login", { role: account });
  toolbar.hidden = true;
  section(
    account + " 로그인 확인",
    element("p", "실제 운영에서는 이 코드가 담당자 휴대폰·메일로 갑니다"),
  );
  const actions = element("div");
  actions.className = "actions";
  const verify = button("코드로 인증", async () => {
    const identity = await api("verify", { code: code.value });
    await enter(identity.role);
  });
  verify.className = "primary";
  const code = element("output", "코드 확인 중");
  code.className = "code";
  code.value = (await api("inbox")).code;
  verify.textContent = "샘플 코드 " + code.value + "로 인증";
  actions.append(verify, button("계정 다시 선택", accounts));
  task.append(actions);
}
async function signOut() {
  await api("logout", {});
  accounts();
}
async function enter(account) {
  role = account;
  toolbar.hidden = false;
  const menu = document.querySelector("#workspace");
  menu.textContent = role === "MD" ? "상품·재고" : "주문";
  menu.onclick = () => perform(() => openWorkspace());
  const merch = document.querySelector("#merch");
  merch.hidden = role !== "MD";
  merch.onclick = () =>
    perform(() => {
      clearDestination();
      return merchEditor({ api, section, perform, message, updateShop });
    });
  const switcher = document.querySelector("#switch");
  const other = role === "MD" ? "CS" : "MD";
  switcher.textContent = other + "로 전환";
  switcher.onclick = () => perform(() => login(other));
  document.querySelector("#home").onclick = () => perform(dashboard);
  document.querySelector("#logout").onclick = () => perform(signOut);

  if (destination?.order && role === "CS") {
    try {
      return await orderDetail(destination.order);
    } catch (error) {
      if (error.status !== 404) throw error;
      await dashboard();
      message.textContent = error.message;
      return;
    }
  }
  if (destination?.filter && destination.role === role) {
    return openWorkspace(destination.filter);
  }
  return dashboard();
}
function clearDestination() {
  destination = null;
  if (location.search) history.replaceState(null, "", location.pathname);
}
async function openWorkspace(filter) {
  clearDestination();
  return role === "MD" ? inventory(filter) : orders(filter);
}
async function dashboard() {
  const summary = await api("tasks");
  if (!destination?.order || role === "CS") clearDestination();
  const jobs = [
    [
      "CS",
      "dispatch",
      "출고 대기",
      summary.dispatch,
      "냉장 " + summary.cold + "건 포함",
    ],
    ["CS", "tracking", "송장 등록 대기", summary.tracking],
    ["CS", "inquiry", "미처리 문의", summary.inquiry],
    ["MD", "low", "품절·품절 임박", summary.low],
  ];
  if (summary.payment)
    jobs.unshift(["CS", "payment", "결제 확인 필요", summary.payment]);
  const list = element("ul");
  list.className = "worklist";
  for (const [account, filter, label, count, hint] of jobs) {
    const row = element("li");
    const link = button(
      label + " " + count + (filter === "low" ? "개 옵션" : "건"),
      async () => {
        if (role === account) return openWorkspace(filter);
        clearDestination();
        destination = { role: account, filter };
        await login(account);
      },
    );
    if (hint) link.append(element("small", hint));
    row.append(link);
    list.append(row);
  }
  section("오늘 할 일", list);
}

const orderFilters = [
  ["all", "전체", () => true],
  ["payment", "결제 확인 필요", (o) => o.stage === "승인 확인 중"],
  ["dispatch", "출고 대기", (o) => o.stage === "결제완료"],
  ["tracking", "송장 등록 대기", (o) => o.stage === "배송준비중"],
  ["inquiry", "미처리 문의", (o) => o.inquiry && !o.closed],
  ["shipping", "배송중", (o) => o.stage === "배송중"],
  ["delivered", "배송완료", (o) => o.stage === "배송완료"],
  ["canceled", "취소완료", (o) => o.stage === "취소완료"],
];
const stageLabel = (stage) =>
  stage === "승인 확인 중" ? "결제 확인 필요" : stage;
function table(headers) {
  const grid = element("table");
  const head = grid.createTHead().insertRow();
  for (const label of headers) {
    const cell = element("th", label);
    cell.scope = "col";
    head.append(cell);
  }
  const wrapper = element("div");
  wrapper.className = "tablewrap";
  wrapper.append(grid);
  return { wrapper, body: grid.createTBody() };
}
function cells(row, values) {
  for (const value of values) row.insertCell().append(value);
}
function options(select, choices) {
  for (const [value, label] of choices) select.add(new Option(label, value));
}
async function orders(filter = "all") {
  const records = await api("orders");
  const control = element("label", "주문 상태 ");
  const select = element("select");
  options(select, orderFilters);
  select.value = filter;
  control.append(select);
  const grid = table(["주문", "상태", "수령인", "출고 정보"]);
  const empty = element("p", "해당하는 주문이 없습니다.");
  function draw() {
    grid.body.replaceChildren();
    const match = orderFilters.find(([key]) => key === select.value)[2];
    for (const order of records.filter(match)) {
      const name = button(
        order.items[0].name +
          (order.items.length > 1
            ? " 외 " + (order.items.length - 1) + "종"
            : ""),
        () => orderDetail(order.id, select.value),
      );
      name.className = "text-button";
      name.setAttribute("aria-label", name.textContent + " 주문 " + order.id);
      const reference = element("div");
      reference.append(
        name,
        element("small", order.id),
        element("small", date(order.created)),
      );
      cells(grid.body.insertRow(), [
        reference,
        stageLabel(order.stage),
        order.recipient,
        [
          order.cold && "냉장",
          order.giftBag && "쇼핑백",
          order.inquiry && !order.closed && "문의",
        ]
          .filter(Boolean)
          .join(" · ") || "—",
      ]);
    }
    grid.wrapper.hidden = !grid.body.rows.length;
    empty.hidden = !grid.wrapper.hidden;
  }
  select.onchange = draw;
  section("주문 목록", control, grid.wrapper, empty);
  draw();
}
function orderAction(item, label, action, filter) {
  return button(label, async () => {
    const path = "orders/" + item.id;
    const result = await api(path + "/action", {
      action,
      tracking: action === "ship" ? "SAMPLE-" + item.id.slice(0, 8) : undefined,
    });
    updateShop();
    await orderDetail(item.id, filter);
    message.textContent =
      action === "recover"
        ? "승인 대조 완료 · 출고 등록 " + result.dispatch + "건"
        : label + " 처리 완료";
  });
}
async function orderDetail(id, filter = "all") {
  const path = "orders/" + id;
  const [item, records] = await Promise.all([api(path), api(path + "/audit")]);
  destination = { order: id };
  history.replaceState(null, "", "?order=" + encodeURIComponent(id));
  const caption = element("p", id);
  caption.className = "reference";
  const shipping = element(
    "p",
    [
      stageLabel(item.stage),
      item.tracking && "송장 " + item.tracking,
      item.cold && "냉장 포장",
      item.giftBag && "쇼핑백",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const items = element("ul");
  for (const line of item.items)
    items.append(
      element("li", line.name + " · " + line.label + " × " + line.qty),
    );
  const actions = element("div");
  actions.className = "actions";
  const states = {
    결제완료: ["배송 준비 시작", "pack"],
    배송준비중: ["샘플 송장 등록 · 배송 시작", "ship"],
    배송중: ["배송 완료 처리", "deliver"],
    "승인 확인 중": ["승인 대조·복구", "recover"],
  };
  if (states[item.stage])
    actions.append(orderAction(item, ...states[item.stage], filter));
  if (item.stage === "결제완료" && item.method !== "toss")
    actions.append(
      orderAction(item, "주문 취소 · 가상 환불", "cancel", filter),
    );
  if (item.inquiry && !item.closed) {
    actions.append(
      button("문의 처리 완료", async () => {
        await api(path + "/resolve", {});
        await orderDetail(id, filter);
        message.textContent = "문의를 처리했습니다.";
      }),
    );
  }

  const recipient = element("p");
  const reveal = element("details");
  const form = element("form");
  const label = element("label", "열람 사유 ");
  const reason = element("select");
  reason.required = true;
  options(reason, [
    ["", "선택해 주세요"],
    ["배송지 확인 요청", "배송지 확인 요청"],
    ["배송지 변경 문의", "배송지 변경 문의"],
  ]);
  label.append(reason);
  form.append(label, element("button", "사유 기록 후 열람"));
  reveal.append(element("summary", "수령인·샘플 주소 확인"), form);
  const showRecipient = (data) => {
    recipient.textContent = "수령인 " + data.recipient + " · " + data.address;
  };
  showRecipient(item);
  const audit = element("ul");
  function showAudit(entries) {
    audit.replaceChildren(
      ...entries.map((entry) =>
        element(
          "li",
          [date(entry.created), entry.account, entry.field, entry.reason].join(
            " · ",
          ),
        ),
      ),
    );
    if (!entries.length) audit.append(element("li", "열람 기록 0건"));
  }
  showAudit(records);
  form.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const data = await api(path + "/address", { reason: reason.value });
      showAudit(await api(path + "/audit"));
      if (reveal.open) showRecipient(data);
      message.textContent = "열람 사유를 기록했습니다.";
    });
  };
  reveal.ontoggle = () => {
    if (!reveal.open) showRecipient(item);
  };

  const back = button("주문 목록", () => openWorkspace(filter));
  const orderSummary = [
    back,
    caption,
    shipping,
    items,
    element("p", "결제 금액 " + money(item.total)),
  ];
  if (item.refund) {
    orderSummary.push(
      element(
        "p",
        "가상 환불 " +
          money(item.refund.amount) +
          " · 재고 복구 " +
          item.refund.items
            .map((line) => line.name + " " + line.label + " " + line.qty + "개")
            .join(", "),
      ),
    );
  }
  if (item.inquiry)
    orderSummary.push(
      element("p", item.inquiry + (item.closed ? " · 처리 완료" : " · 미처리")),
    );
  section(
    "주문 상세",
    ...orderSummary,
    actions,
    element("h2", "수령 정보"),
    recipient,
    reveal,
    element("h2", "개인정보 열람 기록"),
    audit,
  );
}

function stockLabel(item) {
  if (item.sale !== "판매중") return saleLabel(item.sale);
  if (item.stock === 0) return "품절";
  if (item.stock <= 2) return "품절 임박";
  return "판매중";
}
async function inventory(filter) {
  const records = await api("inventory");
  const controls = element("label", "재고 범위 ");
  const select = element("select");
  options(select, [
    ["all", "전체"],
    ["low", "품절·품절 임박"],
  ]);
  select.value = filter === "low" ? "low" : "all";
  controls.append(select);
  const groups = element("div");
  function draw() {
    groups.replaceChildren();
    for (const brand of brands) {
      const items = records.filter(
        (item) =>
          item.brand === brand.id &&
          (select.value !== "low" ||
            ["품절", "품절 임박"].includes(stockLabel(item))),
      );
      if (!items.length) continue;
      const title = element("h2", brand.name);
      const grid = table(["상품", "옵션", "재고", "판매 상태"]);
      for (const item of items) {
        const open = button(item.product, () =>
          inventoryEditor(item, select.value),
        );
        open.className = "text-button brand-mark";
        open.dataset.brand = brand.id;
        open.setAttribute(
          "aria-label",
          item.product + " " + item.option + " 수정",
        );
        cells(grid.body.insertRow(), [
          open,
          item.option,
          item.stock + "개",
          stockLabel(item),
        ]);
      }
      groups.append(title, grid.wrapper);
    }
    if (!groups.children.length)
      groups.append(element("p", "해당하는 옵션이 없습니다."));
  }
  select.onchange = draw;
  section("상품·재고", controls, groups);
  draw();
}
function inventoryEditor(item, filter) {
  const back = button("상품·재고 목록", () => inventory(filter));
  const qty = element("input");
  Object.assign(qty, {
    type: "number",
    min: 0,
    max: 999,
    required: true,
    value: item.stock,
  });
  const qtyLabel = element("label", "옵션 재고 ");
  qtyLabel.append(qty);
  const stockForm = element("form");
  stockForm.append(qtyLabel, element("button", "재고 저장"));
  stockForm.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const result = await api("inventory", {
        key: item.key,
        before: item.stock,
        qty: qty.valueAsNumber,
      });
      updateShop();
      inventoryEditor({ ...item, stock: result.stock }, filter);
      message.textContent =
        "재고를 저장했습니다. " + item.stock + "개 → " + result.stock + "개";
    });
  };
  const sale = element("select");
  options(
    sale,
    ["판매중", "판매중지", "숨김"].map((value) => [value, saleLabel(value)]),
  );
  sale.value = item.sale;
  const saleLabelNode = element("label", "상품 전체 판매 상태 ");
  saleLabelNode.append(sale);
  const saleForm = element("form");
  saleForm.append(saleLabelNode, element("button", "판매 상태 저장"));
  saleForm.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const result = await api("sale", {
        product: item.productId,
        before: item.sale,
        status: sale.value,
      });
      updateShop();
      inventoryEditor({ ...item, sale: result.sale }, filter);
      message.textContent = "판매 상태를 저장했습니다.";
    });
  };

  const preview = element("div");
  preview.className = "productPreview";
  preview.innerHTML = art(
    products.find((product) => product.id === item.productId),
  );
  preview.append(
    element("strong", item.product),
    element("span", money(item.price)),
    element("span", stockLabel(item) + " · " + item.stock + "개"),
  );
  section(
    item.product + " · " + item.option,
    back,
    stockForm,
    saleForm,
    element("h2", "상점 미리보기"),
    preview,
  );
}
async function restore() {
  try {
    await enter((await api("session")).role);
  } catch (error) {
    accounts();
    if (error.status !== 401) message.textContent = error.message;
  }
}
window.addEventListener("pageshow", () => void restore());
window.addEventListener("storage", (event) => {
  if (event.key === sessionKey) location.reload();
});

const freshStart = document.querySelector("#freshStart");
const freshHost = document.querySelector(".masthead .page");
if (freshStart && freshHost) {
  mountFreshStart({
    trigger: freshStart,
    host: freshHost,
    note: "확인하면 관리자 로그인도 풀려 계정 선택부터 다시 시작합니다.",
    to: "/admin.html",
  });
}
