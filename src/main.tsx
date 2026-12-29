import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App, { preloadLanding } from './App';
import './index.css';
import { keepAppCurrent } from './lib/appUpdate';

keepAppCurrent();

const start = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Where the page is already on screen as HTML, keep it there until the app can
// draw the same thing.
const ready = document.querySelector('[data-static]');
if (ready && !document.documentElement.classList.contains('no-static')) preloadLanding().then(start, start);
else start();
