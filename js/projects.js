// Each entry is a stop in the world. `node` is the road-graph node it sits on
// (see NODES in world.js). Edit text and links here.
export const PROJECTS = [
  {
    key: '1', node: 2, id: 'about',
    landmark: 'The Castle',
    title: 'Suraj · Tsk78',
    desc: "Hi, I'm Suraj. Welcome to my realm. Every road out of this castle leads to something I've built. Click anywhere to walk, or pick a project from the menu.",
    tags: ['about', 'builder'],
    link: { label: 'github.com/Tsk78', url: 'https://github.com/Tsk78' },
  },
  {
    key: '2', node: 5, id: 'keyglance',
    landmark: 'The Key Tower',
    title: 'keyglance',
    desc: 'Raycast extension: a beautiful floating reference of your current keyboard layout, made for learning Colemak, Dvorak & co.',
    tags: ['Swift', 'Raycast', 'macOS'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/keyglance' },
  },
  {
    key: '3', node: 6, id: 'mvp',
    landmark: 'The Signal Tower',
    title: 'MVP',
    desc: 'Hackathon MVP that senses the world through Wi-Fi Channel State Information (CSI), using phones and ESP32 boards.',
    tags: ['ESP32', 'Wi-Fi CSI', 'Hackathon'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/MVP' },
  },
  {
    key: '4', node: 7, id: '4fingers',
    landmark: 'The Market',
    title: '4Fingers',
    desc: 'AWS × Kiro hackathon project.',
    tags: ['TypeScript', 'AWS', 'Kiro'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/4Fingers' },
  },
  {
    key: '5', node: 8, id: 'unibridge',
    landmark: 'The Bridge',
    title: 'UniBridge',
    desc: 'A Vue web app. (Description coming soon.)',
    tags: ['Vue'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/UniBridge' },
  },
  {
    key: '6', node: 9, id: 'wayfinder',
    landmark: 'The Chapel',
    title: 'TJC WayFinder',
    desc: 'Front end for TJC WayFinder.',
    tags: ['TypeScript', 'Front end'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/TJC-WayFinder-Frontend' },
  },
];
