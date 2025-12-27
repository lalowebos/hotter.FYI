import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { logger } from './utils/logger';

if (typeof window !== 'undefined') {
  (window as any).apiLogger = logger;
  console.log('%cAPI & Database Logger enabled!', 'background: #4CAF50; color: white; padding: 4px 8px; border-radius: 3px; font-weight: bold;');
  console.log('%cUsage: window.apiLogger.printSummary() or window.apiLogger.getStats()', 'color: #4CAF50; font-weight: bold;');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
