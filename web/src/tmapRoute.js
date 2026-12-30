const API = 'https://apis.openapi.sk.com/tmap';
export const GEO_VERSION = 2;
const GEO_CACHE = 'sofa-route-geo-v2';
// v3: 출발→1번 구간을 0km로 잘못 나누던 결과를 버린다
const LEG_CACHE = 'sofa-route-legs-v3';
// 구간별(출발 시각 반영) 결과. 같은 두 장소·같은 출발 시각·같은 차량이면 T맵에 다시 묻지 않는다.
const SEG_CACHE = 'sofa-route-segs-v1';

export function mapAddress(value) {
  const raw = String(value || '').trim();
  const wrapped = raw.match(/\(([^()]*(?:로|길|동|읍|면|리)\s*\d[^()]*)\)/)?.[1];
  return (wrapped || raw).split(',')[0].split('(')[0].trim();
}

// "경기도 성남시 분당구 예시로12번길 3, 101동 101호 (가나동, 예시빌라)" → "경기도 성남시 분당구 예시로12번길 3"
export function roadAddress(value) {
  const text = String(value || '').replace(/\s+/g, ' ');
  const m = text.match(/((?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주)[가-힣]*\s)?([가-힣]+(?:시|군)\s)?([가-힣]+구\s)?([가-힣]+(?:읍|면)\s)?([가-힣0-9]+(?:로|길)(?:\s?\d+번?길)?)\s?(\d+(?:-\d+)?)/);
  return m ? (m.slice(1, 6).filter(Boolean).join('') + ' ' + m[6]).replace(/\s+/g, ' ').trim() : '';
}

// 괄호 안 "(가나동, 예시빌라)" 에서 동 이름과 건물 이름
function placeHints(value) {
  const text = String(value || '');
  const inside = [...text.matchAll(/\(([^()]+)\)/g)].map(m => m[1]).join(',');
  const parts = inside.split(',').map(s => s.trim()).filter(Boolean);
  const dong = parts.find(p => /^[가-힣0-9]+(?:동|읍|면|리|가)$/.test(p)) || text.match(/\s([가-힣]+[0-9]*(?:동|읍|면))(?=[\s,]|$)/)?.[1] || '';
  const building = parts.find(p => p !== dong && /[가-힣]{2,}/.test(p) && !/^\d/.test(p)) || '';
  const city = text.match(/([가-힣]+(?:시|군))(?=\s)/)?.[1] || '';
  return {dong, building, city};
}

// T맵이 알아듣기 쉬운 순서로 검색어 후보를 만든다. 카드에 보이는 주소는 그대로 둔다.
export function searchCandidates(stopOrAddress) {
  const stop = typeof stopOrAddress === 'string' ? {addr: stopOrAddress} : stopOrAddress || {};
  const {dong, building, city} = placeHints(stop.addr);
  const list = [
    stop.mapAddr && {kind: 'addr', q: stop.mapAddr.trim()},
    {kind: 'addr', q: roadAddress(stop.addr)},
    {kind: 'addr', q: mapAddress(stop.addr)},
    building && {kind: 'poi', q: [dong || city, building].filter(Boolean).join(' '), expected: building, region: stop.addr},
    building && city && dong && {kind: 'poi', q: city + ' ' + building, expected: building, region: stop.addr},
    dong && {kind: 'addr', q: [city, dong].filter(Boolean).join(' '), approx: true},
  ].filter(c => c && c.q);
  const seen = new Set();
  return list.filter(c => !seen.has(c.kind + c.q) && seen.add(c.kind + c.q));
}

export function parseGeocode(data) {
  const item = data?.coordinateInfo?.coordinate?.[0];
  const lat = Number(item?.newLatEntr || item?.latEntr || item?.newLat || item?.lat);
  const lng = Number(item?.newLonEntr || item?.lonEntr || item?.newLon || item?.lon);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat > 30 && lat < 40 && lng > 120 && lng < 135 ? {lat, lng} : null;
}

