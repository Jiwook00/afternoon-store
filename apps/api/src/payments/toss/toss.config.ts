import { ServiceUnavailableException } from "@nestjs/common";

/**
 * 토스 호출 대기 시간. 승인은 토스가 권하는 최소 60초에 여유를 둔 65초, 조회는 15초.
 * 바꾸면 최악 경로(조회 → 승인 → 조회)가 프록시 한도 안인지 B8 테스트가 본다.
 */
export const TOSS_WAIT_MS = { lookup: 15_000, confirm: 65_000 } as const;
export const TOSS_WORST_CASE_MS =
  TOSS_WAIT_MS.lookup + TOSS_WAIT_MS.confirm + TOSS_WAIT_MS.lookup;
/** 화면(Vercel) → API 외부 rewrite가 응답을 기다리는 최대 시간 */
export const VERCEL_PROXY_LIMIT_MS = 120_000;

export interface TossConfig {
  /** 토스 API 주소. 테스트는 모의 서버 주소를 준다 */
  base: string;
  clientKey: string | undefined;
  secretKey: string | undefined;
  wait: { lookup: number; confirm: number };
}

export const TOSS_CONFIG = Symbol("TOSS_CONFIG");

export function tossConfigFromEnv(env = process.env): TossConfig {
  return {
    base: env.TOSS_API_BASE ?? "https://api.tosspayments.com",
    clientKey: env.TOSS_CLIENT_KEY,
    secretKey: env.TOSS_SECRET_KEY,
    wait: { ...TOSS_WAIT_MS },
  };
}

/** 결제위젯 테스트 키만 받는다(실제 결제 키·다른 연동 방식 키는 503). 키 값은 응답·기록에 남기지 않는다 */
export function widgetKeys(config: TossConfig): {
  client: string;
  secret: string;
} {
  const { clientKey: client, secretKey: secret } = config;
  if (!client?.startsWith("test_gck_") || !secret?.startsWith("test_gsk_"))
    throw new ServiceUnavailableException(
      "결제위젯 테스트 키 설정을 확인해 주세요.",
    );
  return { client, secret };
}
