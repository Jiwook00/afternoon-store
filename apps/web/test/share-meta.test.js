// 공유 미리보기 주소: 메신저는 og:image·og:url이 절대 주소여야 읽는다 (합격 기준 G3의 자동 확인)
// @ts-check
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSiteOrigin, withShareUrl } from "../plugins/share-meta.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("G3 사이트 주소가 있으면 og:url과 og:image가 절대 주소가 된다", () => {
  const out = withShareUrl(html, "https://shop.dwook.co");
  assert.match(
    out,
    /<meta property="og:url" content="https:\/\/shop\.dwook\.co\/" \/>/,
  );
  assert.match(
    out,
    /<meta property="og:image" content="https:\/\/shop\.dwook\.co\/img\/og\.jpg" \/>/,
  );
  assert.doesNotMatch(out, /content="\/img\/og\.jpg"/);
});

test("G3 끝에 슬래시가 있어도 같은 결과", () => {
  assert.equal(
    withShareUrl(html, "https://shop.dwook.co/"),
    withShareUrl(html, "https://shop.dwook.co"),
  );
});

test("G3 출처가 아닌 값은 거절한다(경로·쿼리·계정·http(s) 아님)", () => {
  for (const bad of [
    "https://shop.dwook.co/path",
    "https://shop.dwook.co/?a=1",
    "https://user:pw@shop.dwook.co",
    "ftp://shop.dwook.co",
    "not a url",
  ]) {
    assert.throws(() => parseSiteOrigin(bad), Error, bad);
  }
});

test("G3 og:image 태그가 없는 페이지는 알려 준다", () => {
  assert.throws(() => withShareUrl("<html></html>", "https://shop.dwook.co"));
});
