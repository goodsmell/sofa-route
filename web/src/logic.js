import { legInfo, fmtDuration, routeTotals, GEO_VERSION, invalidateAddress } from "./tmapRoute.js";
import { workMin } from "./timeRules.js";
import { isMasked, needsCheck, nameMatches, unmaskCustomer } from "./unmask.js";
import {documentTypeLabel, documentDateLabel, documentAddressLabel, documentSpecificFields} from './documentTypes.js';
export { workMin } from "./timeRules.js";
export const KEY = "sofa-route-v1",
  HISTORY_KEY = "sofa-route-history-v1",
  TABKEY = "sofa-route-tab";
export const SLOT = {
  am: { label: "오전", s: 540, e: 780 },
  pm: { label: "오후", s: 780, e: 1020 },
  any: { label: "시간 지정 없음", s: 540, e: 1020 },
};
export const toMin = (s) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(s || "");
  return m ? +m[1] * 60 + +m[2] : 480;
};
export const fmt = (m) => {
  m = Math.round(m);
  return (
    String(Math.floor(m / 60)).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0")
  );
};
export const digits = (s) => String(s || "").replace(/[^0-9+]/g, "");
export const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
export const shiftDate = (date, days) => {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};
// 일정 계산의 출발 시간은 항상 06:40이다. 배송 시작을 누른 시각(startedAt)은 따로 둔다.
export const DEPART = "06:40";
export const emptyDay = (date) => ({
  example: false,
  date,
  depart: DEPART,
  start: "그레이박스 (경기 안산시 단원구 해봉로 232)",
  end: "팔곡화물차고지 (경기 안산시 상록구 팔곡산단1길 13)",
  endTravel: 30,
  list: [],
  contacts: [],
  imports: [],
});
export function deleteCustomer(day, id) {
  const customer = day.list.find((item) => item.id === id);
  if (!customer) return day;
  const imports = (day.imports || day.list.filter((item) => item.source === "form"))
    .filter((item) => item.id !== id && !(customer.imageId && item.imageId === customer.imageId && item.name === customer.name));
  return {
    ...day,
    list: day.list.filter((item) => item.id !== id).map((item) => ({
      ...item, travel: 30, travelKm: undefined, travelFrom: undefined, travelVersion: undefined,
    })),
    imports,
    plans: null,
    phase: day.list.length === 1 ? "draft" : day.phase,
    endTravel: 30, endTravelKm: undefined, endFrom: undefined, endTravelVersion: undefined,
  };
}
export function deleteDayCustomers(day) {
  return { ...day, list: [], contacts: [], imports: [], plans: null, phase: "draft",
    endTravel: 30, endTravelKm: undefined, endFrom: undefined, endTravelVersion: undefined };
}
export function restoreDay(stored, storedHistory = {}, current = shiftDate(today(), 1)) {
  const history = { ...storedHistory };
  const staleEmptyDay = stored?.date < current &&
    Array.isArray(stored.list) && !stored.list.length &&
    !stored.imports?.length && !stored.contacts?.length;
  let day = stored && Array.isArray(stored.list) && !staleEmptyDay ? stored : emptyDay(current);
  day = {
    ...emptyDay(day.date || current),
    ...day,
    contacts: day.contacts || [],
    imports: day.imports || day.list.filter((customer) => customer.source === "form"),
  };
  // 예전에는 배송 시작을 누르면 출발 시간이 그 시각으로 바뀌었다. 저장된 값도 06:40으로 되돌린다.
  if (day.depart !== DEPART) {
    if (day.phase === "driving" && !day.startedAt) day.startedAt = day.depart;
    day.depart = DEPART;
  }
  if (day.end === "팔곡화물차고지 (경기 안산시 팔곡산단1길 13)") {
    day.end = "팔곡화물차고지 (경기 안산시 상록구 팔곡산단1길 13)";
    day.plans = null;
    day.endTravelKm = undefined;
    day.endFrom = undefined;
    day.endTravelVersion = undefined;
  }
  day.list = day.list.map((customer) =>
    /^0508/.test(digits(customer.phone))
      ? {
          ...customer,
          safePhone: customer.phone,
          phone: "",
          verified: customer.verified !== false,
        }
      : { ...customer, verified: customer.verified !== false },
  );
  for (const customer of day.list) {
    if (customer.source === 'manual') continue;
    const corrected = normalizeOcrAddress(customer.addr);
    if (corrected !== customer.addr) day = invalidateAddress(day, customer.id, {addr: corrected});
  }
  if (day.date) history[day.date] = structuredClone(day);
  return { d: day, h: history };
}
export const normalizePhone = (s) => {
  const d = digits(s);
  // 서울 지역번호(02)는 9~10자리: 02-123-4567, 02-1234-5678
  if (/^02\d{7,8}$/.test(d)) return d.replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3");
  return d.length === 11
    ? d.replace(/^(\d{3})(\d{4})(\d{4})$/, "$1-$2-$3")
    : d.length === 12
      ? d.replace(/^(\d{4})(\d{4})(\d{4})$/, "$1-$2-$3")
      : d.length === 10
        ? d.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3")
        : d;
};
// 걸 수 있는 번호 모양인지 본다. 02 지역번호는 9자리부터, 나머지는 10~12자리.
export const isValidPhone = (s) => {
  const d = String(s || "").replace(/\D/g, "");
  // 010-0000-0000, 02-000-0000처럼 국번 뒤가 전부 0인 번호는 빈칸 대신 채운 가짜 번호다.
  if (/^(?:02|0\d{2})0{7,8}$/.test(d)) return false;
  return /^02\d{7,8}$/.test(d) || /^0[1-9]\d{8,10}$/.test(d);
};
// 안심번호(0508)인지
export const isSafePhone = (s) => /^0508/.test(String(s || "").replace(/\D/g, ""));
// 특이사항에 "버리는 쇼파 있음", "내리는 소파 있어요"처럼 적혀 있으면 기존 소파를 수거해야 한다.
export const mentionsOldSofaPickup = (text) =>
  /(?:버리|버릴|버려|내리|내릴|내려|폐기)[가-힣]*\s*(?:쇼파|소파)|기존\s*(?:쇼파|소파)\s*(?:수거|폐기|BS)/i.test(String(text || ""));
