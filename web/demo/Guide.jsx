import React, { useEffect, useState } from 'react';
import { clearDemo } from './isolate.js';

const STEPS = {
  1: '의뢰서 7장을 읽은 결과를 미리 넣어 두었어요. 이름을 눌러 내용을 확인하고 맨 아래 코스 추천 받기를 눌러 주세요.',
  2: '추천 코스 만들기를 누르면 세 가지 순서가 나와요. 하나를 고르고 이 코스로 진행하기를 눌러 주세요.',
  3: '손님과 통화하며 순서를 확정하는 단계예요. 줄 세 개 모양을 꾹 눌러 옮기면 이동 시간이 비워지고, 이동 시간 계산하기를 눌러야 다시 계산해요.',
  4: '출발을 누르면 지금 갈 집만 크게 보여요. 도착과 다음 집 출발을 누른 시각으로 남은 일정을 다시 계산해요.',
};

// 앱이 지금 보여 주는 단계를 화면에서 읽는다. 앱 코드는 체험 화면을 모른다.
function useStage() {
  const [stage, setStage] = useState(1);
  useEffect(() => {
    const root = document.getElementById('root');
    const read = () => {
      const value = root.querySelector('.flow-steps')?.dataset.stage;
      if (value) setStage(+value);
    };
    const observer = new MutationObserver(read);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-stage'] });
    read();
    return () => observer.disconnect();
  }, []);
  return stage;
}

function useNote() {
  const [text, setText] = useState('');
  useEffect(() => {
    let timer;
    const show = (event) => {
      setText(event.detail);
      clearTimeout(timer);
      timer = setTimeout(() => setText(''), 3500);
    };
    window.addEventListener('demo-note', show);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('demo-note', show);
    };
  }, []);
  return text;
}

const confirmAllCalls = () => document.querySelectorAll('.call-check:not(.on)').forEach((button) => button.click());
const restart = () => {
  clearDemo();
  location.reload();
};

export default function Guide() {
  const stage = useStage(), text = useNote();
  return (
    <>
      <div className="demo-guide">
        <p className="demo-title">가짜 손님으로 눌러 보는 체험 화면</p>
        <p>소파 배송 기사인 아버지가 쓰는 앱이에요.</p>
        <p className="demo-step"><b>{stage}단계</b> {STEPS[stage]}</p>
        {stage === 3 && (
          <button type="button" onClick={confirmAllCalls}>7곳 모두 통화 완료로 바꾸기</button>
        )}
        <details>
          <summary>실제 앱과 다른 점</summary>
          <ul>
            <li>실제 앱은 의뢰서 사진을 AI가 읽어요. 여기에는 읽은 결과를 미리 넣어 두었어요.</li>
            <li>실제 앱은 고객 시간 우선 코스를 AI가 짜요. 여기서는 앱에 든 규칙으로 짰어요.</li>
            <li>실제 앱은 이동 시간을 T맵에서 받아요. 여기서는 거리와 시간대로 어림한 값이에요.</li>
            <li>전화와 길안내는 눌러도 연결되지 않아요.</li>
          </ul>
        </details>
        <p className="demo-links">
          <button type="button" onClick={restart}>처음부터 다시</button>
          <a href="https://github.com/goodsmell/sofa-route" target="_blank" rel="noreferrer">코드 보기</a>
        </p>
      </div>
      {text && <div className="toast demo-toast" role="status">{text}</div>}
    </>
  );
}
