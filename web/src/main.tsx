// Entry point: local fonts (never a CDN), tokens, then the app.
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/geist/index.css';
import '@fontsource-variable/geist-mono/index.css';
import './styles/tokens.css';
import './styles/reset.css';
import './styles/motion.css';
import './components/ui.css';
import './styles/app.css';
import './views/palette.css';

import { StrictMode } from 'react';
import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './state/app';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

createRoot(root).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <App />
      </AppProvider>
    </MotionConfig>
  </StrictMode>,
);
