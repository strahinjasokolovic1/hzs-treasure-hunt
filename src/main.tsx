import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.scss';

// Aplikacija koristi HashRouter (/#/admin). Ako neko otkuca /admin bez #, prebaci ga na /#/admin.
// Samo kad je aplikacija u korenu sajta: u HZS sajtu (build:hzs, base "./") je na /treasure-hunt/.
if (import.meta.env.BASE_URL === '/' && location.pathname !== '/' && !location.hash) {
  location.replace(`/#${location.pathname}${location.search}`);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
