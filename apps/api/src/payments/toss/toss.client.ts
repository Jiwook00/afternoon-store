import { Inject, Injectable } from "@nestjs/common";
import { TOSS_CONFIG, type TossConfig, widgetKeys } from "./toss.config";

/** 토스 응답 본문. 결제 객체이거나 { code, message } 오류다. 검증은 호출한 쪽이 한다 */
export interface TossPayment {
  orderId?: unknown;
  paymentKey?: unknown;
  totalAmount?: unknown;
  currency?: unknown;
  status?: unknown;
  code?: unknown;
}

export interface TossResponse {
  ok: boolean;
  payment: TossPayment;
}

/**
 * 토스 결제 API(승인·조회). 네트워크 오류·타임아웃·JSON이 아닌 응답은 던진다.
 * 같은 주문의 호출에는 주문번호를 멱등키로 붙여, 다시 보내도 토스가 한 번만 승인한다.
 */
@Injectable()
export class TossClient {
  constructor(@Inject(TOSS_CONFIG) private readonly config: TossConfig) {}

  confirm(orderId: string, paymentKey: string, amount: number) {
    return this.call(
      "/v1/payments/confirm",
      orderId,
      this.config.wait.confirm,
      {
        method: "POST",
        body: JSON.stringify({ orderId, paymentKey, amount }),
      },
    );
  }

  lookup(orderId: string, paymentKey: string) {
    return this.call(
      "/v1/payments/" + encodeURIComponent(paymentKey),
      orderId,
      this.config.wait.lookup,
      { method: "GET" },
    );
  }

  private async call(
    path: string,
    orderId: string,
    timeoutMs: number,
    init: RequestInit,
  ): Promise<TossResponse> {
    const { secret } = widgetKeys(this.config);
    const response = await fetch(this.config.base + path, {
      ...init,
      headers: {
        Authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),
        "Content-Type": "application/json",
        "Idempotency-Key": orderId,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body: unknown = await response.json();
    return {
      ok: response.ok,
      payment: typeof body === "object" && body !== null ? body : {},
    };
  }
}
