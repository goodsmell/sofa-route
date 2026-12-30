import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzePhoto,normalizePhotoResult,normalizePhotoDate} from './photoAI.js';

test('선택한 날짜와 다른 의뢰서도 날짜를 그대로 두고 추출하고, 의뢰서의 010은 고객 번호로 쓰지 않는다',()=>{
  assert.equal(normalizePhotoDate('2026년 11월 17일','2026-11-17'),'2026-11-17');
  const rows=normalizePhotoResult({kind:'dispatch',customers:[
    {name:'내일 고객',addr:'서울 강남구 1',installDate:'2026.11.17',phone:'010-1111-2222'},
    {name:'다른 날 고객',addr:'서울 강남구 2',installDate:'2026-11-18'},
    {name:'날짜 없음',addr:'서울 강남구 3',installDate:''},
  ]},'출고.jpg','2026-11-17');
  assert.deepEqual(rows.map(row=>row.name),['내일 고객','다른 날 고객','날짜 없음']);
  assert.deepEqual(rows.map(row=>row.installDate),['2026-11-17','2026-11-18','']);
  assert.equal(rows[0].phone,'');
});

test('AI가 읽은 고객 목록은 행별 고객 번호와 대조용 주소를 함께 읽는다',()=>{
  const rows=normalizePhotoResult({kind:'contacts',customers:[
    {name:'김예시',phone:'010 1234 5678',addr:'서울 강남구 ...'},
    {name:'이보기',phone:'010-1000-0006',addr:'경기 수원시 ...'},
  ]},'엑셀.jpg');
  assert.deepEqual(rows.map(row=>[row.name,row.phone,row.addr,row.source]),[
    ['김예시','010-1234-5678','서울 강남구 ...','list'],['이보기','010-1000-0006','경기 수원시 ...','list'],
  ]);
});

test('AI 반품의뢰서는 회수 방문지와 반품 사유를 보관한다',()=>{
  const [row]=normalizePhotoResult({kind:'return',customers:[{name:'박보기',addr:'서울 강서구 공항대로 20',safePhone:'0508-1234-5678',productRows:['3인 소파'],requestReason:'오주문',installDate:'20261117',elevatorKnown:false}]},'반품.jpg','2026-11-17');
  assert.equal(row.documentType,'return');
  assert.equal(row.bs,false);
  assert.equal(row.requestReason,'오주문');
  assert.equal(row.installDate,'2026-11-17');
  assert.equal(row.source,'form');
  assert.equal(row.prod,'3인 소파');
  assert.equal(row.safePhone,'0508-1234-5678');
  assert.equal(row.elevatorKnown,false);
});

test('여섯 의뢰서의 제목과 방문 주소를 구분하고 날짜가 다른 건도 그 날짜 그대로 남긴다',()=>{
  const target='2026-11-17';
  const examples=[
    ['dispatch',{addr:'경기 수원시 설치로 1',installDate:'2026-11-17'},'경기 수원시 설치로 1'],
    ['return',{addr:'서울 송파구 회수로 2',installDate:'20261117',requestReason:'오주문'},'서울 송파구 회수로 2'],
    ['incident',{addr:'경기 고양시 방문로 3',installDate:'2026.11.17',requestReason:'포장 불량',requestDetails:'부품 교체'},'경기 고양시 방문로 3'],
    ['measurement',{addr:'서울 강동구 실측로 4',installDate:'2026년 11월 17일',requestDetails:'출입문 크기 확인'},'서울 강동구 실측로 4'],
    ['move_install',{fromAddr:'경기 성남시 해체로 5',toAddr:'경기 성남시 설치로 6',installDate:'20261117'},'경기 성남시 설치로 6'],
    ['move_dismantle',{fromAddr:'경기 성남시 해체로 5',toAddr:'경기 성남시 설치로 6',installDate:'20261117'},'경기 성남시 해체로 5'],
  ];
  for(const [kind,values,visit] of examples){
    const [row]=normalizePhotoResult({kind,customers:[{name:'홍길동',...values}]},`${kind}.jpg`,target);
    assert.equal(row.documentType,kind);
    assert.equal(row.addr,visit);
    assert.equal(row.installDate,target);
    assert.equal(normalizePhotoResult({kind,customers:[{name:'홍길동',addr:visit,installDate:'20261118'}]},'다른날.jpg',target)[0].installDate,'2026-11-18');
  }
});

