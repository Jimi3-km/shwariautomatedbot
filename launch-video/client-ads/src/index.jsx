import React from 'react';
import { registerRoot, Composition } from 'remotion';
import { Ad } from './Ad';
import { Reel, reelLength } from './Reel';
const demo = { business: 'Demo Salon', accent: '#E0559B', hook: 'Your braids, booked tonight', points: ['Braids from KES 1,500', 'Open Monday to Saturday', 'Book in one message'], cta: 'Send us a message', contact: '@demosalon', photos: [], words: [], duration: 15, voice: false };
const demoReel = { scenes: [{ kicker: 'Shwari Agents', lines: ['Ads that', 'get answered.'], hi: [1], len: 2.6 }], end: { len: 3.4 } };
registerRoot(() => <>
  <Composition id="Ad" component={Ad} width={1080} height={1920} fps={30} durationInFrames={450} defaultProps={demo}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.round(props.duration * 30) })} />
  <Composition id="Reel" component={Reel} width={1080} height={1920} fps={30} durationInFrames={180} defaultProps={demoReel}
    calculateMetadata={({ props }) => ({ durationInFrames: reelLength(props) })} />
</>);
