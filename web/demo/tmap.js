// T맵 대신 대답하는 체험용 계산. 실제 교통 정보가 아니라 거리와 시간대로 어림한 값이다.
// 앱 코드는 진짜 T맵을 부를 때와 똑같이 움직이고, 돌려주는 모양도 T맵 응답과 같다.
export const TMAP_HOST = 'apis.openapi.sk.com';

// 예시 손님과 출발지, 귀가 장소로 쓰는 공공기관
const PLACES = [
  { road: '부악로', number: '40', city: '경기도', district: '이천시', lat: 37.2723, lng: 127.435 },
  { road: '분당로', number: '50', city: '경기도', district: '성남시 분당구', lat: 37.3827, lng: 127.1189 },
  { road: '올림픽로', number: '326', city: '서울특별시', district: '송파구', lat: 37.5145, lng: 127.1059 },
  { road: '효원로', number: '407', city: '경기도', district: '수원시 영통구', lat: 37.2596, lng: 127.0465 },
  { road: '포은대로', number: '435', city: '경기도', district: '용인시 수지구', lat: 37.3222, lng: 127.0975 },
  { road: '시민대로', number: '235', city: '경기도', district: '안양시 동안구', lat: 37.3943, lng: 126.9568 },
  { road: '성호대로', number: '141', city: '경기도', district: '오산시', lat: 37.1498, lng: 127.0774 },
  { road: '시청로', number: '20', city: '경기도', district: '시흥시', lat: 37.38, lng: 126.8029 },
  { road: '화랑로', number: '387', city: '경기도', district: '안산시 단원구', lat: 37.3219, lng: 126.8309 },
];

const ROAD = 1.35; // 도로가 직선거리보다 긴 정도
const SPEED = 45; // 막히지 않을 때 평균 속도 (km/h)
const PARK = 4; // 큰길에서 집 앞까지 들어가는 시간 (분)
// 시각마다 얼마나 더 걸리는지. 출근길과 퇴근길이 오래 걸린다.
const JAM = [[0, 1], [6, 1], [7, 1.3], [8, 1.7], [9, 1.5], [10, 1.2], [12, 1.1], [15, 1.2], [17, 1.6], [18, 1.8], [19, 1.5], [21, 1], [24, 1]];

export function jamAt(min) {
  const hour = (((min / 60) % 24) + 24) % 24;
  const next = JAM.findIndex(([h]) => h > hour);
  const [h0, v0] = JAM[next - 1], [h1, v1] = JAM[next];
  return v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0);
}

function roadKm(a, b) {
  const rad = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(s)) * ROAD;
}

export function legAt(a, b, min) {
  const km = roadKm(a, b);
  return km < 0.05 ? { km: 0, min: 0 } : { km, min: (km / SPEED) * 60 * jamAt(min) + PARK };
}

// 여러 곳을 잇는 경로. 진짜 T맵처럼 집에서 일하는 시간은 모르는 채로 운전 시간만 이어 붙인다.
function route(body) {
  const point = (x, y) => ({ lng: +x, lat: +y });
  const points = [point(body.startX, body.startY), ...(body.viaPoints || []).map((p) => point(p.viaX, p.viaY)), point(body.endX, body.endY)];
  const start = +body.startTime.slice(8, 10) * 60 + +body.startTime.slice(10, 12);
  const names = ['S', ...points.slice(1, -1).map((_, i) => 'B' + (i + 1)), 'E'];
  const features = [], total = { km: 0, min: 0 };
  points.forEach((p, i) => {
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { pointType: names[i] } });
    if (!i) return;
    const from = points[i - 1], leg = legAt(from, p, start + total.min);
    total.km += leg.km;
    total.min += leg.min;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[from.lng, from.lat], [p.lng, p.lat]] },
      properties: { pointType: names[i], distance: Math.round(leg.km * 1000), time: Math.round(leg.min * 60) },
    });
  });
  return { type: 'FeatureCollection', properties: { totalDistance: String(Math.round(total.km * 1000)), totalTime: String(Math.round(total.min * 60)) }, features };
}

function find(address) {
  const place = PLACES.find((p) => new RegExp(`${p.road}\\s*${p.number}(?!\\d)`).test(address));
  return {
    coordinateInfo: {
      coordinate: place
        ? [{ newLat: String(place.lat), newLon: String(place.lng), newMatchFlag: 'N51', newRoadName: place.road, newBuildingIndex: place.number, city_do: place.city, gu_gun: place.district }]
        : [],
    },
  };
}

export async function answerTmap(url, options) {
  await new Promise((resolve) => setTimeout(resolve, 60));
  if (url.pathname.includes('/geo/')) return Response.json(find(url.searchParams.get('fullAddr') || ''));
  if (url.pathname.includes('/routes/')) return Response.json(route(JSON.parse(options.body)));
  return Response.json({}, { status: 404 });
}