export const normalizeOcrAddress = (value) => String(value || '').replace(/충부대로/g, '중부대로');
// '→'로 시작하는 줄은 위 제품에 딸린 구성품 표시라 제품 목록에서 뺀다.
// 사진마다 화살표 모양이 달라 →, ↳, ➔, ⇒, └, ->, => 를 모두 본다.
export const isSubProduct = (s) =>
  /^\s*(?:[→↳↪➔➜➝➞⇒⇨▶└]|->|=>|ㄴ\s)/.test(String(s || ""));
export const cleanProductRows = (rows) => (rows || []).filter((s) => !isSubProduct(s));
// 화면에 보일 제품 목록
export const productList = (c) =>
  cleanProductRows(c?.productRows?.length ? c.productRows : [c?.prod]).filter(Boolean);
export function baseCustomer(x = {}) {
  const productRows = cleanProductRows(x.productRows).filter(Boolean);
  return {
    id: crypto.randomUUID(),
    source: x.source || "manual",
    documentType: x.documentType || "",
    imageId: x.imageId || "",
    name: x.name || "",
    addr: x.addr || "",
    fromAddr: x.fromAddr || "",
    toAddr: x.toAddr || "",
    requestReason: x.requestReason || "",
    requestDetails: x.requestDetails || "",
    orderNo: x.orderNo || "",
    siteNo: x.siteNo || "",
    phone: x.phone || "",
    safePhone: x.safePhone || "",
    phone2: x.phone2 || "",
    installDate: x.installDate || "",
    slot: x.slot || "any",
    promiseTime: x.promiseTime || "",
    callMemo: x.callMemo || "",
    callConfirmed: !!x.callConfirmed,
    noelev: !!x.noelev,
    elevSize: x.elevSize || "",
    elevatorKnown: !!x.elevatorKnown,
    ladderNeeded: !!x.ladderNeeded,
    ladderKnown: !!x.ladderKnown,
    bs: !!x.bs,
    single: !!x.single,
    call: !!x.call,
    sorry: !!x.sorry,
    prod: (!isSubProduct(x.prod) && x.prod) || productRows[0] || "",
    productRows,
    weight: x.weight || "",
    mapAddr: x.mapAddr || "",
    memo: x.memo || "",
    travel: x.travel ?? 30,
    work: x.work || "",
    verified: x.verified !== false,
    done: !!x.done,
    arrivedAt: x.arrivedAt || "",
    doneAt: x.doneAt || "",
  };
}
// 물건 무게(kg). 모르면 null
export const weightKg = (c) => (+c.weight > 0 ? +c.weight : null);
// 현장 작업 시간만 반환한다. 이동은 방문 시각을 계산할 때 따로 더한다.
export const serviceMin = (c) => workMin(c);
export function softUnmet(c, start) {
  const m = c.memo || "";
  return /가능하면\s*늦게|가장\s*늦게|늦은\s*시간/.test(m) && start < 900
    ? "늦은 방문 요청 확인"
    : /가능하면\s*이르게|가장\s*이르게|이른\s*시간/.test(m) && start > 660
      ? "이른 방문 요청 확인"
      : "";
}
export function visitWindow(c) {
  if (/^\d{2}:\d{2}$/.test(c.promiseTime || "")) {
    const s = toMin(c.promiseTime);
    return { label: c.promiseTime + " 약속", s, e: s + 30 };
  }
  return SLOT[c.slot] || SLOT.any;
}
export function compute(day) {
  let t = toMin(day.depart),
    rows = [];
  for (const [index, c] of day.list.entries()) {
    const travel = legInfo(day, index).min;
    const sl = visitWindow(c),
      reach = t + travel,
      start = c.arrivedAt ? toMin(c.arrivedAt) : Math.max(reach, sl.s),
      wait = start - reach,
      end = start + serviceMin(c, travel),
      flags = [];
    if (start >= sl.e && (c.slot === "am" || c.slot === "pm" || c.promiseTime)) flags.push(["bad", sl.label + " 시간 넘김"]);
    else if (start >= 1020) flags.push(["warn", "17시 넘어 도착"]);
    if (c.noelev) flags.push(["", "엘리베이터 없음"]);
    if (c.bs) flags.push(["", "기존 소파 수거"]);
    if (c.elevSize) flags.push(["", "엘리베이터 " + c.elevSize]);
    if (c.call) flags.push(["call", "전날 전화"]);
    if (c.sorry) flags.push(["call", "양해 전화"]);
    if (softUnmet(c, start)) flags.push(["call", "방문 순서 요청 확인"]);
    if (c.verified === false) flags.push(["warn", "사진 글자 확인"]);
    rows.push({ c, start, end, wait, flags, sl, travel });
    t =
      c.done && /^\d{2}:\d{2}$/.test(c.doneAt || "")
        ? Math.max(toMin(day.depart), toMin(c.doneAt))
        : end;
  }
  return { rows, home: t + legInfo(day, day.list.length).min, last: t };
}
export function precallList(rows) {
  return rows
    .map((r, i) => {
      const c = r.c,
        why = [];
      if (c.done) return null;
      if (
        c.call ||
        /전날|해피콜|진입시간|설치\s*전날|배송\s*전\s*연락/.test(c.memo || "")
      )
        why.push("전날 연락 요청");
      if (r.start >= r.sl.e && (c.slot === "am" || c.slot === "pm" || c.promiseTime)) why.push(r.sl.label + " 약속 · 시간 조율");
      if (r.start >= 1020) why.push("늦은 도착 안내");
      if (c.sorry) why.push("양해 전화");
      if (softUnmet(c, r.start)) why.push(softUnmet(c, r.start));
      return why.length ? { i, c, why } : null;
    })
    .filter(Boolean);
}
export function areaKey(addr) {
  const m = String(addr || "").match(
    /(?:특별시|광역시|특별자치시|도)?\s*([가-힣]+시)\s*([가-힣]+구|[가-힣]+군)?/,
  );
  return m
    ? (m[1] + " " + (m[2] || "")).trim()
    : String(addr || "")
        .split(/\s+/)
        .slice(0, 2)
        .join(" ");
}
function score(day, list) {
  let t = toMin(day.depart),
    score = 0,
    previous = areaKey(day.start);
  for (const c of list) {
    const area = areaKey(c.addr),
      sl = visitWindow(c),
      travel = c.travelKm != null && c.travelVersion !== GEO_VERSION ? 30 : (c.travel == null || c.travel === "" ? 30 : +c.travel),
      reach = t + travel,
      start = Math.max(reach, sl.s);
    if (start >= sl.e && (c.slot === "am" || c.slot === "pm" || c.promiseTime)) score += 10000 + (start - sl.e + 1) * 100;
    score += Math.max(0, start - reach) * 0.3;
    if (area !== previous)
      score += area.split(" ")[0] === previous.split(" ")[0] ? 12 : 30;
    if (/성남시|판교|분당/.test(c.addr) && start < 600) score += 250;
    if (/이천시|여주시|원주시|강원/.test(c.addr) && start >= 720) score += 120;
    if (softUnmet(c, start)) score += 40;
    previous = area;
    t =
      c.done && /^\d{2}:\d{2}$/.test(c.doneAt || "")
        ? toMin(c.doneAt)
        : start + serviceMin(c, travel);
  }
  if (list.length) {
    const last = list.at(-1).addr || "";
    score += /안산시/.test(last) ? 0 : /화성시|수원시/.test(last) ? 35 : 90;
  }
  return score;
}
// firstId를 주면 그 고객을 남은 집 중 첫 집으로 고정한다.
export function recommendOrder(day, firstId) {
  const fixed = day.list.filter((c) => c.done),
    rest = day.list.filter((c) => !c.done);
  if (rest.length < 2) return day;
  const first = (firstId && rest.find((c) => c.id === firstId)) || null,
    lock = first ? 1 : 0,
    pin = (list) => (first ? [first, ...list.filter((c) => c !== first)] : list);
  const slotOrder = { am: 0, any: 1, pm: 2 };
  let best = rest
    .slice()
    .sort(
      (a, b) =>
        visitWindow(a).s - visitWindow(b).s ||
        slotOrder[a.slot] - slotOrder[b.slot] ||
        areaKey(a.addr).localeCompare(areaKey(b.addr), "ko"),
    );
  best = pin(best);
  if (score(day, [...fixed, ...pin(rest)]) < score(day, [...fixed, ...best]))
    best = pin(rest.slice());
  for (let pass = 0; pass < 12; pass++) {
    let candidate = best,
      candidateScore = score(day, [...fixed, ...best]);
    for (let i = lock; i < best.length; i++)
      for (let j = lock; j < best.length; j++) {
        if (i === j) continue;
        const next = best.slice(),
          [item] = next.splice(i, 1);
        next.splice(j, 0, item);
        const value = score(day, [...fixed, ...next]);
        if (value < candidateScore) {
          candidate = next;
          candidateScore = value;
        }
      }
    if (candidate === best) break;
    best = candidate;
  }
  return { ...day, list: [...fixed, ...best] };
}
// 이름·주소가 같아도 주문번호가 다르면 따로 배송하는 다른 주문이다(한 집에 의뢰서 두 장).
const sameOrder = (a, b) => {
  const no = (x) => String(x || "").replace(/\D/g, "");
  return !no(a.orderNo) || !no(b.orderNo) || no(a.orderNo) === no(b.orderNo);
};
const same = (a, b) => {
  // 이름·주소가 가려졌거나 숫자가 빠졌으면 다른 집도 똑같아 보인다. 주문번호가 같을 때만 같은 의뢰서로 본다.
  if (needsCheck(a) || needsCheck(b)) {
    const no = (x) => String(x.orderNo || "").replace(/\D/g, "");
    return (
      !!no(a) &&
      no(a) === no(b) &&
      (!a.documentType || !b.documentType || a.documentType === b.documentType) &&
      (nameMatches(a.name, b.name) || nameMatches(b.name, a.name) || a.name === b.name)
    );
  }
  const clean = (x) => String(x || "").replace(/[^가-힣0-9]/g, "");
  return (
    sameOrder(a, b) &&
    clean(a.name) &&
    clean(a.name) === clean(b.name) &&
    (!a.documentType || !b.documentType || a.documentType === b.documentType) &&
    (clean(a.addr) === clean(b.addr) || a.source !== b.source)
  );
};
export function mergeCustomer(day, c) {
  const next = structuredClone(day),
    matches = next.list.filter((x) => same(x, c)),
    found = matches.length === 1 ? matches[0] : null;
  if (!found && c.source === "list") {
    if (
      !next.contacts.some(
        (x) =>
          x.name.replace(/\s/g, "") === c.name.replace(/\s/g, "") &&
          digits(x.phone) === digits(c.phone),
      )
    )
      next.contacts.push(baseCustomer(c));
    return next;
  }
  if (!found) {
    const person = baseCustomer(c),
      contacts = next.contacts.filter((x) => same(x, person));
    if (contacts.length === 1) {
      person.phone = contacts[0].phone || person.phone;
      next.contacts = next.contacts.filter((x) => x !== contacts[0]);
    }
    next.list.push(person);
    return next;
  }
  for (const f of ["phone", "safePhone", "phone2", "installDate", "prod", "elevSize", "weight", "documentType", "fromAddr", "toAddr", "requestReason", "requestDetails", "orderNo", "siteNo"])
    if (c[f] && !found[f]) found[f] = c[f];
  if (c.productRows?.length && !found.productRows?.length) found.productRows = c.productRows;
  if (c.elevatorKnown) found.elevatorKnown = true;
  if (c.ladderKnown && !found.ladderKnown) { found.ladderKnown = true; found.ladderNeeded = !!c.ladderNeeded; }
  if (c.imageId) found.imageId = c.imageId;
  if (isMasked(found.name) && c.name && !isMasked(c.name)) found.name = c.name;
  if (c.addr && (isMasked(found.addr) ? !isMasked(c.addr) : !isMasked(c.addr) && c.addr.length > (found.addr || "").length))
    found.addr = c.addr;
  if (c.slot && (c.source === "form" || c.slot !== "any")) found.slot = c.slot;
  if (c.memo && !found.memo?.includes(c.memo))
    found.memo = [found.memo, c.memo].filter(Boolean).join(" · ");
  for (const f of ["noelev", "bs", "single", "call"])
    found[f] = !!(found[f] || c[f]);
  found.verified = found.verified && c.verified !== false;
  return next;
}
// 같은 이름의 의뢰서가 여러 장이어도 주소가 모두 같으면 한 사람이라 고객 번호를 함께 붙인다.
export const onePlace = (forms) =>
  new Set(forms.map((item) => String(item.addr || "").replace(/[^가-힣0-9]/g, ""))).size === 1;
