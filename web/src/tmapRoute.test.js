import test from 'node:test';
import assert from 'node:assert/strict';
import {mapAddress,parseGeocode,routeBody,routeLines,validTruck} from './tmapRoute.js';

test('출발지 이름과 상세 호수를 빼고 주소를 검색한다',()=>{
  assert.equal(mapAddress('예시물류센터 (경기 안산시 단원구 예시로 30)'),'경기 안산시 단원구 예시로 30');
  assert.equal(mapAddress('경기도 성남시 분당구 보기로 40, 101-1001'),'경기도 성남시 분당구 보기로 40');
});

test('지오코딩 결과에서 출입구 좌표를 우선 사용한다',()=>{
  assert.deepEqual(parseGeocode({coordinateInfo:{coordinate:[{newLatEntr:'37.51',newLonEntr:'127.01',newLat:'37.52',newLon:'127.02'}]}}),{lat:37.51,lng:127.01});
});

test('도로명·건물 번호·지역이 정확한 좌표만 이동 시간에 사용한다',async()=>{
  const {exactGeocode}=await import('./tmapRoute.js');
  const item={newLatEntr:'37.51',newLonEntr:'127.01',newMatchFlag:'N51',newRoadName:'중부대로',newBuildingIndex:'123',city_do:'경기도',gu_gun:'팔달구'};
  const result=overrides=>({coordinateInfo:{coordinate:[{...item,...overrides}]}});
  const query='경기 수원시 팔달구 중부대로 123';
  assert.deepEqual(exactGeocode(result({}),query),{lat:37.51,lng:127.01});
  assert.equal(exactGeocode(result({newRoadName:'충부대로'}),query),null);
  assert.equal(exactGeocode(result({newBuildingIndex:'321'}),query),null);
  assert.equal(exactGeocode(result({newMatchFlag:'N55'}),query),null);
  assert.equal(exactGeocode(result({gu_gun:'영통구'}),query),null);
  assert.equal(exactGeocode(result({city_do:'서울특별시'}),query),null);
});

test('주소를 고치면 저장된 잘못된 좌표와 이동 시간을 버린다',async()=>{
  const {invalidateAddress,legInfo}=await import('./tmapRoute.js');
  const day={list:[{id:'a',addr:'경기 수원시 충부대로 123',lat:37.1,lng:127,geoAddr:'경기 수원시 충부대로 123',geoVersion:2,travel:90,travelKm:50,travelFrom:'start',travelVersion:2}],endTravel:80,endTravelKm:40,endFrom:'a',endTravelVersion:2,plans:{driver:{ids:['a'],legs:[{min:90}],legsKey:'old'},geo:{start:{lat:37,lng:127}},geoVersion:2}};
  const fixed=invalidateAddress(day,'a',{addr:'경기 수원시 중부대로 123'});
  assert.equal(fixed.list[0].lat,undefined);
  assert.equal(fixed.list[0].geoAddr,'');
  assert.deepEqual(legInfo(fixed,0),{min:30,km:null,state:'default'});
  assert.equal(fixed.endTravel,30);
  assert.equal(fixed.plans.driver.legs,null);
  assert.deepEqual(legInfo(day,0),{min:90,km:50,state:'tmap'});
});

test('화물차 제원이 모두 유효할 때만 제한 경로를 요청한다',()=>{
  const day={date:'2026-11-16',depart:'06:40'};
  const points=[{lat:37.3,lng:126.8},{lat:37.4,lng:127.1},{lat:37.2,lng:126.9}];
  const incomplete={height:'340',weight:'3500'};
  assert.equal(validTruck(incomplete),false);
  assert.equal(routeBody(day,points,incomplete).truckHeight,undefined);
  const complete={...incomplete,width:'240',length:'650',totalWeight:'7000'};
  assert.equal(validTruck(complete),true);
  const body=routeBody(day,points,complete);
  assert.equal(body.truckHeight,'340');
  assert.equal(body.startTime,'202611160640');
  assert.equal(body.viaPoints.length,1);
});

test('도로 경로 선만 지도 좌표로 변환한다',()=>{
  const lines=routeLines({features:[{geometry:{type:'LineString',coordinates:[[127.1,37.4],[127.2,37.5]]}},{geometry:{type:'Point',coordinates:[127,37]}}]});
  assert.deepEqual(lines,[[{lat:37.4,lng:127.1},{lat:37.5,lng:127.2}]]);
});

