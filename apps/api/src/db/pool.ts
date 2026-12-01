import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

export const PG_POOL = Symbol("PG_POOL");

/**
 * 함수 인스턴스마다 풀이 하나 생긴다. Supabase 트랜잭션 풀러(6543)가 실제 DB 연결을 나눠 쓰므로
 * 인스턴스당 연결은 적게 둔다. 트랜잭션 모드라 이름 붙인 준비된 문장·세션 상태(SET, LISTEN)는 쓰지 않는다.
 */
export function createPool(
  connectionString = process.env.DATABASE_URL,
  ca = process.env.DATABASE_CA_CERT,
): Pool {
  if (!connectionString) throw new Error("DATABASE_URL이 필요하다");
  const pool = new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 5_000,
    // 환경 변수에 줄바꿈을 \n으로 넣어도 읽히게 한다
    ...(ca ? { ssl: { ca: ca.replace(/\\n/g, "\n") } } : {}),
  });
  // Fluid compute가 인스턴스를 멈추기 전에 쉬는 연결을 돌려준다(Vercel 밖에서는 아무 일도 안 한다)
  attachDatabasePool(pool);
  return pool;
}
