// 처음 열었을 때 넣어 두는 하루. 의뢰서 사진을 이미 읽은 상태에서 시작한다.
import { KEY, emptyDay, shiftDate, today } from '../src/logic.js';
import { saveImports, EMPTY_IMPORT } from '../src/importQueue.js';
import { mockImports, mockDocumentImage, MOCK_PREFIX } from '../src/mockData.js';
import { saveDocument } from '../src/imageStore.js';
import { documentTypeLabel } from '../src/documentTypes.js';
import { clearDemo } from './isolate.js';

const START = '시흥시청 (경기 시흥시 시청로 20)';
const END = '안산시청 (경기 안산시 단원구 화랑로 387)';

export async function seed() {
  const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (stored?.date >= today()) return; // 하던 체험을 이어서 한다.
  clearDemo();
  const date = shiftDate(today(), 1);
  const { pending, phoneCandidates } = mockImports(date);
  // 휴대폰에서 이름이 한 줄에 들어가게 앞의 "테스트"는 뗀다. 가짜 손님이라는 말은 안내에 적혀 있다.
  for (const c of [...pending, ...phoneCandidates]) c.name = c.name.replace(MOCK_PREFIX, '').trim();
  for (const c of pending) {
    const image = await mockDocumentImage(c, documentTypeLabel(c.documentType));
    c.file = c.name + '_의뢰서.jpg';
    // 그림을 저장하지 못하는 브라우저에서도 나머지는 눌러 볼 수 있게 한다.
    c.imageId = await saveDocument(new File([image], c.file, { type: 'image/jpeg' })).catch(() => undefined);
  }
  saveImports({ [date]: { ...EMPTY_IMPORT, pending, phoneCandidates } });
  localStorage.setItem('sofa-route-tmap-key-v1', 'demo');
  localStorage.setItem(KEY, JSON.stringify({ ...emptyDay(date), start: START, end: END }));
}