export function parsePoi(data) {
  const poi = data?.searchPoiInfo?.pois?.poi?.[0];
  const lat = Number(poi?.frontLat || poi?.noorLat), lng = Number(poi?.frontLon || poi?.noorLon);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat > 30 && lat < 40 && lng > 120 && lng < 135 ? {lat, lng} : null;
}

const compact = value => String(value || '').replace(/\s+/g, '').replace(/^(경기도|서울특별시|서울시|인천광역시|경기|서울|인천)/, '');
const provinceName = value => {
  const name = String(value || '').trim();
  if (/^경기(?:도)?$/.test(name)) return '경기';
  if (/^서울(?:특별시|시)?$/.test(name)) return '서울';
  if (/^인천(?:광역시)?$/.test(name)) return '인천';
  return name;
};
const roadParts = value => {
  const match = String(value || '').match(/([가-힣0-9]+(?:대로|로|길)(?:\d+번길)?)\s*(\d+(?:-\d+)?)/);
  return match ? {road: match[1], number: match[2]} : null;
};
const sameRegion = (query, item) => {
  const text = compact(query);
  const province = String(query || '').match(/^(경기(?:도)?|서울(?:특별시|시)?|인천(?:광역시)?)/)?.[1];
  if (province && (!item.city_do || provinceName(province) !== provinceName(item.city_do))) return false;
  const district = String(query || '').match(/([가-힣]+(?:구|군))(?=\s|$)/)?.[1];
  if (district && (!item.gu_gun || !compact(item.gu_gun).includes(district))) return false;
  return !!text;
};

// T맵은 주소 일부만 맞아도 근처 좌표를 돌려준다. 도로명과 건물 번호가 모두 일치한 결과만 자동 경로에 쓴다.
export function exactGeocode(data, query) {
  const item = data?.coordinateInfo?.coordinate?.[0];
  const point = parseGeocode(data);
  if (!item || !point || !sameRegion(query, item)) return null;
  const road = roadParts(query);
  if (road) {
    if (item.newMatchFlag !== 'N51' || compact(item.newRoadName) !== compact(road.road)) return null;
    if (String(item.newBuildingIndex || '') !== road.number) return null;
    return point;
  }
  return ['M11', 'M21'].includes(item.matchFlag) ? point : null;
}

export function exactPoi(data, candidate) {
  const item = data?.searchPoiInfo?.pois?.poi?.[0];
  const point = parsePoi(data);
  if (!item || !point || !candidate.expected || compact(item.name) !== compact(candidate.expected)) return null;
  if (!sameRegion(candidate.region, {city_do: item.upperAddrName, gu_gun: item.middleAddrName})) return null;
  return point;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// 인터넷이 잠깐 끊기거나 T맵 서버가 잠시 바쁠 때는 두 번 더 시도한다.
export async function request(url, options, fetcher = fetch, delays = [700, 1600]) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetcher(url, options);
    } catch (error) {
      if (attempt < delays.length) {await wait(delays[attempt]); continue}
      throw new Error('인터넷 연결이 불안정해서 T맵에 연결하지 못했어요.');
    }
    if (response.status === 401 || response.status === 403) throw new Error('T맵 앱키 또는 무료 요금제 신청을 확인해 주세요.');
    if (response.status === 429) throw new Error('오늘 T맵 무료 사용량을 다 썼어요. 내일 다시 받을 수 있어요.');
    if (response.status >= 500 && attempt < delays.length) {await wait(delays[attempt]); continue}
    return response;
  }
}

const storage = {
  get(name) {try {return JSON.parse(localStorage.getItem(name) || '{}')} catch {return {}}},
  set(name, value, limit) {
    try {
      const keys = Object.keys(value);
      if (keys.length > limit) for (const k of keys.slice(0, keys.length - limit)) delete value[k];
      localStorage.setItem(name, JSON.stringify(value));
    } catch {}
  },
};

