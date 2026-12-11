import React from 'react';
import { createRoot } from 'react-dom/client';
import './design-tokens.css';
import './ui-fonts.css';
import './style.css';
import './v4.css';
import './lab.css';
import './polish-modules.css';
import './polish.css';
import './polish-readability.css';
import './city-detail.css';
// The application shell uses the shared component styles.
import App from './BreathVizApp';
import {VisualRuntimeProvider} from './visual-engine/core/VisualRuntime';
createRoot(document.getElementById('root')!).render(<React.StrictMode><VisualRuntimeProvider><App /></VisualRuntimeProvider></React.StrictMode>);
