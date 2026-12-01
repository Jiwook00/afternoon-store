// 공유 미리보기 주소. 메신저는 og:image·og:url이 절대 주소여야 읽는다.
// 상점 주소를 빌드 때 알려 주면(VITE_PUBLIC_SITE_URL) 홈의 메타 태그를 그 주소로 채운다.
// @ts-check

const imageTag = '<meta property="og:image" content="/img/og.jpg" />';

/**
 * 사이트 출처(origin)만 받는다. 경로·쿼리·계정이 붙은 값은 잘못 넣은 것이다.
 * @param {string} value
 * @returns {string}
 */
export function parseSiteOrigin(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("VITE_PUBLIC_SITE_URL은 http(s) 출처여야 합니다: " + value);
  }
  return url.origin;
}

/**
 * @param {string} html 홈 페이지 HTML
 * @param {string} siteUrl
 * @returns {string}
 */
export function withShareUrl(html, siteUrl) {
  const origin = parseSiteOrigin(siteUrl);
  if (!html.includes(imageTag)) {
    throw new Error("홈 HTML에서 og:image 태그를 찾지 못했습니다");
  }
  return html.replace(
    imageTag,
    `<meta property="og:url" content="${origin}/" />\n    <meta property="og:image" content="${origin}/img/og.jpg" />`,
  );
}

/**
 * 빌드할 때 홈(index.html)에만 적용한다. 주소를 안 주면 상대 주소 그대로 둔다.
 * @param {string | undefined} siteUrl
 * @returns {import("vite").Plugin}
 */
export function shareMeta(siteUrl) {
  return {
    name: "share-meta",
    apply: "build",
    transformIndexHtml(html, ctx) {
      if (!siteUrl || ctx.path !== "/index.html") return html;
      return withShareUrl(html, siteUrl);
    },
  };
}
