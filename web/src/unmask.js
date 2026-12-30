// 의뢰서에서 *로 가려진 이름·주소를 엑셀 고객 목록과 대조해 채운다.
//   의뢰서 "김*수 / 경기도 가나시 다라로***번길 ** (마바동, 사아아파트) ***동 ****호"
//   엑셀   "김민수 / 경기도 가나시 다라로123번길 45 (마바동, 사아아파트) 101동 1203호"
// 이름과 주소가 모두 맞고, 맞는 사람이 딱 한 명일 때만 채운다. 애매하면 비워 두고 사용자가 고른다.

// 사진마다 별표 모양이 달라 비슷한 글자를 모두 *로 맞춘다.
export const normalizeStars = (value) =>
  String(value || "").replace(/[＊∗✱✲⁎﹡]/g, "*");
export const isMasked = (value) => normalizeStars(value).includes("*");
// 방문에 꼭 필요한 이름·주소에 가려진 글자가 남았는지
export const needsUnmask = (c) => isMasked(c?.name) || isMasked(c?.addr);
// AI가 *를 통째로 빼먹으면 "다라로번길 (마바동, 사아아파트) 동 호"처럼 숫자 없는 자리가 남는다.
export function missingNumbers(addr) {
  const text = String(addr || "").replace(/\([^)]*\)?/g, " ( ").trim();
  if (!text) return false;
  return (
    // 번길·나길 앞에 숫자가 없음
    /(?:^|[^0-9*\s])\s*번길/.test(text) ||
    /로\s*[가나다라마바사아자차카타파하]길/.test(text) ||
    // 도로 이름 뒤에 건물 번호가 없음
    /(?:로|길)\s*$/.test(text.split(/[(,]/)[0]) ||
    // 동·호 앞이나 '-' 양쪽에 숫자가 없음
    /(?:^|[\s,(])(?:동|호|동\s*호)(?=[\s,(]|$)/.test(text) ||
    /[0-9*]동\s*호(?=[\s,(]|$)/.test(text) ||
    /(?:^|[\s,(])-|-(?=[\s,(]|$)/.test(text)
  );
}
// 가려졌거나 숫자가 빠져 그대로 쓰면 안 되는 고객
export const needsCheck = (c) => needsUnmask(c) || missingNumbers(c?.addr);
// 엑셀 칸이 좁아 뒤가 잘린 주소("서울 강남구 테헤란로 1…")
export const isCutOff = (addr) => /(?:…|\.{2,})\s*$/.test(String(addr || ""));

const nameKey = (value) =>
  normalizeStars(value).replace(/[^가-힣0-9A-Za-z*]/g, "").toUpperCase();
// 띄어쓰기·괄호·쉼표 차이를 없앤다. 숫자끼리 붙어 버리지 않게 그 사이만 '-'로 남긴다.
const addrKey = (value) =>
  normalizeStars(value)
    .replace(/특별자치시|특별자치도|특별시|광역시/g, "")
    .replace(/경기도/g, "경기")
    .replace(/([0-9*])[^가-힣0-9A-Za-z*]+(?=[0-9*])/g, "$1-")
    .replace(/[^가-힣0-9A-Za-z*-]/g, "")
    .replace(/(^|[^0-9*])-+|-+(?=[^0-9*]|$)/g, "$1")
    .toUpperCase();
const pattern = (key, stars) =>
  new RegExp("^" + key.replace(/\*+/g, (run) => `[^-]{${stars(run.length)}}`) + "$");
const exactStars = (n) => String(n);
// AI가 작은 별표 개수를 잘못 셀 수 있어 두 글자까지 차이를 봐준다.
const looseStars = (n) => `${Math.max(1, n - 2)},${n + 2}`;
const letters = (key) => key.replace(/[0-9*-]/g, "");

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// 김*수 ↔ 김민수. 별표 하나는 한 글자다.
export function nameMatches(masked, full) {
  const a = nameKey(masked), b = nameKey(full);
  return !!a && !!b && !isMasked(b) &&
    pattern(a, (n) => (n === 1 ? "1" : looseStars(n))).test(b);
}

// 3: 자릿수까지 모두 맞음, 2: 별표 개수만 다름, 1: 글자가 한두 개 다르거나 엑셀 주소가 잘림, 0: 다른 주소
export function addressMatch(masked, full) {
  const a = addrKey(masked), b = addrKey(full);
  if (!a || !b || isMasked(b)) return 0;
  const al = letters(a), bl = letters(b);
  // 시·구만 보이는 짧은 주소로는 같은 집인지 알 수 없다.
  if (al.length < 6 || bl.length < 6) return 0;
  if (isCutOff(full)) return al.startsWith(bl) ? 1 : 0;
  if (pattern(a, exactStars).test(b)) return 3;
  if (pattern(a, looseStars).test(b)) return 2;
  // 가려지지 않은 숫자가 엑셀에 없으면 다른 집이다.
  const numbers = b.match(/\d+/g) || [];
  const visible = (a.match(/[0-9*]+/g) || []).filter((x) => !x.includes("*"));
  if (!visible.every((x) => numbers.includes(x))) return 0;
  return editDistance(al, bl) <= Math.max(1, Math.floor(al.length * 0.08)) ? 1 : 0;
}

const ADDRESS_FIELDS = ["addr", "fromAddr", "toAddr"];
const levelOf = (c, contact) =>
  Math.max(...ADDRESS_FIELDS.map((f) => (c[f] ? addressMatch(c[f], contact.addr) : 0)));

// 이 고객일 수 있는 엑셀 행. 같은 사람이 주문마다 여러 줄 있으면 하나로 본다.
export function maskCandidates(c, contacts) {
  const people = new Map();
  for (const contact of contacts || []) {
    if (!contact.addr || !nameMatches(c.name, contact.name)) continue;
    const level = levelOf(c, contact);
    if (!level) continue;
    const id = nameKey(contact.name) + "|" + addrKey(contact.addr);
    const person = people.get(id) || { contact, level, phones: new Set() };
    if (contact.phone) person.phones.add(contact.phone);
    people.set(id, person);
  }
  const all = [...people.values()];
  // 글자가 다 맞는 사람이 있으면 글자가 조금 다른 사람은 후보에서 뺀다.
  const strong = all.filter((x) => x.level >= 2);
  return strong.length ? strong : all;
}

function fill(c, contact, phone, sure, fits) {
  const next = {
    ...c,
    name: isMasked(c.name) || !c.name ? contact.name : c.name,
    unmasked: { name: c.name, addr: c.addr, sure },
  };
  if (!isCutOff(contact.addr) && contact.addr)
    for (const f of ADDRESS_FIELDS) if (fits(f)) next[f] = contact.addr;
  if (!c.phoneTouched && phone) next.phone = phone;
  return next;
}

// 딱 한 명과 맞을 때만 채운 새 고객을 돌려준다. 이미 채웠거나 온전한 값은 건드리지 않는다.
export function unmaskCustomer(c, contacts) {
  if (c.source !== "form" || !needsCheck(c)) return c;
  if (c.unmasked && !needsUnmask(c)) return c;
  const found = maskCandidates(c, contacts);
  if (found.length !== 1) return c;
  const { contact, level, phones } = found[0];
  return fill(
    c,
    contact,
    // 같은 사람인데 번호가 서로 다르면 어느 것인지 몰라 비워 둔다.
    phones.size === 1 ? [...phones][0] : "",
    level === 3,
    (f) => (isMasked(c[f]) || missingNumbers(c[f])) && addressMatch(c[f], contact.addr) > 0,
  );
}

// 사용자가 엑셀 행을 직접 고른 경우. 이동 의뢰서는 방문지와 같은 칸(설치·해체 주소)도 함께 채운다.
// AI가 이름의 *도 빼먹었을 수 있어(김수) 이름은 늘 엑셀 것으로 바꾼다.
export const pickContact = (c, contact) => ({
  ...fill(c, contact, contact.phone, true, (f) => f === "addr" || (!!c[f] && c[f] === c.addr)),
  name: contact.name,
});
