import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.scss';

// Aplikacija koristi HashRouter (/#/admin). Ako neko otkuca /admin bez #, prebaci ga na /#/admin.
if (location.pathname !== '/' && !location.hash) {
  location.replace(`/#${location.pathname}${location.search}`);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