export function applyPhotoImports(day, items) {
  const contacts = items.filter((item) => item.source === "list");
  const reveal = (item) => {
    const { unmasked, ...rest } = unmaskCustomer(item, contacts);
    return rest;
  };
  const forms = items.filter((item) => item.source === "form").map(reveal);
  let next = structuredClone(day);
  // 이미 확정한 고객 중 가려진 채 저장된 사람도 엑셀과 대조해 채운다.
  for (const item of next.list.filter((c) => c.source === "form" && needsCheck(c)))
    next = invalidateAddress(next, item.id, reveal(item));
  next.imports = (next.imports || next.list.filter((item) => item.source === "form"))
    .filter((item) => item.source === "form")
    .map(reveal);
  for (const form of forms) next = mergeCustomer(next, { ...form, verified: true });
  const clean = (name) => String(name || "").replace(/\s/g, "");
  const unmatched = [];
  let matched = 0;
  const contactNumbers = new Map();
  for (const contact of contacts) {
    const name = clean(contact.name);
    const numbers = contactNumbers.get(name) || new Set();
    numbers.add(digits(normalizePhone(contact.phone)));
    contactNumbers.set(name, numbers);
  }
  for (const contact of contacts) {
    const phone = normalizePhone(contact.phone);
    const candidates = next.list.filter((item) => item.source === "form" && clean(item.name) === clean(contact.name));
    if (!candidates.length || !onePlace(candidates) || contactNumbers.get(clean(contact.name)).size !== 1 || !/^010\d{8}$/.test(digits(phone))) {
      unmatched.push(contact);
      continue;
    }
    for (const candidate of candidates) candidate.phone = phone;
    matched++;
    next.imports = next.imports.map((item) =>
      clean(item.name) === clean(candidates[0].name) && item.addr === candidates[0].addr
        ? { ...item, phone }
        : item,
    );
  }
  next.imports.push(...forms.map((form) => {
    const customer = next.list.find((item) => item.source === "form" && clean(item.name) === clean(form.name) && item.addr === form.addr && item.documentType === form.documentType && sameOrder(item, form));
    return { ...form, phone: customer?.phone || form.phone, verified: true };
  }));
  return { day: next, matched, unmatched, formsAdded: forms.length };
}
export function fillMissingFormFields(current, read) {
  const next = {...current};
  for (const field of ['documentType','fromAddr','toAddr','requestReason','requestDetails','orderNo','siteNo'])
    if (!next[field] && read[field]) next[field] = read[field];
  if (!next.prod && read.prod) next.prod = read.prod;
  if (!next.productRows?.length && read.productRows?.length) next.productRows = read.productRows;
  if (!next.installDate && read.installDate) next.installDate = read.installDate;
  if (!next.ladderKnown && read.ladderKnown) { next.ladderKnown = true; next.ladderNeeded = !!read.ladderNeeded; }
  if (weightKg(next) == null && weightKg(read) != null) next.weight = read.weight;
  if (!next.noelev && !next.elevSize && !next.elevatorKnown && read.elevatorKnown) {
    next.noelev = !!read.noelev;
    next.elevatorKnown = true;
    next.elevSize = read.elevSize || '';
  }
  return next;
}
export function stopFacts(c) {
  const type = c.documentType || 'dispatch';
  const facts = [
    ['문서', documentTypeLabel(type)],
    [documentDateLabel(type), c.installDate || '확인 필요'],
    [documentAddressLabel(type), c.addr || '확인 필요'],
    ...documentSpecificFields(c),
  ];
  if (['dispatch','return','incident'].includes(type) && (c.productRows?.length || c.prod || type === 'dispatch'))
    facts.push(["제품", productList(c).join(" · ") || "확인 필요"]);
  if (type === 'dispatch') facts.push(
    [
      "엘리베이터",
      c.noelev
        ? "없음 · 계단 작업"
        : c.elevSize
          ? "있음 · " + c.elevSize
          : c.elevatorKnown
            ? "있음"
          : "확인 필요",
    ],
    ["무게", weightKg(c) != null ? weightKg(c) + "kg" : "확인 필요"],
    ["사다리차", c.ladderKnown ? c.ladderNeeded ? "필요" : "불필요" : "확인 필요"],
    ["기존 소파 수거", c.bs ? "있음" : "없음"],
  );
  if (c.memo) facts.push(["특이사항", c.memo]);
  return facts;
}
// 코스 복사 때 고객마다 넣는 항목 (주소·전화 다음 순서대로)
const COPY_FIELDS = ["주문·요청번호", "제품", "엘리베이터", "무게", "사다리차", "기존 소파 수거", "특이사항"];
export function courseText(day) {
  const { rows, home } = compute(day),
    calls = precallList(rows),
    line = "━━━━━━━━━━━━━━━━━━━━",
    totals = routeTotals(day),
    out = [
      day.date + " 배송 코스 · " + rows.length + "곳",
      "출발 " + day.depart + " " + day.start,
      "귀가 " + day.end,
      totals.exact
        ? "총 이동 " +
          totals.km +
          "km · " +
          fmtDuration(totals.min) +
          " · 출발~귀가 " +
          fmtDuration(home - toMin(day.depart))
        : "총 이동 확인 전 (T맵 이동시간 받기 필요)",
    ];
  if (calls.length)
    out.push(
      "",
      "[먼저 전화할 곳]",
      ...calls.map(
        (x) =>
          "- " +
          (x.i + 1) +
          "번 " +
          (x.c.name || "고객") +
          ": " +
          x.why.join(", ") +
          (x.c.phone2 ? " · 2차 " + normalizePhone(x.c.phone2) : ""),
      ),
    );
  rows.forEach((r, i) => {
    const c = r.c,
      phones = [
        c.phone && normalizePhone(c.phone),
        c.safePhone && "안심 " + normalizePhone(c.safePhone),
        c.phone2 && "2차 " + normalizePhone(c.phone2),
      ].filter(Boolean);
    out.push(
      "",
      line,
      i +
        1 +
        ". " +
        (c.name || "이름 확인") +
        // 통화로 확정한 시간은 앞뒤 30분 폭으로 적는다 (08:30 확정 → 예상 08:00 ~ 09:00)
        (/^\d{2}:\d{2}$/.test(c.promiseTime || "")
          ? " · 예상 " + fmt(toMin(c.promiseTime) - 30) + " ~ " + fmt(toMin(c.promiseTime) + 30)
          : " · " + r.sl.label + " · 예상 " + fmt(r.start)),
      "주소: " + (c.addr || "확인 필요"),
      "전화: " + (phones.join(" / ") || "확인 필요"),
      ...stopFacts(c)
        .filter(([k]) => COPY_FIELDS.includes(k))
        .map(([k, v]) => k + ": " + v),
    );
  });
  out.push("", line, "→ 귀가 " + fmt(home) + " " + day.end);
  return out.join("\n");
}

// "경기도 성남시 분당구 예시로12번길 3, 101동 (가나동, 예시빌라)" → "성남시 분당구 가나동"
export function shortArea(addr) {
  const text = String(addr || "");
  const city = text.match(/([가-힣]+(?:시|군))(?=\s)/)?.[1] || "";
  const gu = text.match(/\s([가-힣]+구)(?=\s)/)?.[1] || "";
  const dong =
    text.match(/\(([가-힣0-9]+(?:동|읍|면|리|가))(?=[,)\s])/)?.[1] ||
    text.match(/\s([가-힣]+[0-9]*(?:동|읍|면))(?=[\s,]|$)/)?.[1] ||
    "";
  const parts = [/특별시|광역시/.test(city) ? "" : city, gu, dong].filter(Boolean);
  return parts.join(" ") || text.split(",")[0];
}

// 고객에게 직접 거는 번호. 안심번호(0508)는 빼고 고객 번호 → 연락처 2 순서로 고른다.
export function customerPhone(c) {
  const real = (v) => (v && !/^0508/.test(digits(v)) ? v : "");
  return (c && (real(c.phone) || real(c.phone2))) || "";
}
