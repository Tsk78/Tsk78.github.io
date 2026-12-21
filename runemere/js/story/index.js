// Entry point. Named exports for any page (createStory, loadContent, ...);
// the default export is init(RM), the hook r0's world (js/main.js) calls.
export * from './story.js';
export { createIntro, SHOTS, shotsFor, pickVariant, transliterate } from './intro.js';
export { createPanels, parseRoute, routeFor } from './panels.js';
export { project, createWorldPrompt, createHotspots, createHints } from './guidance.js';
export { createProgress } from './progress.js';
export { createEggs, EGGS } from './eggs.js';
export { KEYMAP } from './controls.js';
export { default } from './rm.js';
