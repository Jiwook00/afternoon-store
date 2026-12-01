-- 체험 공간을 만든 시각. 오래된 체험 공간을 지우는 기준이다(샘플 주문의 created는 과거로 채워져 쓸 수 없다).
ALTER TABLE shop_seeded ADD COLUMN created timestamptz NOT NULL DEFAULT now();
CREATE INDEX shop_seeded_created ON shop_seeded (created);
