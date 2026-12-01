-- 쓰기 요청 속도 제한 카운터. 접속자 키(IP)와 분 단위 창마다 한 행.
-- 함수 인스턴스끼리 메모리를 나누지 않으므로 DB에서 센다. 지난 창의 행은 그 키의 다음 요청이 지운다.
CREATE TABLE rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL,
  PRIMARY KEY (key, window_start)
);

ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