test('T맵 구간 거리·시간을 고객별 이동 시간으로 저장하고 순서가 바뀌면 다시 받아야 함을 표시한다',async()=>{
  const {routeLegs,applyLegs,legInfo}=await import('./tmapRoute.js');
  const points=[{lat:37.30,lng:126.80},{lat:37.40,lng:127.10},{lat:37.20,lng:127.00},{lat:37.33,lng:126.85}];
  const line=(from,to,distance,time)=>({geometry:{type:'LineString',coordinates:[[from.lng,from.lat],[to.lng,to.lat]]},properties:{distance,time}});
  const legs=routeLegs({features:[line(points[0],points[1],28400,2100),line(points[1],points[2],15000,1200),line(points[2],points[3],21000,1500)]},points);
  assert.deepEqual(legs,[{km:28.4,min:35},{km:15,min:20},{km:21,min:25}]);
  const split=routeLegs({features:[line(points[0],{lat:37.35,lng:127.0},10000,600),line({lat:37.35,lng:127.0},points[1],18400,1500),line(points[1],points[2],15000,1200),line(points[2],points[3],21000,1500)]},points);
  assert.deepEqual(split,[{km:28.4,min:35},{km:15,min:20},{km:21,min:25}]);
  const day={list:[{id:'a',travel:30},{id:'b',travel:30}]};
  const next=applyLegs(day,legs);
  assert.deepEqual([next.list[0].travel,next.list[1].travel,next.endTravel],[35,20,25]);
  assert.deepEqual(legInfo(next,1),{min:20,km:15,state:'tmap'});
  assert.deepEqual(legInfo(next,2),{min:25,km:21,state:'tmap'});
  const swapped={...next,list:[next.list[1],next.list[0]]};
  assert.equal(legInfo(swapped,0).state,'stale');
  assert.deepEqual(legInfo(day,0),{min:30,km:null,state:'default'});
});

test('이동 시간을 시간·분으로 쓰고 전체 이동 거리·시간을 합산한다',async()=>{
  const {fmtDuration,routeTotals}=await import('./tmapRoute.js');
  assert.equal(fmtDuration(52),'52분');
  assert.equal(fmtDuration(72),'1시간 12분');
  assert.equal(fmtDuration(120),'2시간');
  const day={list:[{id:'a',travel:35,travelKm:28.4,travelFrom:'start',travelVersion:2},{id:'b',travel:20,travelKm:15,travelFrom:'a',travelVersion:2}],endTravel:25,endTravelKm:21,endFrom:'b',endTravelVersion:2};
  assert.deepEqual(routeTotals(day),{km:64.4,min:80,exact:true});
  assert.deepEqual(routeTotals({list:[{id:'a',travel:30}],endTravel:30}),{km:null,min:60,exact:false});
});

test('카드 주소는 그대로 두고 T맵이 읽기 쉬운 검색어 후보를 만든다',async()=>{
  const {roadAddress,searchCandidates}=await import('./tmapRoute.js');
  assert.equal(roadAddress('경기도 성남시 분당구 예시로12번길 3, 101동 101호 (가나동, 예시빌라)'),'경기도 성남시 분당구 예시로12번길 3');
  assert.equal(roadAddress('경기도 이천시 보기로 15 (다라동, 보기아파트) 101동 101호'),'경기도 이천시 보기로 15');
  const list=searchCandidates({addr:'경기도 성남시 분당구 예시로12번길 3, 101동 101호 (가나동, 예시빌라)'});
  assert.deepEqual(list.map(c=>c.kind+':'+c.q),['addr:경기도 성남시 분당구 예시로12번길 3','poi:가나동 예시빌라','poi:성남시 예시빌라','addr:성남시 가나동']);
  assert.equal(searchCandidates({addr:'아무 주소',mapAddr:'경기 수원시 영통구 보기로10번길 8'})[0].q,'경기 수원시 영통구 보기로10번길 8');
});

test('첫 검색어가 실패하면 다음 후보(건물 이름)로 찾는다',async()=>{
  const {locate}=await import('./tmapRoute.js');
  const asked=[];
  const fetcher=async url=>{url=decodeURIComponent(String(url));asked.push(url.includes('/pois')?'poi':'addr');
    if(url.includes('/pois'))return {ok:true,status:200,json:async()=>({searchPoiInfo:{pois:{poi:[{frontLat:'37.36',frontLon:'127.13',name:'예시빌라',upperAddrName:'경기도',middleAddrName:'성남시 분당구'}]}}})};
    return {ok:true,status:200,json:async()=>({coordinateInfo:{coordinate:[]}})}};
  const point=await locate({addr:'경기도 성남시 분당구 예시로12번길 3 (가나동, 예시빌라)'},'k',fetcher);
  assert.deepEqual([point.lat,point.lng,point.approx],[37.36,127.13,false]);
  assert.deepEqual(asked,['addr','poi']);
});