async function lookup(candidate, key, fetcher) {
  const cache = typeof localStorage === 'undefined' ? {} : storage.get(GEO_CACHE);
  const id = candidate.kind + ':' + candidate.q + ':' + (candidate.region || '');
  if (cache[id]) return cache[id];
  const url = candidate.kind === 'poi'
    ? `${API}/pois?${new URLSearchParams({version: '1', searchKeyword: candidate.q, count: '1', resCoordType: 'WGS84GEO', reqCoordType: 'WGS84GEO'})}`
    : `${API}/geo/fullAddrGeo?${new URLSearchParams({version: '1', format: 'json', addressFlag: 'F00', coordType: 'WGS84GEO', fullAddr: candidate.q, page: '1', count: '1'})}`;
  const response = await request(url, {headers: {appKey: key, Accept: 'application/json'}}, fetcher);
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  let point = candidate.kind === 'poi' ? exactPoi(data, candidate) : exactGeocode(data, candidate.q);
  // 구가 새로 생긴 시(예: 2026년 화성시 동탄구)는 구 없이 쓴 주소에 좌표를 안 준다. T맵이 알려 준 구를 넣어 한 번 더 찾는다.
  const district = !point && candidate.kind !== 'poi' && !candidate.retried && withDistrict(candidate.q, data);
  if (district) point = await lookup({...candidate, q: district, retried: true}, key, fetcher);
  if (point && typeof localStorage !== 'undefined') {cache[id] = point; storage.set(GEO_CACHE, cache, 400)}
  return point;
}

// "경기도 화성시 예시대로 300" + T맵 응답의 gu_gun "화성시 동탄구" → "경기도 화성시 동탄구 예시대로 300"
export function withDistrict(q, data) {
  const guGun = String(data?.coordinateInfo?.coordinate?.[0]?.gu_gun || '').trim();
  const [city, gu] = guGun.split(/\s+/);
  if (!city || !gu || !/구$/.test(gu) || q.includes(gu) || !q.includes(city)) return '';
  return q.replace(city, city + ' ' + gu);
}

// 후보를 차례로 찾아보고 처음 찾은 좌표를 쓴다.
export async function locate(stopOrAddress, key, fetcher = fetch) {
  for (const candidate of searchCandidates(stopOrAddress)) {
    if (candidate.approx) continue;
    const point = await lookup(candidate, key, fetcher);
    if (point) return {...point, approx: !!candidate.approx, query: candidate.q};
  }
  return null;
}

export function validTruck(profile) {
  const ranges = {width: [100, 300], height: [100, 600], weight: [500, 600000], totalWeight: [500, 600000], length: [200, 4000]};
  return Object.entries(ranges).every(([field, [min, max]]) => Number(profile?.[field]) >= min && Number(profile?.[field]) <= max);
}

export function routeBody(day, points, profile) {
  const start = points[0], end = points.at(-1);
  const body = {
    reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO', startName: '출발', startX: String(start.lng), startY: String(start.lat),
    startTime: `${day.date.replaceAll('-', '')}${day.depart.replace(':', '')}`,
    endName: '귀가', endX: String(end.lng), endY: String(end.lat), searchOption: '0', carType: '4',
    viaPoints: points.slice(1, -1).map((point, i) => ({viaPointId: `stop${i + 1}`, viaPointName: `${i + 1}번`, viaX: String(point.lng), viaY: String(point.lat)})),
  };
  if (validTruck(profile)) Object.assign(body, {
    truckType: '1', truckWidth: String(profile.width), truckHeight: String(profile.height),
    truckWeight: String(profile.weight), truckTotalWeight: String(profile.totalWeight), truckLength: String(profile.length),
  });
  return body;
}

export function routeLines(data) {
  return (data?.features || []).filter(feature => feature?.geometry?.type === 'LineString')
    .map(feature => feature.geometry.coordinates.map(([lng, lat]) => ({lat: Number(lat), lng: Number(lng)})))
    .filter(line => line.length > 1 && line.every(point => Number.isFinite(point.lat) && Number.isFinite(point.lng)));
}

