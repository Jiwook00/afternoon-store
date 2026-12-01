-- 작업장 서버가 시작할 때 만들던 스키마의 최종 형태다.
-- 옛 데이터 보정문(stage 이름 변경, workspace 채우기, role_stock 삭제)은 새 DB에 필요 없어 넣지 않는다.
-- 테이블 이름 정리(demo_*)는 M2에서 한다.

-- 결제·출고 장부 (이름은 구형이지만 새 흐름이 모두 쓴다)
CREATE TABLE demo_orders (
  id uuid PRIMARY KEY,
  amount integer NOT NULL,
  mode text NOT NULL,
  paid boolean NOT NULL
);

CREATE TABLE demo_approvals (
  order_id uuid PRIMARY KEY REFERENCES demo_orders,
  amount integer NOT NULL,
  status text NOT NULL
);

CREATE TABLE demo_events (
  event_id text PRIMARY KEY,
  order_id uuid UNIQUE REFERENCES demo_orders
);

CREATE TABLE demo_dispatch (
  order_id uuid PRIMARY KEY REFERENCES demo_orders
);

CREATE TABLE demo_log (
  seq bigserial PRIMARY KEY,
  order_id uuid REFERENCES demo_orders,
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
  id uuid PRIMARY KEY REFERENCES demo_orders,
  session uuid NOT NULL,
  receipt jsonb NOT NULL,
  payment_key text UNIQUE,
  state text NOT NULL DEFAULT 'ready'
);

CREATE TABLE shop_orders (
  id uuid PRIMARY KEY REFERENCES demo_orders,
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
CREATE TABLE role_admin_sessions (
  token text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('MD', 'CS')),
  code text,
  expires timestamptz NOT NULL,
  workspace text NOT NULL
);

CREATE TABLE role_access (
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
ALTER TABLE demo_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_dispatch ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_toss ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_seeded ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_sale ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_merch ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_merch_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_access ENABLE ROW LEVEL SECURITY;
