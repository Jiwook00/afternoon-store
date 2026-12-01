// 자리 페이지: 화면 주소의 /api/health가 프록시를 거쳐 API에 닿는지 보여 준다(H2)
const target = document.getElementById("api-status");

/** @param {unknown} body */
function describe(body) {
  if (typeof body !== "object" || body === null) return "응답 형식 오류";
  const { ok, region, db } = /** @type {Record<string, unknown>} */ (body);
  const ms =
    typeof db === "object" && db !== null && "ms" in db ? db.ms : undefined;
  const where = typeof region === "string" ? region : "?";
  const dbText =
    typeof ms === "number" ? `DB ${String(ms)}ms` : "DB 확인 안 됨";
  return ok === true ? `정상 · ${where} · ${dbText}` : `점검 필요 · ${where}`;
}

async function check() {
  if (!target) return;
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    target.textContent = describe(await res.json());
  } catch {
    target.textContent = "연결 안 됨";
  }
}

void check();
