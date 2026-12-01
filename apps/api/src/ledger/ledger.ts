// 결제·출고 장부. 결제 id가 곧 주문 id다(주문 하나에 결제 하나).
// 모든 함수는 호출한 쪽의 트랜잭션(Tx) 안에서 돈다. 잠금·커밋은 호출한 쪽이 정한다.
import type { Tx } from "../db/db";

export interface LedgerLog {
  message: string;
  created: Date;
}

export interface LedgerSnapshot {
  id: string;
  paid: boolean;
  mode: string;
  /** 받은 결제 알림 수 */
  receipts: number;
  /** 반영한 승인 수(0 또는 1) */
  applied: number;
  /** 출고 대기 등록 수(0 또는 1) */
  dispatch: number;
  logs: LedgerLog[];
}

export interface Approval {
  order_id: string;
  amount: number;
  status: string;
}

export async function record(
  tx: Tx,
  id: string,
  message: string,
): Promise<void> {
  await tx.query("INSERT INTO payment_log(order_id,message) VALUES($1,$2)", [
    id,
    message,
  ]);
}

export async function snapshot(tx: Tx, id: string): Promise<LedgerSnapshot> {
  const counts = await tx.query<Omit<LedgerSnapshot, "id" | "logs">>(
    `SELECT p.paid, p.mode,
      (SELECT count(*)::int FROM payment_log WHERE order_id=$1 AND message='결제 알림 수신') receipts,
      (SELECT count(*)::int FROM payment_events WHERE order_id=$1) applied,
      (SELECT count(*)::int FROM dispatches WHERE order_id=$1) dispatch
    FROM payments p WHERE p.id=$1`,
    [id],
  );
  const logs = await tx.query<LedgerLog>(
    "SELECT message,created FROM payment_log WHERE order_id=$1 ORDER BY seq",
    [id],
  );
  return { id, ...counts.rows[0], logs: logs.rows } as LedgerSnapshot;
}

/** 결제사의 승인 기록. 가상 결제는 서버가 쓴 행을, 관리자 복구는 이 값을 대조한다 */
export async function lookupApproval(
  tx: Tx,
  id: string,
): Promise<Approval | undefined> {
  const result = await tx.query<Approval>(
    "SELECT order_id,amount,status FROM payment_approvals WHERE order_id=$1",
    [id],
  );
  return result.rows[0];
}

/**
 * 승인 하나를 반영한다: 결제 완료 표시 + 출고 대기 등록.
 * `event`가 이미 있으면(같은 승인을 다시 받음) 아무것도 바꾸지 않는다. 멱등은 payment_events의 기본 키가 지킨다.
 */
export async function applyApproval(
  tx: Tx,
  id: string,
  event: string,
): Promise<void> {
  const inserted = await tx.query(
    "INSERT INTO payment_events VALUES($1,$2) ON CONFLICT DO NOTHING",
    [event, id],
  );
  if (!inserted.rowCount) {
    await record(tx, id, "이미 반영한 결제 · 추가 처리 생략");
    return;
  }
  await tx.query("UPDATE payments SET paid=true WHERE id=$1", [id]);
  await tx.query("INSERT INTO dispatches VALUES($1)", [id]);
  await record(tx, id, "주문 반영 완료 · 출고 대기 등록");
}

/**
 * 결제 알림을 받아 처음 반영한다. `simulateFailure`면 실제 반영 경로를 그대로 돈 뒤
 * 커밋 직전에 되돌려 "승인은 됐는데 주문 반영이 실패한" 상태를 만든다(관리자 복구 체험용).
 */
export async function initialApproval(
  tx: Tx,
  id: string,
  simulateFailure: boolean,
): Promise<void> {
  await record(tx, id, "결제 알림 수신");
  await tx.query("SAVEPOINT initial_apply");
  await applyApproval(tx, id, id);
  if (simulateFailure) {
    await tx.query("ROLLBACK TO SAVEPOINT initial_apply");
    await record(tx, id, "주문 반영 실패 재현 · 출고 보류");
  }
}
