// 체험 세션: 브라우저마다 UUID 하나를 localStorage에 두고, 상점·관리자가 같이 읽는다.
// 장바구니·결제 대기처럼 세션에 속한 값은 키 뒤에 세션 id를 붙여 따로 둔다.
// @ts-check

/** @returns {string} */
export function newId() {
  // http 주소(휴대폰에서 로컬 서버 접속 등)에서는 randomUUID가 없다
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 타입 정의에는 항상 있지만 보안 컨텍스트가 아니면 없다
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 15) | 64;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export const sessionKey = "afternoon.session.v1";

/** @returns {string} */
export function currentSession() {
  let id = localStorage.getItem(sessionKey);
  if (!id) {
    id = newId();
    localStorage.setItem(sessionKey, id);
  }
  return id;
}

/**
 * @param {string} name
 * @param {string} id 세션 id
 * @returns {string}
 */
export function sessionStorageKey(name, id) {
  return name + "." + id;
}

/** 새 체험을 시작한다: 지금 세션의 장바구니·결제 대기를 지우고 새 세션 id를 쓴다. */
export function startFresh() {
  const old = currentSession();
  for (const name of ["afternoon.cart.v1", "afternoon.pending.v1"]) {
    localStorage.removeItem(sessionStorageKey(name, old));
  }
  localStorage.setItem(sessionKey, newId());
}
