import { Inject, Injectable } from "@nestjs/common";
import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { PG_POOL } from "./pool";

declare const inTransaction: unique symbol;

/**
 * 트랜잭션 안의 연결. 재고 차감·상태 전환·장부 기록 함수는 이 타입만 받는다.
 * `Db.transaction()` 밖에서는 만들 수 없으니, 트랜잭션 없이 부르면 타입 검사에서 막힌다.
 */
export type Tx = PoolClient & { readonly [inTransaction]: true };

@Injectable()
export class Db {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** 트랜잭션 밖의 한 번짜리 조회. 이름 없는 문장만 쓴다(트랜잭션 풀러) */
  query<R extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>> {
    return this.pool.query<R>(text, values);
  }

  /** BEGIN … COMMIT. `work`가 던지면 ROLLBACK하고 같은 오류를 다시 던진다 */
  async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query("BEGIN");
      const result = await work(client as Tx);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch((rollbackError: unknown) => {
        // 연결이 끊겼으면 풀에 돌려주지 않고 버린다
        broken =
          rollbackError instanceof Error
            ? rollbackError
            : new Error("ROLLBACK 실패");
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }
}
