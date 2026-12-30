// 여기 나오는 이름·주소·번호는 모두 지어낸 것이다. 실제 고객 정보를 넣지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nameMatches,addressMatch,maskCandidates,unmaskCustomer,pickContact,needsUnmask,needsCheck,missingNumbers} from './unmask.js';
import {baseCustomer,applyPhotoImports,emptyDay} from './logic.js';
import {normalizePhotoResult} from './photoAI.js';

const form=(name,addr,more={})=>baseCustomer({source:'form',documentType:'dispatch',name,addr,...more});
const row=(name,phone,addr)=>baseCustomer({source:'list',name,phone,addr});
const rows=[
  row('김가은','010-1000-0001','서울특별시 가람구 나루로111길 222 (다온동, 라온빌리지9단지) 901동 1001호'),
  row('김나은','010-1000-0002','서울특별시 가람구 솔빛로 333 (하늘동, 하늘9차아파트) 901-902'),
  row('이다온','010-1000-0003','서울 가람구 바람로22나길 33 (바람동, 푸른아파트) 903동904호'),
  row('이다온','010-1000-0003','서울 가람구 바람로22나길 33 (바람동, 푸른아파트) 903동904호'),
  row('최라온','010-1000-0004','경기도 나래시 누리중앙로111번길 2, 9001동 1002호 (누리동, 누리캐슬)'),
];

test('이름은 보이는 글자와 글자 수가 맞아야 같은 사람이다',()=>{
  assert.equal(nameMatches('김*은','김가은'),true);
  assert.equal(nameMatches('김＊은','김가은'),true);
  assert.equal(nameMatches('김*은','김가온'),false);
  assert.equal(nameMatches('김*','김가은'),false);
  assert.equal(nameMatches('','김가은'),false);
});

test('가려진 이름과 주소를 엑셀과 대조해 이름·주소·번호를 채운다',()=>{
  const cases=[
    ['김*은','서울특별시 가람구 나루로***길 *** (다온동, 라온빌리지*단지) ***동 ****호',0],
    ['김*은','서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***',1],
    ['이*온','서울 가람구 바람로**나길 ** (바람동, 푸른아파트) ***동***호',2],
    ['최*온','경기도 나래시 누리중앙로***번길 *, ****동 ****호 (누리동, 누리캐슬)',4],
  ];
  for(const [name,addr,n] of cases){
    const c=unmaskCustomer(form(name,addr),rows);
    assert.deepEqual([c.name,c.addr,c.phone,c.unmasked.sure],[rows[n].name,rows[n].addr,rows[n].phone,true]);
  }
});

test('별표 개수를 잘못 읽거나 글자가 하나 달라도 채우되 확인하라고 표시한다',()=>{
  for(const addr of ['서울특별시 가람구 나루로**길 *** (다온동, 라온빌리지*단지) ***동 ***호','서울특별시 가람구 나루로***길 *** (다온동, 라운빌리지*단지) ***동 ****호']){
    const c=unmaskCustomer(form('김*은',addr),rows);
    assert.equal(c.addr,rows[0].addr);
    assert.equal(c.unmasked.sure,false);
  }
});

test('이름만 맞거나 주소만 맞으면 채우지 않는다',()=>{
  const wrongHome=form('김*은','서울특별시 마루구 다른로 *** (다른동, 다른아파트) ***동 ***호');
  assert.equal(unmaskCustomer(wrongHome,rows),wrongHome);
  const wrongName=form('박*은','서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***');
  assert.equal(unmaskCustomer(wrongName,rows),wrongName);
  // 가려지지 않은 숫자가 다르면 다른 집이다.
  assert.equal(addressMatch('서울 가람구 솔빛로 333 (하늘동, 하늘3차아파트) ***-***',rows[1].addr),0);
});

test('같은 단지에 비슷한 이름이 둘이면 채우지 않고, 직접 고르면 채운다',()=>{
  const two=[
    row('김가은','010-1000-0001','서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 101동 201호'),
    row('김나은','010-1000-0002','서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 102동 1301호'),
  ];
  const c=form('김*은','서울 가람구 솔빛로 ** (하늘동, 하늘아파트) ***동 ***호');
  assert.equal(maskCandidates(c,two).length,2);
  assert.equal(needsUnmask(unmaskCustomer(c,two)),true);
  const picked=pickContact(c,two[1]);
  assert.deepEqual([picked.name,picked.addr,picked.phone],[two[1].name,two[1].addr,two[1].phone]);
});

test('같은 사람인데 엑셀 번호가 다르면 번호는 비워 둔다',()=>{
  const c=unmaskCustomer(form('김*은','서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***'),[rows[1],row('김나은','010-1000-0009',rows[1].addr)]);
  assert.equal(c.name,'김나은');
  assert.equal(c.phone,'');
});

test('엑셀 주소가 잘렸으면 이름과 번호만 채우고 주소는 가려진 채 남긴다',()=>{
  const c=unmaskCustomer(form('김*은','서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***'),[row('김나은','010-1000-0002','서울특별시 가람구 솔빛로 333 (하늘…')]);
  assert.deepEqual([c.name,c.phone],['김나은','010-1000-0002']);
  assert.equal(needsUnmask(c),true);
});

test('직접 고친 값과 가려지지 않은 의뢰서는 건드리지 않는다',()=>{
  const plain=form('김나은','서울 가람구 솔빛로 333');
  assert.equal(unmaskCustomer(plain,rows),plain);
  const c=unmaskCustomer({...form('김*은','서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***'),phone:'010-9999-9999',phoneTouched:true},rows);
  assert.equal(c.phone,'010-9999-9999');
});

