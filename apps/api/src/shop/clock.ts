/**
 * 서버 시계. 픽업 시간 검사(A12)가 쓴다. 테스트는 이 공급자를 바꿔 시각을 고정한다
 * (`builder.overrideProvider(CLOCK).useValue(() => 고정 시각)`).
 */
export const CLOCK = Symbol("CLOCK");
export type Clock = () => Date;
