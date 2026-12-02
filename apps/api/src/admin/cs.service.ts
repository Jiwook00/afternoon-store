import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Db } from "../db/db";
import type { LedgerSnapshot } from "../ledger/ledger";
import { ensureSamples } from "../shop/samples";
import { ShopService, type OrderAction } from "../shop/shop.service";
import { adminOrder, isCold, isPickup, type OrderRow } from "./admin-order";
import { inventoryOf } from "./inventory";

const ACTIONS: OrderAction[] = ["pack", "ship", "deliver", "cancel", "recover"];
const ADDRESS_REASONS = ["배송지 확인 요청", "배송지 변경 문의"];

export interface Tasks {
  /** 승인 확인이 필요한 주문 */
  payment: number;
  /** 출고 대기(결제완료 배송 주문) */
  dispatch: number;
  /** 그중 냉장 포장 */
  cold: number;
  /** 픽업 준비 대기(결제완료 픽업 주문) */
  pickup: number;
  /** 송장 등록 대기(배송준비중) */
  tracking: number;
  /** 미처리 문의 */
  inquiry: number;
  /** 재고가 2개 이하이거나 판매중지인 옵션(숨김 제외) */
  low: number;
}

export interface AccessRecord {
  account: string;
  field: string;
  reason: string;
  created: Date;
}

/** CS 업무: 주문 확인, 배송 상태 변경, 문의 처리, 개인정보 열람 */
@Injectable()
export class CsService {
  constructor(
    private readonly db: Db,
    private readonly shop: ShopService,
  ) {}

  /** 할 일 숫자(MD·CS 첫 화면). 처음 연 체험 공간이면 샘플 주문부터 만든다 */
  async tasks(session: string): Promise<Tasks> {
    await ensureSamples(this.db, session);
    const [orders, inventory] = await Promise.all([
      this.db.query<OrderRow>(
        "SELECT stage,receipt,inquiry,inquiry_closed FROM shop_orders WHERE session=$1",
        [session],
      ),
      inventoryOf(this.db, session),
    ]);
    const paid = orders.rows.filter((row) => row.stage === "결제완료");
    const shipped = paid.filter((row) => !isPickup(row));
    return {
      payment: orders.rows.filter((row) => row.stage === "승인 확인 중").length,
      dispatch: shipped.length,
      cold: shipped.filter(isCold).length,
      pickup: paid.length - shipped.length,
      tracking: orders.rows.filter((row) => row.stage === "배송준비중").length,
      inquiry: orders.rows.filter((row) => row.inquiry && !row.inquiry_closed)
        .length,
      low: inventory.filter(
        (item) =>
          item.sale !== "숨김" && (item.stock <= 2 || item.sale === "판매중지"),
      ).length,
    };
  }

  async orders(session: string) {
    await ensureSamples(this.db, session);
    const result = await this.db.query<OrderRow>(
      "SELECT * FROM shop_orders WHERE session=$1 ORDER BY created DESC",
      [session],
    );
    return result.rows.map(adminOrder);
  }

  async order(session: string, id: string) {
    return adminOrder(await this.scopedOrder(session, id));
  }

  /** 문의를 처리 완료로 바꾼다. 문의가 없는 주문은 409 */
  async resolveInquiry(session: string, id: string): Promise<{ closed: true }> {
    await this.scopedOrder(session, id);
    const result = await this.db.query(
      "UPDATE shop_orders SET inquiry_closed=true WHERE session=$1 AND id=$2 AND inquiry IS NOT NULL",
      [session, id],
    );
    if (!result.rowCount)
      throw new ConflictException("처리할 문의가 없습니다.");
    return { closed: true };
  }

  /** 배송 전환·취소·승인 복구. 상태 규칙은 고객 취소와 같은 `changeOrder` 하나다 */
  changeOrder(
    session: string,
    id: string,
    body: unknown,
  ): Promise<LedgerSnapshot> {
    const input = (body ?? {}) as { action?: unknown; tracking?: unknown };
    if (!ACTIONS.includes(input.action as OrderAction))
      throw new BadRequestException("주문 작업을 확인해 주세요.");
    return this.shop.changeOrder(
      session,
      id,
      input.action as OrderAction,
      input,
    );
  }

  /** 이 주문의 개인정보 열람 기록(원문 없이 누가·무엇을·왜·언제) */
  async audit(
    session: string,
    workspace: string,
    id: string,
  ): Promise<AccessRecord[]> {
    await this.scopedOrder(session, id);
    const result = await this.db.query<AccessRecord>(
      `SELECT account,field,reason,created FROM admin_access_log
       WHERE workspace=$1 AND order_id=$2 ORDER BY seq DESC`,
      [workspace, id],
    );
    return result.rows;
  }

  /**
   * 수령인·주소 원문. 사유가 목록에 있어야 하고, 기록을 남긴 뒤에만 원문을 돌려준다.
   * 기록에는 원문을 남기지 않는다.
   */
  async revealAddress(
    session: string,
    admin: { role: string; workspace: string },
    id: string,
    body: unknown,
  ): Promise<{ address: string; recipient: string }> {
    const order = await this.scopedOrder(session, id);
    const reason = (body as { reason?: unknown } | null)?.reason;
    if (typeof reason !== "string" || !ADDRESS_REASONS.includes(reason))
      throw new BadRequestException("열람 사유를 선택해 주세요.");
    await this.db.query(
      `INSERT INTO admin_access_log(workspace,order_id,account,field,reason)
       VALUES($1,$2,$3,'수령인·샘플 주소',$4)`,
      [admin.workspace, id, admin.role, reason],
    );
    return {
      address: order.receipt.address,
      recipient: order.receipt.recipient ?? "샘플고객",
    };
  }

  private async scopedOrder(session: string, id: string): Promise<OrderRow> {
    const result = await this.db.query<OrderRow>(
      "SELECT * FROM shop_orders WHERE session=$1 AND id=$2",
      [session, id],
    );
    const row = result.rows[0];
    if (!row)
      throw new NotFoundException("이 체험 공간에서 주문을 찾을 수 없습니다.");
    return row;
  }
}
