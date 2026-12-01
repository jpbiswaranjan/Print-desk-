import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { logFrontendConfigWarnings } from './config/envValidation.ts';

// Restore saved Light/Dark theme synchronously before first paint (solid themes only)
try {
  const savedTheme = localStorage.getItem('printdesk_theme');
  const useDark = savedTheme ? savedTheme === 'dark' : true;
  document.documentElement.classList.toggle('dark', useDark);
} catch {
  document.documentElement.classList.add('dark');
}

// Validate public frontend configuration without ever blocking rendering
try {
  logFrontendConfigWarnings();
} catch {
  // Never crash frontend on validation check
}

createRoot(document.getElementById('root')!).render(<App />);