test('T맵 응답의 출발·경유지·도착 점 사이 선을 한 구간으로 묶는다',async()=>{
  const {routeLegs}=await import('./tmapRoute.js');
  const P=(type,extra={})=>({geometry:{type:'Point',coordinates:[127,37]},properties:{pointType:type,...extra}});
  const L=(d,t)=>({geometry:{type:'LineString',coordinates:[[127,37],[127.1,37.1]]},properties:{distance:d,time:t}});
  const data={features:[P('S'),L(10000,600),L(5000,300),P('B1'),L(3000,240),P('N'),L(2000,120),P('E')]};
  const pts=[{lat:37,lng:127},{lat:37.2,lng:127.2},{lat:37.4,lng:127.4}];
  assert.deepEqual(routeLegs(data,pts),[{km:15,min:15},{km:5,min:6}]);
});

test('못 찾은 고객의 앞뒤 구간은 비워 두고 나머지 구간만 채운다',async()=>{
  const {spreadLegs,applyLegs,legInfo}=await import('./tmapRoute.js');
  // 고객 0,1,2 중 1번(가운데)을 못 찾음 → 경로: 출발(-1) → 0 → 2 → 귀가(3)
  const full=spreadLegs([{km:10,min:20},{km:8,min:15},{km:30,min:40}],[-1,0,2,3],3);
  assert.deepEqual(full,[{km:10,min:20},null,null,{km:30,min:40}]);
  const day=applyLegs({list:[{id:'a',travel:30},{id:'b',travel:30},{id:'c',travel:30}]},full);
  assert.deepEqual([0,1,2,3].map(i=>legInfo(day,i).state),['tmap','default','default','tmap']);
});

test('T맵 서버가 잠시 실패하면 다시 시도하고, 사용량 초과는 바로 알려 준다',async()=>{
  const {request}=await import('./tmapRoute.js');
  let n=0;
  const flaky=async()=>{n++;if(n<3)throw new Error('offline');return {ok:true,status:200}};
  assert.equal((await request('u',{},flaky,[1,1])).ok,true);
  assert.equal(n,3);
  await assert.rejects(request('u',{},async()=>({ok:false,status:429}),[1,1]),/사용량/);
});

test('T맵이 선을 도착 지점 뒤에 붙여 보내도 출발→1번 구간 거리를 0으로 만들지 않는다',async()=>{
  const {routeLegs}=await import('./tmapRoute.js');
  const P=(type)=>({geometry:{type:'Point',coordinates:[127,37]},properties:{pointType:type}});
  const L=(type,d,t)=>({geometry:{type:'LineString',coordinates:[[127,37],[127.1,37.1]]},properties:{pointType:type,distance:d,time:t}});
  // 실제 routeSequential30 응답 순서: S, B1, (B1로 가는 선), B2, (B2로 가는 선), E, (E로 가는 선)
  const data={features:[P('S'),P('B1'),L('B1',24451,2112),P('B2'),L('B2',23013,3486),P('E'),L('E',24145,1800)]};
  const pts=[{lat:37,lng:127},{lat:37.2,lng:127.2},{lat:37.4,lng:127.4},{lat:37.6,lng:127.6}];
  assert.deepEqual(routeLegs(data,pts),[{km:24.5,min:35},{km:23,min:58},{km:24.1,min:30}]);
});

test('구가 새로 생긴 시는 T맵이 알려 준 구를 주소에 넣어 다시 찾는다',async()=>{
  const {withDistrict}=await import('./tmapRoute.js');
  const data={coordinateInfo:{coordinate:[{lat:'',lon:'',gu_gun:'화성시 동탄구'}]}};
  assert.equal(withDistrict('경기도 화성시 예시대로 300',data),'경기도 화성시 동탄구 예시대로 300');
  assert.equal(withDistrict('경기도 화성시 동탄구 예시대로 300',data),'');
  assert.equal(withDistrict('경기도 안산시 예시로 60',data),'');
  assert.equal(withDistrict('경기도 화성시 예시대로 300',{coordinateInfo:{coordinate:[{gu_gun:'화성시'}]}}),'');
});

