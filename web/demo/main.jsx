import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App.jsx';
import '../src/styles.css';
import Guide from './Guide.jsx';
import './demo.css';
import { isolate, blockLinks } from './isolate.js';
import { seed } from './seed.js';

// 저장 공간과 인터넷 요청을 먼저 떼어 놓은 뒤에 앱을 그린다.
isolate();
blockLinks();
await seed();
createRoot(document.getElementById('guide')).render(<Guide />);
createRoot(document.getElementById('root')).render(<App keyGate={false} />);
