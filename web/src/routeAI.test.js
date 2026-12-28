import test from 'node:test';
import assert from 'node:assert/strict';
import {routeInput,applyAiOrder,planWithGemini} from './routeAI.js';

const day={
  date:'2026-11-16',
  depart:'06:40',
  start:'예시물류센터 (경기 안산시 단원구 예시로 30)',
  end:'예시차고지 (경기 안산시 보기1길 5)',
  list:[
    {id:'a',name:'홍길동',addr:'경기도 성남시 분당구 예시로12번길 3, 101동 101호 (가나동)',phone:'010-1234-5678',slot:'am',prod:'일반 소파',memo:''},
    {id:'b',name:'김가상',addr:'경기도 수원시 영통구 보기대로 50, 202동 202호 (자차동)',phone:'010-1000-0007',slot:'pm',prod:'리클라이너',memo:'가능하면 늦게'},
  ],
};

test('AI 입력에는 이름, 전화번호, 상세 번지가 없다',()=>{
  const input=JSON.stringify(routeInput(day));
  for(const secret of ['홍길동','김가상','010-1234-5678','101동','101호','202동','202호'])assert.ok(!input.includes(secret),secret);
  assert.ok(input.includes('가나동'));
  assert.ok(input.includes('자차동'));
  assert.deepEqual(routeInput(day).stops.map(stop=>stop.workMinutes),[20,30]);
  assert.ok(routeInput(day).stops.every(stop=>!('minutesWithTravel' in stop)));
});

test('AI가 일부 고객을 빼거나 중복하면 코스를 바꾸지 않는다',()=>{
  assert.throws(()=>applyAiOrder(day,['a','a']));
  assert.throws(()=>applyAiOrder(day,['a']));
  assert.deepEqual(applyAiOrder(day,['b','a']).list.map(c=>c.id),['b','a']);
});

const responseFor = async(url,request)=>{
    assert.match(url,/gemini-3\.5-flash-lite:generateContent/);
    assert.equal(request.headers['x-goog-api-key'],'test-key');
    const body=JSON.parse(request.body);
    assert.ok(!JSON.stringify(body).includes('010-'));
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'{"order":["b","a"]}'}]}}]})};
};

test('Gemini가 준 순서를 그대로 적용한다',async()=>{
  const next=await planWithGemini(day,'test-key',responseFor);
  assert.deepEqual(next.list.map(c=>c.id),['b','a']);
  assert.equal(next.aiRecommended,true);
});
