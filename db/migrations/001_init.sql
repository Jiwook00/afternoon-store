-- 오후상점 스키마: 결제·출고 장부, 상점(체험 세션별), 관리자.

-- 결제·출고 장부. 주문 하나에 결제 하나라 결제 id가 곧 주문 id다.
-- payments: 주문 금액·결제 방식(shop 가상 결제, shop-toss 토스)·결제 완료 여부
-- payment_approvals: 결제사 승인 기록(가상 결제는 서버가 대신 쓴다)
-- payment_events: 반영한 승인. 기본 키가 멱등 장치다(같은 승인은 한 번만 반영)
-- dispatches: 출고 대기 등록
-- payment_log: 처리 기록
CREATE TABLE payments (
  id uuid PRIMARY KEY,
  amount integer NOT NULL,
  mode text NOT NULL,
  paid boolean NOT NULL
);

CREATE TABLE payment_approvals (
  order_id uuid PRIMARY KEY REFERENCES payments,
  amount integer NOT NULL,
  status text NOT NULL
);

CREATE TABLE payment_events (
  event_id text PRIMARY KEY,
  order_id uuid UNIQUE REFERENCES payments
);

CREATE TABLE dispatches (
  order_id uuid PRIMARY KEY REFERENCES payments
);

CREATE TABLE payment_log (
  seq bigserial PRIMARY KEY,
  order_id uuid REFERENCES payments,
  message text NOT NULL,
  created timestamptz DEFAULT clock_timestamp()
);

-- 상점 (모두 체험 세션 UUID로 나뉜다)
CREATE TABLE shop_stock (
  session uuid,
  sku text,
  qty integer NOT NULL CHECK (qty >= 0),
  PRIMARY KEY (session, sku)
);

CREATE TABLE shop_toss (
  id uuid PRIMARY KEY REFERENCES payments,
  session uuid NOT NULL,
  receipt jsonb NOT NULL,
  payment_key text UNIQUE,
  state text NOT NULL DEFAULT 'ready'
);

CREATE TABLE shop_orders (
  id uuid PRIMARY KEY REFERENCES payments,
  session uuid NOT NULL,
  receipt jsonb NOT NULL,
  stage text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  tracking text,
  sample boolean NOT NULL DEFAULT false,
  inquiry text,
  inquiry_closed boolean NOT NULL DEFAULT false,
  refund jsonb
);

CREATE INDEX shop_orders_session_created ON shop_orders (session, created DESC);

CREATE TABLE shop_seeded (
  session uuid PRIMARY KEY
);

CREATE TABLE shop_sale (
  session uuid,
  product text,
  status text NOT NULL,
  PRIMARY KEY (session, product)
);

CREATE TABLE shop_merch (
  session uuid,
  kind text NOT NULL CHECK (kind IN ('sets', 'pairs', 'blurbs', 'badges', 'order')),
  key text NOT NULL,
  value jsonb NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session, kind, key)
);

CREATE TABLE shop_merch_log (
  seq bigserial PRIMARY KEY,
  session uuid NOT NULL,
  kind text NOT NULL,
  key text NOT NULL,
  action text NOT NULL CHECK (action IN ('save', 'reset')),
  by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shop_merch_log_session ON shop_merch_log (session, seq DESC);

-- 관리자
CREATE TABLE admin_sessions (
  token text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('MD', 'CS')),
  code text,
  expires timestamptz NOT NULL,
  workspace text NOT NULL
);

CREATE TABLE admin_access_log (
  seq bigserial PRIMARY KEY,
  workspace text NOT NULL,
  order_id text NOT NULL,
  account text NOT NULL,
  field text NOT NULL,
  reason text NOT NULL,
  created timestamptz NOT NULL DEFAULT now()
);

-- Supabase는 public 스키마 테이블을 Data API(anon 키)로 열 수 있다. 이 앱은 Data API를 쓰지 않으므로
-- 모든 테이블에 RLS를 켜고 정책을 두지 않는다(=anon·authenticated 접근 없음).
-- 서버는 테이블 소유자로 붙으므로 영향이 없다. 일반 PostgreSQL(CI)에서도 그대로 돈다.
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_toss ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_seeded ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_sale ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_merch ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_merch_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_access_log ENABLE ROW LEVEL SECURITY;
