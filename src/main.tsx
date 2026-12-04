import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './index.css';
import { registerServiceWorker } from './app/pwa';

// iOS などでストレージが勝手に消されないよう、永続化を要求する（docs/architecture.md）
void navigator.storage?.persist?.();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