const near = (a, b, km = 1.5) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 88) < km;
const toLeg = (distance, time) => ({km: Math.round(distance / 100) / 10, min: Math.max(1, Math.round(time / 60))});
const clock = s => {const m = String(s || '').match(/^\d{8}(\d{2})(\d{2})(\d{2})?$/); return m ? +m[1] * 60 + +m[2] + (+m[3] || 0) / 60 : null};

// 출발→1번, 1번→2번 … 마지막→귀가 구간별 거리(km)와 시간(분)
export function routeLegs(data, points) {
  const count = points.length - 1;
  const features = data?.features || [];
  const lines = features.filter(feature => feature?.geometry?.type === 'LineString');

  // 1) 응답 순서대로: 출발(S)·경유지(B1, B2…)·도착(E) 점 사이에 있는 선들을 한 구간으로 묶는다.
  const marks = features.filter(f => f?.geometry?.type === 'Point' && /^(S|E|B\d+)$/.test(f.properties?.pointType || ''));
  if (marks.length === count + 1) {
    const sums = Array.from({length: count}, () => ({distance: 0, time: 0}));
    let leg = -1;
    for (const f of features) {
      if (f?.geometry?.type === 'Point' && /^(S|B\d+)$/.test(f.properties?.pointType || '')) leg++;
      else if (f?.geometry?.type === 'LineString') {
        // T맵은 선을 "도착 지점" 뒤에 두고 도착 지점 이름(B1…, E)을 붙인다. 이름이 있으면 그걸로 구간을 정한다.
        const type = f.properties?.pointType || '', via = type.match(/^B(\d+)$/);
        const target = via ? +via[1] - 1 : type === 'E' ? count - 1 : leg;
        if (target >= 0 && target < count) {sums[target].distance += +f.properties?.distance || 0; sums[target].time += +f.properties?.time || 0}
      }
    }
    // 선에 시간이 없으면 경유지 도착·출발 시각 차이로 채운다.
    sums.forEach((s, i) => {
      if (s.time > 0) return;
      const from = clock(marks[i].properties?.completeTime || marks[i].properties?.arriveTime), to = clock(marks[i + 1].properties?.arriveTime);
      if (from != null && to != null && to >= from) s.time = (to - from) * 60;
    });
    if (sums.every(s => s.time > 0)) return sums.map(s => toLeg(s.distance, s.time));
  }

  // 2) 선 개수가 구간 수와 같으면 그대로
  if (lines.length === count) return lines.map(f => toLeg(+f.properties?.distance || 0, +f.properties?.time || 0));

  // 3) 선 끝이 다음 장소 근처에 닿을 때마다 구간을 끊는다.
  const legs = [];
  let distance = 0, time = 0;
  for (const f of lines) {
    distance += +f.properties?.distance || 0; time += +f.properties?.time || 0;
    const [lng, lat] = f.geometry.coordinates.at(-1) || [];
    if (legs.length < count - 1 && near({lat: +lat, lng: +lng}, points[legs.length + 1])) {legs.push(toLeg(distance, time)); distance = 0; time = 0}
  }
  legs.push(toLeg(distance, time));
  return legs.length === count ? legs : null;
}

// 찾은 장소끼리만 받은 구간을 원래 코스의 구간 자리에 놓는다. 못 찾은 고객 앞뒤 구간은 null.
export function spreadLegs(subLegs, order, stopCount) {
  const full = Array(stopCount + 1).fill(null);
  if (!subLegs) return full;
  subLegs.forEach((leg, j) => {
    const from = order[j], to = order[j + 1];
    if (to === from + 1) full[to] = leg;
  });
  return full;
}

const place = (i, n, stop) => (i < 0 ? '출발지' : i >= n ? '귀가 장소' : `${i + 1}번 ${stop?.name || '고객'}`);

