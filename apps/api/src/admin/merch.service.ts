import { BadRequestException, Injectable } from "@nestjs/common";
import {
  cleanMerch,
  mergeMerch,
  merchKinds,
  type Merch,
} from "@afternoon/catalog";
import { Db } from "../db/db";

/** 한 요청에서 바꾸거나 되돌릴 수 있는 편성 행 수 */
const MAX_ROWS = 24;
/** 변경 기록으로 보여 주는 줄 수 */
const LOG_LINES = 8;

export interface MerchLogRow {
  kind: string;
  key: string;
  action: "save" | "reset";
  by: string;
  at: Date;
}

interface Target {
  kind: string;
  key: string;
}

/**
 * MD 편성 쓰기. 검증은 `cleanMerch` 하나만 쓰고 정리된 값을 저장한다.
 * 저장된 행 = 기본값과 다르게 편성한 것이어서, 기본값과 같아진 편성은 행을 지운다.
 */
@Injectable()
export class MerchService {
  constructor(private readonly db: Db) {}

  /** 한 요청의 모든 행을 한 트랜잭션으로 저장한다. 하나라도 검증에 실패하면 전부 저장하지 않는다(400) */
  async save(
    session: string,
    role: string,
    body: unknown,
  ): Promise<{ saved: number }> {
    const changes = (body as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(changes) || !changes.length || changes.length > MAX_ROWS)
      throw new BadRequestException("저장할 편성을 확인해 주세요.");

    const base = mergeMerch([]);
    const seen = new Set<string>();
    const rows = (changes as unknown[]).map((change) => {
      const { kind, key, value } = (change ?? {}) as Record<string, unknown>;
      const label = `${String(kind)}/${String(key)}`;
      if (
        typeof kind !== "string" ||
        typeof key !== "string" ||
        seen.has(label)
      )
        throw new BadRequestException("편성 값을 확인해 주세요: " + label);
      const clean = cleanMerch(kind, key, value);
      if (clean === undefined)
        throw new BadRequestException("편성 값을 확인해 주세요: " + label);
      seen.add(label);
      return {
        kind,
        key,
        value: clean,
        isDefault:
          JSON.stringify(clean) === JSON.stringify(defaultOf(base, kind, key)),
      };
    });

    await this.db.transaction(async (tx) => {
      for (const { kind, key, value, isDefault } of rows) {
        if (isDefault)
          await tx.query(
            "DELETE FROM shop_merch WHERE session=$1 AND kind=$2 AND key=$3",
            [session, kind, key],
          );
        else
          await tx.query(
            `INSERT INTO shop_merch(session,kind,key,value,updated_by) VALUES($1,$2,$3,$4,$5)
             ON CONFLICT(session,kind,key) DO UPDATE SET value=$4,updated_by=$5,updated_at=now()`,
            [session, kind, key, JSON.stringify(value), role],
          );
        await tx.query(
          "INSERT INTO shop_merch_log(session,kind,key,action,by) VALUES($1,$2,$3,'save',$4)",
          [session, kind, key, role],
        );
      }
    });
    return { saved: rows.length };
  }

  /** 기본 편성으로 되돌린다. `{ all: true }`는 이 체험 공간의 편성 전체, 아니면 `{ targets: [{ kind, key }] }` */
  async reset(
    session: string,
    role: string,
    body: unknown,
  ): Promise<{ reset: number }> {
    const input = (body ?? {}) as { all?: unknown; targets?: unknown };
    const targets =
      input.all === true ? undefined : parseTargets(input.targets);
    return this.db.transaction(async (tx) => {
      const removed = targets
        ? (
            await tx.query<Target>(
              `DELETE FROM shop_merch WHERE session=$1
               AND (kind,key) IN (SELECT * FROM unnest($2::text[],$3::text[])) RETURNING kind,key`,
              [session, targets.map((t) => t.kind), targets.map((t) => t.key)],
            )
          ).rows
        : (
            await tx.query<Target>(
              "DELETE FROM shop_merch WHERE session=$1 RETURNING kind,key",
              [session],
            )
          ).rows;
      for (const { kind, key } of removed)
        await tx.query(
          "INSERT INTO shop_merch_log(session,kind,key,action,by) VALUES($1,$2,$3,'reset',$4)",
          [session, kind, key, role],
        );
      return { reset: removed.length };
    });
  }

  /** 이 체험 공간의 최근 변경 기록 */
  async log(session: string): Promise<MerchLogRow[]> {
    const result = await this.db.query<MerchLogRow>(
      `SELECT kind,key,action,by,at FROM shop_merch_log
       WHERE session=$1 ORDER BY seq DESC LIMIT ${LOG_LINES}`,
      [session],
    );
    return result.rows;
  }
}

/** 이 편성 행의 기본값. 배지·문구는 기본에 없으면 빈 문자열(없음)이다. 배너는 기본이 없다(첫 한 상을 따름) */
function defaultOf(base: Merch, kind: string, key: string): unknown {
  if (kind === "sets" || kind === "order" || kind === "layout")
    return base[kind];
  if (kind === "banner") return base.banner;
  const byProduct = base[
    kind as "pairs" | "detail" | "blurbs" | "badges"
  ] as Record<string, unknown>;
  return byProduct[key] ?? "";
}

function parseTargets(input: unknown): Target[] {
  if (!Array.isArray(input) || !input.length || input.length > MAX_ROWS)
    throw new BadRequestException("되돌릴 편성을 확인해 주세요.");
  return (input as unknown[]).map((item) => {
    const { kind, key } = (item ?? {}) as Record<string, unknown>;
    if (
      typeof kind !== "string" ||
      !merchKinds.includes(kind as (typeof merchKinds)[number]) ||
      typeof key !== "string"
    )
      throw new BadRequestException("되돌릴 편성을 확인해 주세요.");
    return { kind, key };
  });
}
