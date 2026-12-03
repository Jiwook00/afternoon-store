// @ts-check
// 홈 하단 SNS 피드 데이터(결정 022). 가상 계정이고 화면에서만 쓴다(주문·금액과 관계없어 catalog에 두지 않는다).
// - 계정 이름에 링크를 걸지 않고, 좋아요·댓글·팔로워 수를 두지 않는다.
// - 본문은 네 게시물 모두 같다. 가상 계정임을 밝히고 관리자 체험과 저장소로 안내한다. 고치지 않는다.
// - 게시물마다 다른 것은 사진·태그·날짜·연결 상품(상품 id)이다. 연결 상품이 숨김이면 상품 줄만 뺀다.

export const account = "ohusangjeom.demo";
export const repoUrl = "https://github.com/Jiwook00/afternoon-store";
export const greeting =
  "안녕하세요, 자사몰 데모를 만든 김지욱입니다. 이곳까지 찾아와주셔서 감사합니다. 상품 등록부터 결제, 주문 처리까지 만들었습니다. 주문을 결제하고 관리자 화면에서 바로 확인해 볼 수 있습니다. 열심히 하겠습니다!";

/**
 * 게시물 사진(1:1). 파일이 없으면 brand의 바탕색 판이 남는다
 * @param {string} id
 */
export const feedImage = (id) => "/img/feed/" + id + ".jpg";

/**
 * @typedef {object} Post
 * @property {string} id
 * @property {string} alt 사진 설명. 칸의 접근 이름은 `게시물: {alt}`
 * @property {string} brand 사진이 없을 때 바탕색을 고르는 브랜드 id
 * @property {string} tags
 * @property {string} date YYYY-MM-DD
 * @property {string} [product] 연결 상품 id
 */

/** @type {Post[]} 최신 순 */
export const posts = [
  {
    id: "store-front",
    alt: "Uji Hours 티 하우스 외관",
    brand: "uji-hours",
    tags: "#UjiHours티하우스 #가상매장",
    date: "2026-12-01",
  },
  {
    id: "matcha-levels",
    alt: "진하기가 다른 말차 세 잔",
    brand: "uji-hours",
    tags: "#UjiHours #말차 #진하기",
    date: "2026-11-27",
    product: "matcha-powder",
  },
  {
    id: "pound-butter",
    alt: "버터 파운드 단면과 버터 블록",
    brand: "afternoon-bake",
    tags: "#오후상점베이크 #LeBlanc #파운드",
    date: "2026-11-24",
    product: "cake",
  },
  {
    id: "gift-tins",
    alt: "선물 틴 세 개를 상자에 담는 작업대",
    brand: "ceylon-day",
    tags: "#CeylonDay #홍차선물",
    date: "2026-11-20",
    product: "tea-gift",
  },
];
