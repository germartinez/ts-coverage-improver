import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { followSystemColorScheme } from './app/colorScheme';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

followSystemColorScheme();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
