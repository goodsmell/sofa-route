// 체험 화면은 실제로 쓰는 앱과 주소의 앞부분이 같아서 브라우저 저장 공간을 함께 쓴다.
// 체험에서 누른 것이 실제 배송 기록에 섞이지 않게 저장 이름 앞에 "demo:"를 붙이고,
// 다른 주소로는 요청을 보내지 않는다. T맵 요청은 tmap.js가 어림한 값으로 대신 대답한다.
import { answerTmap, TMAP_HOST } from './tmap.js';

const PREFIX = 'demo:';

// 화면 아래에 잠깐 뜨는 안내. Guide가 듣고 보여 준다.
export const note = (text) => window.dispatchEvent(new CustomEvent('demo-note', { detail: text }));

export function isolate() {
  const storage = Storage.prototype;
  const { getItem, setItem, removeItem } = storage;
  storage.getItem = function (name) { return getItem.call(this, PREFIX + name); };
  storage.setItem = function (name, value) { setItem.call(this, PREFIX + name, value); };
  storage.removeItem = function (name) { removeItem.call(this, PREFIX + name); };

  const databases = IDBFactory.prototype;
  const { open, deleteDatabase } = databases;
  databases.open = function (name, ...rest) { return open.call(this, PREFIX + name, ...rest); };
  databases.deleteDatabase = function (name) { return deleteDatabase.call(this, PREFIX + name); };

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin === location.origin) return realFetch(input, options);
    if (url.host === TMAP_HOST) return answerTmap(url, options);
    throw new TypeError('체험 화면에서는 다른 주소로 요청을 보내지 않아요.');
  };
}

// 체험에서 저장한 것만 지운다. 이름이 "demo:"로 시작하지 않는 값은 건드리지 않는다.
export function clearDemo() {
  for (const storage of [localStorage, sessionStorage])
    for (const name of Object.keys(storage))
      if (name.startsWith(PREFIX)) storage.removeItem(name.slice(PREFIX.length));
  indexedDB.deleteDatabase('sofa-route-documents-v1'); // 위에서 바꿔 두어 "demo:"가 붙은 쪽만 지운다.
}

// 전화와 T맵은 연결하지 않고, 실제 앱에서 무엇이 열리는지만 알려 준다.
export function blockLinks() {
  document.addEventListener('click', (event) => {
    if (event.target.closest('.upload-label')) {
      event.preventDefault();
      note('체험 화면에서는 사진을 올릴 수 없어요. 아래 예시 의뢰서로 이어 가 주세요.');
      return;
    }
    const link = event.target.closest('a[href]');
    if (!link) return;
    if (link.protocol === 'tel:') note('실제 앱에서는 이 번호로 바로 전화가 걸려요.');
    else if (link.protocol === 'tmap:' || link.host === TMAP_HOST) note('실제 앱에서는 T맵 길안내가 열려요.');
    else return;
    event.preventDefault();
  }, true);
}
