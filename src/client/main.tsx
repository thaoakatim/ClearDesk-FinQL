import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted fonts (F9): no request to fonts.googleapis.com. Each weight file holds the latin,
// latin-ext and vietnamese subsets with unicode-range, so browsers only fetch what a page uses.
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { App } from './App';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import './styles/index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Không tìm thấy phần tử #root trong index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary scope="app" label="Ứng dụng">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