test('구간마다 실제 출발 예정 시각으로 T맵에 다시 묻고, 실패한 구간은 첫 결과를 둔다',async()=>{
  const {timedLegs}=await import('./tmapRoute.js');
  const day={date:'2026-11-18',depart:'06:40',start:'출발',end:'귀가',list:[{id:'a'},{id:'b'}]};
  const points=[{lat:37,lng:127,index:-1},{lat:37.1,lng:127.1,index:0},{lat:37.2,lng:127.2,index:1},{lat:37.3,lng:127.3,index:2}];
  const first=[{km:10,min:20},{km:12,min:25},{km:14,min:30}];
  const sent=[];
  const fetcher=async(url,options)=>{
    const body=JSON.parse(options.body); sent.push(body.startTime);
    if(body.startTime.endsWith('2350')) return {ok:false,status:400,json:async()=>({})};
    return {ok:true,status:200,json:async()=>({properties:{totalTime:'3600',totalDistance:'20000'}})};
  };
  // 0번 06:40, 1번 09:30, 2번(귀가) 23:50 출발 예정
  const legs=await timedLegs(day,points,first,{},'k',fetcher,()=>[400,570,1430]);
  assert.deepEqual(sent.sort(),['202611180640','202611180930','202611182350']);
  assert.deepEqual(legs,[{km:20,min:60},{km:20,min:60},{km:14,min:30}]);
});

test('같은 구간·같은 출발 시각은 저장해 둔 결과를 써서 T맵을 다시 부르지 않는다',async()=>{
  const store={};
  globalThis.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
  try {
    const {timedLegs}=await import('./tmapRoute.js');
    const day={date:'2026-11-19',depart:'07:00',start:'출발',end:'귀가',list:[{id:'a'}]};
    const points=[{lat:37,lng:127,index:-1},{lat:37.1,lng:127.1,index:0},{lat:37.3,lng:127.3,index:1}];
    const first=[{km:10,min:20},{km:12,min:25}];
    let calls=0;
    const fetcher=async()=>{calls++; return {ok:true,status:200,json:async()=>({properties:{totalTime:'1800',totalDistance:'15000'}})}};
    const schedule=()=>[420,500];
    const a=await timedLegs(day,points,first,{},'k',fetcher,schedule);
    const b=await timedLegs(day,points,first,{},'k',fetcher,schedule);
    assert.equal(calls,2);
    assert.deepEqual(a,b);
    await timedLegs(day,points,first,{},'k',fetcher,()=>[430,500]);
    assert.equal(calls,3);
  } finally {delete globalThis.localStorage}
});

test('같은 건물 고객이 연달아 있으면 T맵에는 한 번만 넣고 그 구간은 0km로 채운다', async () => {
  const {distinctPoints, withRepeats} = await import('./tmapRoute.js');
  const a = {lat: 37.1, lng: 127.1}, b = {lat: 37.2, lng: 127.2}, s = {lat: 37, lng: 127};
  const {keep, repeat} = distinctPoints([s, a, {...a}, {...a}, b, s]);
  assert.equal(keep.length, 4);
  const legs = withRepeats([{km: 1, min: 5}, {km: 2, min: 6}, {km: 3, min: 7}], repeat, (j) => (j === 2 ? 0 : 1));
  assert.deepEqual(legs.map((l) => l.km), [1, 0, 0, 2, 3]);
  assert.deepEqual(legs.map((l) => l.min), [5, 0, 1, 6, 7]);
});

test('같은 건물이라도 동·호수까지 같아야 이동 0분이다', async () => {
  const {sameBuildingMin} = await import('./tmapRoute.js');
  const at = (addr) => ({addr});
  assert.equal(sameBuildingMin(at('경기도 광주시 예시대로 200, 101-101 (사아동)'), at('경기도 광주시 예시대로 200, 101-101 (사아동)')), 0);
  assert.equal(sameBuildingMin(at('경기도 이천시 예시중앙로 20 (다라동) 예시아파트 102동 201호'), at('경기도 이천시 예시중앙로 20 (다라동) 예시아파트 101동 101호')), 3);
  assert.equal(sameBuildingMin(at('경기도 이천시 예시중앙로 20 (다라동) 101동 101호'), at('경기도 이천시 예시중앙로 20 (다라동) 101동 201호')), 1);
  assert.equal(sameBuildingMin(at('경기도 광주시 예시대로 200, 101-101 (사아동)'), at('경기도 광주시 예시대로 200, 101-201 (사아동)')), 1);
  assert.equal(sameBuildingMin(at('경기도 광주시 예시대로 200 (사아동)'), at('경기도 광주시 예시대로 200, 101-201')), 3);
});

test('귀가 길안내는 괄호 붙은 장소 이름을 그대로 검색하지 않는다', async () => {
  const {tmapPlaceUrl} = await import('./tmapRoute.js');
  const url = tmapPlaceUrl('예시차고지 (경기 안산시 상록구 보기1길 5)');
  assert.equal(decodeURIComponent(url.split('name=')[1]), '경기 안산시 상록구 보기1길 5');
});