// 출발·귀가·고객 위치를 찾는다. 고객은 못 찾아도 넘어가고, 누구를 못 찾았는지 돌려준다.
export async function resolvePoints(day, key, fetcher = fetch) {
  const start = await locate(day.start, key, fetcher);
  if (!start) throw new Error('출발지 위치를 T맵에서 찾지 못했어요. 출발 장소 주소를 확인해 주세요.');
  const end = await locate(day.end, key, fetcher);
  if (!end) throw new Error('귀가 장소 위치를 T맵에서 찾지 못했어요. 귀가 장소 주소를 확인해 주세요.');
  const stops = [], missing = [];
  for (let i = 0; i < day.list.length; i++) {
    const stop = day.list[i];
    const cached = stop.geoVersion === GEO_VERSION && stop.geoAddr === (stop.mapAddr || stop.addr) && Number.isFinite(stop.lat) && Number.isFinite(stop.lng) ? {lat: stop.lat, lng: stop.lng, approx: false} : null;
    const point = cached || await locate(stop, key, fetcher);
    if (point) stops.push({...point, index: i, id: stop.id, label: String(i + 1)});
    else missing.push({index: i, id: stop.id, name: place(i, day.list.length, stop)});
  }
  return {start: {...start, index: -1, label: '출발'}, end: {...end, index: day.list.length, label: '귀가'}, stops, missing};
}

