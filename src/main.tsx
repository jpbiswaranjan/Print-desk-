import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Restore saved Light/Dark theme synchronously before first paint (solid themes only)
try {
  const savedTheme = localStorage.getItem('printdesk_theme');
  const useDark = savedTheme ? savedTheme === 'dark' : true;
  document.documentElement.classList.toggle('dark', useDark);
} catch {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')!).render(<App />);
