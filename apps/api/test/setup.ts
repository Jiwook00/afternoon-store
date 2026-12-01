import "reflect-metadata";

// 테스트는 실제 PostgreSQL에 붙는다. 주소가 없으면 건너뛰지 않고 실패한다
if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL이 필요하다(예: postgres://postgres:postgres@localhost:55432/afternoon_test)",
  );
}