// 같은 건물(같은 도로명 주소)에 사는 고객은 좌표가 똑같다. T맵에 같은 점을 연달아 넣으면 그 구간이 0이라
// 구간을 나누지 못하므로, 앞 장소와 같은 점은 빼고 받은 뒤 그 구간은 0km로 채운다.
export const samePlace = (a, b) => a.lat.toFixed(5) === b.lat.toFixed(5) && a.lng.toFixed(5) === b.lng.toFixed(5);
// 같은 단지 안 이동 시간: 동·호수까지 같은 집(한 집에 주문 여러 건)은 0분,
// 같은 동의 다른 호수는 1분, 다른 동(동을 못 읽은 경우 포함)은 트럭을 옮겨 대야 하니 3분.
const unit = addr => String(addr || '').replace(/[^가-힣0-9]/g, '');
// "102동 201호" → 102, "101-101" → 101. 주소 앞쪽 도로명 번호와 섞이지 않게 쉼표·도로명 번호 뒤에서 찾는다.
export const dongOf = addr => {
  const text = String(addr || '');
  return text.match(/(\d{1,4})\s*동(?![가-힣])/)?.[1] || text.match(/(?:,|\s)\s*(\d{1,4})-\d{1,4}(?:호)?(?=\s|\(|$)/)?.[1] || '';
};
export const sameBuildingMin = (a, b) => {
  if (!a || !b) return 3;
  if (unit(a.addr) && unit(a.addr) === unit(b.addr)) return 0;
  const da = dongOf(a.addr), db = dongOf(b.addr);
  return da && da === db ? 1 : 3;
};
export function distinctPoints(points) {
  const keep = [points[0]], repeat = [false];
  for (let i = 1; i < points.length; i++) {
    const dup = i < points.length - 1 && samePlace(points[i], keep.at(-1));
    repeat.push(dup);
    if (!dup) keep.push(points[i]);
  }
  return {keep, repeat};
}
// 뺀 점 자리에 0km 구간을 넣어 원래 점 순서의 구간 목록으로 되돌린다. minOf(j)는 j번째 점으로 가는 구간의 분.
export function withRepeats(subLegs, repeat, minOf = () => 3) {
  if (!subLegs) return null;
  const out = [];
  let k = 0;
  for (let j = 1; j < repeat.length; j++) out.push(repeat[j] ? {km: 0, min: minOf(j)} : subLegs[k++]);
  return k === subLegs.length ? out : null;
}

const legKey = (day, points, profile) => JSON.stringify([day.date, day.depart, validTruck(profile) ? [profile.height, profile.width, profile.length, profile.weight, profile.totalWeight] : 0, points.map(p => [p.lat.toFixed(5), p.lng.toFixed(5)])]);

// schedule(day)를 주면, 첫 계산 뒤 구간마다 실제 출발 예정 시각(앞 집 작업이 끝나는 시각)으로 T맵에 다시 물어
// 그 시간대 교통을 반영한다. schedule은 구간 i(0=출발→1번, n=마지막→귀가)의 출발 시각(분)을 돌려준다.
export async function fetchTmapRoute(day, key, profile, fetcher = fetch, {useCache = true, schedule = null} = {}) {
  if (!day.list.length) throw new Error('배송지가 없습니다.');
  if (day.list.length > 30) throw new Error('경로는 배송지 30곳까지 받을 수 있어요.');
  const found = await resolvePoints(day, key, fetcher);
  const points = [found.start, ...found.stops, found.end];
  const order = points.map(p => p.index);
  const located = Object.fromEntries(found.stops.map(p => [p.id, {lat: p.lat, lng: p.lng, geoApprox: false, geoVersion: GEO_VERSION, geoAddr: day.list[p.index].mapAddr || day.list[p.index].addr}]));
  const cacheKey = legKey(day, points, profile);
  const cache = useCache && typeof localStorage !== 'undefined' ? storage.get(LEG_CACHE) : {};
  if (useCache && cache[cacheKey]) {
    let legs = spreadLegs(cache[cacheKey], order, day.list.length);
    if (schedule) legs = await timedLegs(day, points, legs, profile, key, fetcher, schedule);
    return {points, lines: [], legs, missing: found.missing, located, truck: validTruck(profile), cached: true};
  }
  const {keep, repeat} = distinctPoints(points);
  const response = await request(`${API}/routes/routeSequential30?version=1`, {
    method: 'POST', headers: {appKey: key, Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify(routeBody(day, keep, profile)),
  }, fetcher);
  if (!response.ok) throw new Error('T맵 경로를 가져오지 못했어요. 잠시 뒤 "다시 받기"를 눌러 주세요.');
  const data = await response.json();
  const lines = routeLines(data);
  if (!lines.length) throw new Error('T맵이 도로 경로를 돌려주지 않았어요.');
  const subLegs = withRepeats(routeLegs(data, keep), repeat, j => sameBuildingMin(day.list[points[j - 1].index], day.list[points[j].index]));
  if (subLegs && typeof localStorage !== 'undefined') {const all = storage.get(LEG_CACHE); all[cacheKey] = subLegs; storage.set(LEG_CACHE, all, 60)}
  let legs = subLegs ? spreadLegs(subLegs, order, day.list.length) : null;
  if (legs && schedule) legs = await timedLegs(day, points, legs, profile, key, fetcher, schedule);
  return {points, lines, legs, missing: found.missing, located, truck: validTruck(profile)};
}

// 하루 시작(0시)에서 min분 뒤의 날짜·시각 ("2026-11-18", "14:05"). 자정을 넘기면 다음 날이 된다.
function clockAt(date, min) {
  const d = new Date(date + 'T00:00:00');
  d.setMinutes(Math.round(min));
  const pad = n => String(n).padStart(2, '0');
  return {date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, depart: `${pad(d.getHours())}:${pad(d.getMinutes())}`};
}

// 구간 하나(from→to)를 주어진 출발 시각으로 T맵에 묻는다. T맵은 경유지가 1개 이상 필요해서 도착 지점을 경유지로도 넣는다.
async function segmentLeg(day, from, to, atMin, profile, key, fetcher) {
  const when = clockAt(day.date, atMin);
  const id = JSON.stringify([when.date, when.depart, validTruck(profile) ? [profile.height, profile.width, profile.length, profile.weight, profile.totalWeight] : 0, [from, to].map(p => [p.lat.toFixed(5), p.lng.toFixed(5)])]);
  const hasStorage = typeof localStorage !== 'undefined';
  if (hasStorage) {const hit = storage.get(SEG_CACHE)[id]; if (hit) return hit}
  const response = await request(`${API}/routes/routeSequential30?version=1`, {
    method: 'POST', headers: {appKey: key, Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify(routeBody({...day, ...when}, [from, to, to], profile)),
  }, fetcher);
  if (!response.ok) return null;
  const total = (await response.json().catch(() => null))?.properties;
  const time = +total?.totalTime, distance = +total?.totalDistance;
  const leg = time > 0 ? toLeg(distance || 0, time) : null;
  if (leg && hasStorage) {const all = storage.get(SEG_CACHE); all[id] = leg; storage.set(SEG_CACHE, all, 400)}
  return leg;
}

// 첫 계산 결과로 하루 일정을 짜 보고, 구간마다 그 출발 시각의 교통으로 다시 계산한다. 실패한 구간은 첫 결과를 그대로 둔다.
export async function timedLegs(day, points, legs, profile, key, fetcher, schedule) {
  const departures = schedule(applyLegs(day, legs));
  const out = [...legs], jobs = [];
  for (let j = 0; j < points.length - 1; j++) {
    const from = points[j], to = points[j + 1], leg = to.index;
    if (to.index !== from.index + 1 || !Number.isFinite(departures?.[leg]) || samePlace(from, to)) continue;
    jobs.push(() => segmentLeg(day, from, to, departures[leg], profile, key, fetcher).then(r => {if (r) out[leg] = r}, () => {}));
  }
  for (let i = 0; i < jobs.length; i += 3) await Promise.all(jobs.slice(i, i + 3).map(job => job()));
  return out;
}

// 구간 결과를 고객별 이동 시간에 저장한다. travelFrom은 그때의 바로 앞 장소라서 순서가 바뀌면 다시 받아야 함을 알 수 있다.
// 못 받은 구간(null)은 이동 시간을 모르는 채로 둔다.
export function applyLegs(day, legs) {
  if (!legs || legs.length !== day.list.length + 1) return day;
  const list = day.list.map((stop, i) => legs[i]
    ? {...stop, travel: legs[i].min, travelKm: legs[i].km, travelFrom: i ? day.list[i - 1].id : 'start', travelVersion: GEO_VERSION}
    : {...stop, travel: 30, travelKm: undefined, travelFrom: undefined, travelVersion: undefined});
  const last = legs.at(-1);
  return last
    ? {...day, list, endTravel: last.min, endTravelKm: last.km, endFrom: day.list.at(-1)?.id || 'start', endTravelVersion: GEO_VERSION}
    : {...day, list, endTravel: 30, endTravelKm: undefined, endFrom: undefined, endTravelVersion: undefined};
}

export function invalidateAddress(day, id, patch) {
  const current = day.list.find(stop => stop.id === id);
  if (!current) return day;
  const changed = ('addr' in patch && patch.addr !== current.addr) || ('mapAddr' in patch && patch.mapAddr !== current.mapAddr) || (current.verified === false && patch.verified === true);
  if (!changed) return {...day, list: day.list.map(stop => stop.id === id ? {...stop, ...patch} : stop)};
  const list = day.list.map(stop => ({
    ...stop, ...(stop.id === id ? {...patch, lat: undefined, lng: undefined, geoAddr: '', geoVersion: undefined, geoMissing: false} : {}),
    travel: 30, travelKm: undefined, travelFrom: undefined, travelVersion: undefined,
  }));
  const plans = day.plans && {...day.plans, geo: null, geoVersion: undefined};
  if (plans) for (const kind of ['customer', 'driver', 'balanced']) if (plans[kind]) plans[kind] = {...plans[kind], legs: null, legsKey: ''};
  return {...day, list, endTravel: 30, endTravelKm: undefined, endFrom: undefined, endTravelVersion: undefined, plans};
}

export function legInfo(day, i) {
  const stop = i < day.list.length ? day.list[i] : null, prev = i ? day.list[i - 1].id : 'start';
  const km = stop ? stop.travelKm : day.endTravelKm, from = stop ? stop.travelFrom : day.endFrom, min = stop ? (stop.travel ?? 30) : (day.endTravel ?? 30);
  const version = stop ? stop.travelVersion : day.endTravelVersion;
  if (km == null) return {min, km: null, state: 'default'};
  if (version !== GEO_VERSION) return {min: 30, km: null, state: 'default'};
  return from === prev ? {min, km, state: 'tmap'} : {min: 30, km: null, state: 'stale'};
}

export const fmtDuration = min => {min = Math.max(0, Math.round(min)); const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`};

// 출발~귀가 전체 이동 거리·시간. 거리는 모든 구간을 T맵으로 받았을 때만 합산한다.
export function routeTotals(day) {
  const legs = Array.from({length: day.list.length + 1}, (_, i) => legInfo(day, i));
  const km = legs.every(leg => leg.km != null) ? Math.round(legs.reduce((sum, leg) => sum + leg.km, 0) * 10) / 10 : null;
  return {km, min: legs.reduce((sum, leg) => sum + (+leg.min || 0), 0), exact: legs.every(leg => leg.state === 'tmap')};
}

// 추천 코스 계산용: 출발·귀가·고객 좌표. 못 찾은 고객은 pos에 없다.
export async function geocodeDay(day, key, fetcher = fetch) {
  const found = await resolvePoints(day, key, fetcher);
  const pos = {}, cache = {};
  for (const p of found.stops) {
    pos[p.id] = {lat: p.lat, lng: p.lng};
    const stop = day.list[p.index];
    cache[p.id] = {lat: p.lat, lng: p.lng, geoApprox: false, geoVersion: GEO_VERSION, geoAddr: stop.mapAddr || stop.addr};
  }
  return {start: found.start, end: found.end, pos, cache, missing: found.missing};
}

// 이미 찾아 둔 좌표(지도·코스 계산 때 저장)를 네트워크 없이 꺼낸다. 출발·귀가 장소처럼 좌표를 따로 들고 있지 않을 때 쓴다.
export function cachedPoint(address) {
  if (typeof localStorage === 'undefined') return null;
  const cache = storage.get(GEO_CACHE);
  for (const candidate of searchCandidates(address)) {
    if (candidate.approx) continue;
    const point = cache[candidate.kind + ':' + candidate.q + ':' + (candidate.region || '')];
    if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) return point;
  }
  return null;
}

// 귀가·출발 장소 길안내: "예시차고지 (경기 안산시 상록구 보기1길 5)" 같은 값을 그대로 검색하면
// T맵이 못 알아듣는다. 좌표가 있으면 좌표로, 없으면 괄호 안 도로명 주소로 연다.
export function tmapPlaceUrl(place) {
  const text = String(place || '').trim();
  const point = cachedPoint(text);
  const name = text.split('(')[0].trim() || mapAddress(text);
  return tmapNaviUrl({name, addr: text, lat: point?.lat, lng: point?.lng});
}

// T맵 길안내 링크. 좌표와 앱키가 있으면 공식 길안내 URL(goalx=경도, goaly=위도)로 바로 경로 안내를 열고,
// 없으면 주소 검색으로 연다.
export function tmapNaviUrl(stop) {
  let key = "";
  try {
    key = localStorage.getItem("sofa-route-tmap-key-v1") || "";
  } catch {}
  if (!key || !Number.isFinite(stop?.lat) || !Number.isFinite(stop?.lng))
    return "tmap://search?name=" + encodeURIComponent(mapAddress(stop?.addr) || stop?.addr || "");
  const q = new URLSearchParams({
    appKey: key,
    goalname: stop.name || stop.addr || "목적지",
    goalx: String(stop.lng),
    goaly: String(stop.lat),
    goaladdr: mapAddress(stop.addr) || stop.addr || "",
  });
  return "https://apis.openapi.sk.com/tmap/app/routes?" + q.toString().replace(/\+/g, "%20");
}
