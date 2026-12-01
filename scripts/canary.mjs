// 일부러 틀린 코드: CI가 막는지 확인하고 PR을 닫는다(병합하지 않는다)
/** @returns {Promise<number>} */
function total() {
  return Promise.resolve(1);
}

/** @type {string} */
const label = 42;

await total();
const broken = { a: 1 };
console.log(label, broken);