test('이동 설치 의뢰서는 방문지와 설치 주소를 함께 채우고 해체 주소는 그대로 둔다',()=>{
  const to='서울특별시 가람구 솔빛로 *** (하늘동, 하늘*차아파트) ***-***';
  const from='경기도 나래시 옛길로 ** (옛동, 옛아파트) ***동 ***호';
  const c=unmaskCustomer(form('김*은',to,{documentType:'move_install',toAddr:to,fromAddr:from}),rows);
  assert.deepEqual([c.addr,c.toAddr,c.fromAddr],[rows[1].addr,rows[1].addr,from]);
});

test('AI 결과의 별표를 살리고 엑셀 주소를 보관하며 가려진 번호는 버린다',()=>{
  const [c]=normalizePhotoResult({kind:'dispatch',customers:[{name:'김＊은',addr:'서울 가람구 솔빛로 ＊＊＊',safePhone:'0508-1234-5678',phone2:'02-0000-****'}]},'a.jpg');
  assert.deepEqual([c.name,c.addr,c.safePhone,c.phone2],['김*은','서울 가람구 솔빛로 ***','0508-1234-5678','']);
});

test('출고와 반품이 함께 있는 고객은 둘 다 채우고 따로 남긴다',()=>{
  const addr='서울 가람구 바람로**나길 ** (바람동, 푸른아파트) ***동***호';
  const {day}=applyPhotoImports(emptyDay('2026-12-31'),[form('이*온',addr,{orderNo:'1'}),form('이*온',addr,{documentType:'return',orderNo:'2'}),...rows]);
  assert.deepEqual(day.list.map(c=>[c.name,c.addr,c.phone,c.documentType]),[
    ['이다온',rows[2].addr,'010-1000-0003','dispatch'],['이다온',rows[2].addr,'010-1000-0003','return'],
  ]);
  assert.deepEqual(day.imports.map(c=>c.phone),['010-1000-0003','010-1000-0003']);
});

test('가려진 이름과 주소가 똑같아 보여도 다른 고객으로 두고, 나중에 넣은 엑셀로 채운다',()=>{
  const addr='서울 가람구 솔빛로 ** (하늘동, 하늘아파트) ***동 ***호';
  const {day}=applyPhotoImports(emptyDay('2026-12-31'),[form('김*은',addr),form('김*은',addr)]);
  assert.equal(day.list.length,2);
  const saved=applyPhotoImports(emptyDay('2026-12-31'),[form('최*온','경기도 나래시 누리중앙로***번길 *, ****동 ****호 (누리동, 누리캐슬)')]).day;
  const after=applyPhotoImports(saved,rows).day;
  assert.deepEqual([after.list[0].name,after.list[0].addr,after.list[0].phone],['최라온',rows[4].addr,'010-1000-0004']);
  assert.equal(after.list[0].id,saved.list[0].id);
  assert.equal(after.imports[0].addr,rows[4].addr);
});

test('AI가 별표를 빼먹어 숫자 없는 자리가 남은 주소를 찾아낸다',()=>{
  for(const addr of [
    '서울특별시 가람구 나루로길 (다온동, 라온빌리지단지) 동 호',
    '서울특별시 가람구 솔빛로 (하늘동, 하늘차아파트) -',
    '서울 가람구 바람로나길 (바람동, 푸른아파트) 동호',
    '경기도 나래시 누리중앙로번길 , 동 호 (누리동, 누리캐슬)',
    '서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 동 호',
    '서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 101동 호',
    '서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 101동호',
    '서울 가람구 솔빛로 10 (하늘동, 하늘아파트) 901-',
    '서울 가람구 솔빛로 (하늘동, 하늘아파트) 101동 201호',
  ])assert.equal(missingNumbers(addr),true,addr);
});

test('온전한 주소에는 숫자가 빠졌다고 하지 않는다',()=>{
  for(const addr of [
    ...rows.map(r=>r.addr),'',
    '서울특별시 가람구 노을로 555, 3층 노을의원 (하늘동, 노을빌딩)',
    '서울 가람구 솔빛로 444, 905동 906호 (하늘동9가, 하늘 푸른 아파트)',
    '서울 가람구 종로 1가 12 가동 101호',
    '경기 나래시 누리읍 달빛리 123-4',
    '경기 나래시 중앙로 111번길 2',
    '서울 가람구 솔빛로 10 (하늘동) A동 1호',
    '서울 가람구 세종대로 지하 189',
    '서울 강남구 1','경기 안산시',
  ])assert.equal(missingNumbers(addr),false,addr);
});

test('별표가 빠진 주소도 이름이 맞는 한 명뿐이면 채우되 확인하라고 표시한다',()=>{
  const c=unmaskCustomer(form('김*은','서울특별시 가람구 나루로길 (다온동, 라온빌리지단지) 동 호'),rows);
  assert.deepEqual([c.name,c.addr,c.unmasked.sure],['김가은',rows[0].addr,false]);
  assert.equal(needsCheck(c),false);
});

test('이름의 별표까지 빠지면 자동으로 채우지 않고 경고하며, 고르면 이름도 바꾼다',()=>{
  const c=form('김은','서울특별시 가람구 나루로길 (다온동, 라온빌리지단지) 동 호');
  assert.equal(unmaskCustomer(c,rows),c);
  assert.equal(needsCheck(c),true);
  const picked=pickContact(c,rows[0]);
  assert.deepEqual([picked.name,picked.addr,picked.phone],['김가은',rows[0].addr,rows[0].phone]);
});
