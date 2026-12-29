import React from 'react';
import { renderToString } from 'react-dom/server';
import { LandingPage } from './pages/LandingPage';

/** Built and run only by scripts/prerender.mjs, which sets window.location first. */
export const renderLanding = () => renderToString(<LandingPage onSignedIn={() => {}} />);
