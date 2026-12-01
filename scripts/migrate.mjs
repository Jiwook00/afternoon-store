// db/migrations/*.sql을 이름 순서로 한 번씩 적용한다. 파일 하나 = 트랜잭션 하나.
// 적용 기록은 schema_migrations. 동시에 두 번 돌아도 겹치지 않게 advisory lock을 잡는다.
// 연결: MIGRATION_DATABASE_URL(Supabase 세션 풀러 5432 또는 직접 연결) → 없으면 DATABASE_URL.
// 트랜잭션 풀러(6543)는 세션 단위 잠금을 보장하지 않으므로 쓰지 않는다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const dir = join(import.meta.dirname, "..", "db", "migrations");
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("MIGRATION_DATABASE_URL 또는 DATABASE_URL이 필요하다");
  process.exit(1);
}
if (/:6543\//.test(url)) {
  console.error(
    "트랜잭션 풀러(6543)로는 마이그레이션하지 않는다. 직접 연결(5432)을 쓴다",
  );
  process.exit(1);
}

const LOCK_ID = 7_220_001; // 이 저장소 마이그레이션 전용 잠금 번호
const files = readdirSync(dir)
  .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
  .sort();

// Supabase CA 인증서(PEM)가 있으면 인증서를 검증하는 TLS로 붙는다(API 풀과 같은 변수)
const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
const client = new pg.Client({
  connectionString: url,
  ...(ca ? { ssl: { ca } } : {}),
});
await client.connect();
try {
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  await client.query("ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY");
  const { rows } = await client.query("SELECT version FROM schema_migrations");
  const applied = new Set(
    rows.map((/** @type {{ version: string }} */ row) => row.version),
  );

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version) VALUES ($1)",
        [file],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error(`${file} 적용 실패`, { cause: error });
    }
    console.log(`적용: ${file}`);
    count += 1;
  }
  console.log(count === 0 ? "적용할 마이그레이션 없음" : `${count}개 적용`);
} finally {
  await client
    .query("SELECT pg_advisory_unlock($1)", [LOCK_ID])
    .catch(() => undefined);
  await client.end();
}
