// 테스트용 토스 결제 API. 결제키 접두사로 시나리오를 고른다.
//   done-     승인 성공
//   aborted-  승인 거절(상태 ABORTED), expired- 결제 만료(상태 EXPIRED)
//   loss-     승인은 처리하지만 응답을 보내지 않는다(응답 유실 → 클라이언트 타임아웃)
// 조회는 처리한 결제를 돌려주고, 없으면 404 NOT_FOUND_PAYMENT. 받은 요청은 모두 기록한다.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface MockRequest {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown> | undefined;
}

interface Payment {
  orderId: string;
  paymentKey: string;
  totalAmount: number;
  currency: "KRW";
  status: string;
}

export interface TossMock {
  url: string;
  requests: MockRequest[];
  /** 이 결제키로 온 요청만 */
  requestsFor(paymentKey: string): MockRequest[];
  close(): Promise<void>;
}

async function readBody(
  req: IncomingMessage,
): Promise<Record<string, unknown> | undefined> {
  let text = "";
  for await (const chunk of req) text += String(chunk);
  return text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
}

export async function startTossMock(): Promise<TossMock> {
  const payments = new Map<string, Payment>();
  const requests: MockRequest[] = [];

  const server: Server = createServer((req, res) => {
    void (async () => {
      const body = await readBody(req);
      const path = req.url ?? "";
      requests.push({
        method: req.method ?? "",
        path,
        headers: req.headers,
        body,
      });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (req.method === "POST" && path === "/v1/payments/confirm") {
        const paymentKey = String(body?.paymentKey);
        const existing = payments.get(paymentKey);
        if (existing) {
          send(existing.status === "DONE" ? 200 : 400, existing);
          return;
        }
        const status = paymentKey.startsWith("aborted-")
          ? "ABORTED"
          : paymentKey.startsWith("expired-")
            ? "EXPIRED"
            : "DONE";
        const payment: Payment = {
          orderId: String(body?.orderId),
          paymentKey,
          totalAmount: Number(body?.amount),
          currency: "KRW",
          status,
        };
        payments.set(paymentKey, payment);
        if (paymentKey.startsWith("loss-")) return; // 처리는 했지만 응답이 오지 않는다
        if (status !== "DONE") {
          send(400, { code: "REJECT_CARD_PAYMENT", message: "거절" });
          return;
        }
        send(200, payment);
        return;
      }

      const lookup = /^\/v1\/payments\/([^/]+)$/.exec(path);
      if (req.method === "GET" && lookup?.[1]) {
        const payment = payments.get(decodeURIComponent(lookup[1]));
        if (!payment) {
          send(404, { code: "NOT_FOUND_PAYMENT", message: "없음" });
          return;
        }
        send(200, payment);
        return;
      }
      send(404, { code: "NOT_FOUND" });
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    requestsFor: (paymentKey) =>
      requests.filter(
        (r) =>
          r.body?.paymentKey === paymentKey ||
          r.path.endsWith("/" + encodeURIComponent(paymentKey)),
      ),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