test('사진 요청에는 이미지와 JSON 형식이 들어가고 결과를 검증한다',async()=>{
  let request;
  const fetcher=async(_url,options)=>{request=JSON.parse(options.body);return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({kind:'dispatch',customers:[{name:'최가상',addr:'경기 안산시 단원구 123'}]})}]}}]})}};
  const result=await analyzePhoto({name:'출고.jpg'},{toDataURL:()=> 'data:image/jpeg;base64,abc'},'test-key',fetcher);
  assert.equal(request.contents[0].parts[1].inlineData.data,'abc');
  assert.equal(request.generationConfig.responseMimeType,'application/json');
  assert.equal(result[0].name,'최가상');
  assert.throws(()=>normalizePhotoResult({kind:'unknown',customers:[]},'x'),/형식/);
});

test('기본 모델이 503이면 기다렸다 다시 보내고, 계속 막히면 예비 모델로 넘긴다',async()=>{
  const {analyzePhoto}=await import('./photoAI.js');
  const calls=[],waits=[];
  const ok={ok:true,status:200,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({kind:'dispatch',customers:[{name:'최가상',addr:'경기 안산시'}]})}]}}]})};
  const busy={ok:false,status:503,json:async()=>({error:{status:'UNAVAILABLE'}})};
  const fetcher=async(url)=>{calls.push(url.match(/models\/([^:]+)/)[1]);return calls.length<=3?busy:ok};
  const result=await analyzePhoto({name:'a.jpg'},{toDataURL:()=>'data:image/jpeg;base64,abc'},'k',fetcher,'',async(ms)=>{waits.push(ms)});
  assert.deepEqual(calls,['gemini-3.5-flash-lite','gemini-3.5-flash-lite','gemini-3.5-flash-lite','gemini-3.5-flash']);
  assert.deepEqual(waits,[2000,5000]);
  assert.equal(result[0].name,'최가상');
});

test('두 모델 모두 막히면 실패를 알리고, 키 오류는 다시 보내지 않는다',async()=>{
  const {analyzePhoto}=await import('./photoAI.js');
  const img={toDataURL:()=>'data:image/jpeg;base64,abc'};
  let n=0;
  const busy=async()=>{n++;return {ok:false,status:503,json:async()=>({})}};
  await assert.rejects(analyzePhoto({name:'a.jpg'},img,'k',busy,'',async()=>{}),/503/);
  assert.equal(n,5);
  n=0;
  const bad=async()=>{n++;return {ok:false,status:400,json:async()=>({error:{status:'API_KEY_INVALID'}})}};
  await assert.rejects(analyzePhoto({name:'a.jpg'},img,'k',bad,'',async()=>{}),/키를 확인/);
  assert.equal(n,1);
});

test('BS정보 칸이나 버리는·내리는 쇼파 특이사항이 있으면 기존 소파 수거로 표시한다',()=>{
  const rows=normalizePhotoResult({kind:'dispatch',customers:[
    {name:'BS칸',addr:'서울 강남구 1',bs:true,memo:''},
    {name:'버림',addr:'서울 강남구 2',memo:'버리는 쇼파 있음'},
    {name:'내림',addr:'서울 강남구 3',memo:'내리는 소파 있어요'},
    {name:'없음',addr:'서울 강남구 4',memo:'전날 연락 부탁'},
  ]},'출고.jpg');
  assert.deepEqual(rows.map(row=>row.bs),[true,true,true,false]);
});

test('02 지역번호 일반전화도 고객 번호로 읽고, 010-0000-0000 같은 가짜 번호는 버린다',()=>{
  const rows=normalizePhotoResult({kind:'contacts',customers:[
    {name:'서울 고객',phone:'02-123-4567'},
    {name:'경기 고객',phone:'031-123-4567'},
    {name:'가짜 번호',phone:'010-0000-0000'},
    {name:'안심번호만',phone:'0508-1234-5678'},
  ]},'엑셀.jpg');
  assert.deepEqual(rows.map(row=>[row.name,row.phone]),[
    ['서울 고객','02-123-4567'],['경기 고객','031-123-4567'],
  ]);
  const [form]=normalizePhotoResult({kind:'dispatch',customers:[
    {name:'의뢰서 고객',addr:'서울 종로구 1',safePhone:'0508-1234-5678',phone2:'021234567'},
  ]},'출고.jpg');
  assert.equal(form.phone2,'02-123-4567');
});
