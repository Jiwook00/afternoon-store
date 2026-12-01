import { Injectable } from "@nestjs/common";
import { Db } from "../db/db";

/** 체험 공간을 지우는 기준(일). 일주일 뒤 다시 열면 새 체험으로 시작한다 */
export const WORKSPACE_DAYS = 7;
/** 한 번에 지우는 체험 공간 수. 더 남아 있으면 다음 실행이 이어서 지운다 */
const BATCH = 1000;

export interface CleanupResult {
  workspaces: number;
  orders: number;
  adminSessions: number;
  accessLog: number;
  rateLimits: number;
}

/**
 * 오래된 체험 공간과 쓸모없어진 행을 지운다. 하루 한 번 크론이 부른다.
 * 지우는 DB 호출이 매일 있어 무료 플랜의 휴면도 막는다. 한 트랜잭션이라 중간에 실패하면 아무것도 지워지지 않는다.
 */
@Injectable()
export class CleanupService {
  constructor(private readonly db: Db) {}

  run(): Promise<CleanupResult> {
    return this.db.transaction(async (tx) => {
      const old = (
        await tx.query<{ session: string }>(
          `SELECT session FROM shop_seeded
           WHERE created < now() - make_interval(days => $1)
           ORDER BY created LIMIT ${BATCH}`,
          [WORKSPACE_DAYS],
        )
      ).rows.map((row) => row.session);

      let orders = 0;
      if (old.length) {
        // 장부 행은 주문(상점 주문, 결제창만 연 토스 주문)을 가리키므로 주문 id를 먼저 잡는다
        const ids = (
          await tx.query<{ id: string }>(
            `SELECT id FROM shop_orders WHERE session = ANY($1::uuid[])
             UNION SELECT id FROM shop_toss WHERE session = ANY($1::uuid[])`,
            [old],
          )
        ).rows.map((row) => row.id);
        orders = ids.length;
        // 외래 키 순서: 장부 하위 → 주문 → 결제 → 세션 키 테이블
        for (const table of [
          "dispatches",
          "payment_events",
          "payment_approvals",
          "payment_log",
        ])
          await tx.query(
            `DELETE FROM ${table} WHERE order_id = ANY($1::uuid[])`,
            [ids],
          );
        await tx.query(
          "DELETE FROM shop_orders WHERE session = ANY($1::uuid[])",
          [old],
        );
        await tx.query(
          "DELETE FROM shop_toss WHERE session = ANY($1::uuid[])",
          [old],
        );
        await tx.query("DELETE FROM payments WHERE id = ANY($1::uuid[])", [
          ids,
        ]);
        for (const table of [
          "shop_stock",
          "shop_sale",
          "shop_merch",
          "shop_merch_log",
          "shop_seeded",
        ])
          await tx.query(
            `DELETE FROM ${table} WHERE session = ANY($1::uuid[])`,
            [old],
          );
      }

      const adminSessions = await tx.query(
        "DELETE FROM admin_sessions WHERE expires <= now()",
      );
      const accessLog = await tx.query(
        "DELETE FROM admin_access_log WHERE created < now() - make_interval(days => $1)",
        [WORKSPACE_DAYS],
      );
      const rateLimits = await tx.query(
        "DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'",
      );
      return {
        workspaces: old.length,
        orders,
        adminSessions: adminSessions.rowCount ?? 0,
        accessLog: accessLog.rowCount ?? 0,
        rateLimits: rateLimits.rowCount ?? 0,
      };
    });
  }
}
