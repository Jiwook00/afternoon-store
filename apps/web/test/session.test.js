// 체험 세션 id와 세션별 저장 키
// @ts-check
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

/** 브라우저의 localStorage 대신 쓰는 메모리 저장소 */
/** @type {Map<string, string>} */
const store = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (/** @type {string} */ key) => store.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => {
      store.set(key, value);
    },
    removeItem: (/** @type {string} */ key) => {
      store.delete(key);
    },
  },
});

const { currentSession, newId, sessionKey, sessionStorageKey, startFresh } =
  await import("../src/session.js");

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(() => {
  store.clear();
});

test("처음 열면 세션 id를 만들고 다시 읽어도 같다", () => {
  const first = currentSession();
  assert.match(first, uuid);
  assert.equal(currentSession(), first);
  assert.equal(localStorage.getItem(sessionKey), first);
});

test("세션에 속한 값의 키는 세션 id를 붙인다", () => {
  assert.equal(
    sessionStorageKey("afternoon.cart.v1", "abc"),
    "afternoon.cart.v1.abc",
  );
});

test("F7 새 체험을 시작하면 지금 세션의 장바구니·결제 대기를 지우고 새 id를 쓴다", () => {
  const old = currentSession();
  localStorage.setItem(sessionStorageKey("afternoon.cart.v1", old), "[1]");
  localStorage.setItem(sessionStorageKey("afternoon.pending.v1", old), "{}");
  localStorage.setItem("afternoon.checkout-choice.v1", "keep");

  startFresh();

  const next = currentSession();
  assert.notEqual(next, old);
  assert.match(next, uuid);
  assert.equal(
    localStorage.getItem(sessionStorageKey("afternoon.cart.v1", old)),
    null,
  );
  assert.equal(
    localStorage.getItem(sessionStorageKey("afternoon.pending.v1", old)),
    null,
  );
  assert.equal(localStorage.getItem("afternoon.checkout-choice.v1"), "keep");
});

test("보안 컨텍스트가 아닌 주소(randomUUID 없음)에서도 UUID v4를 만든다", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: {
      getRandomValues: original
        ? globalThis.crypto.getRandomValues.bind(globalThis.crypto)
        : undefined,
    },
  });
  try {
    assert.match(newId(), uuid);
    assert.notEqual(newId(), newId());
  } finally {
    if (original) Object.defineProperty(globalThis, "crypto", original);
  }
});
