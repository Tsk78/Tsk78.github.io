// Each entry is a stop in the world. `node` is the road-graph node it sits on
// (see NODES in world.js). Edit text and links here, and keep the static list
// in index.html (#simple) in sync. `slug` is the card's address (/#/keyglance)
// and the id of its item in that list; `id` is only the saved-progress key.
// `mark` is its stamp in the stamp book: 3 lines of 5 glyphs, drawn for this site.
// `facts` are the card's rows, [word, value]; a value may be a list of links.
// `pass` draws the card as a wooden travel pass. Facts come from the site's own
// text and runemere/content.json: no levels, no scores, nothing made up.
export const PROJECTS = [
  {
    key: '1', node: 2, id: 'about', slug: 'about',
    mark: "n_n_n\n|===|\n|_n_|",
    landmark: 'The Castle',
    title: 'Suraj Kumar',
    desc: "Senior prompt engineer. Junior everything else. I'm studying Computer Science and Design at SUTD. Every road out of this castle leads to something I've built: walk to a tower, or pick a project from the menu.",
    pass: true,
    facts: [
      ['Studies', 'Computer Science and Design, SUTD'],
      ['Makes', "tools for the Mac, the web, small hardware and the browser's 3D"],
      ['Carries', 'Swift, TypeScript, Python, C'],
      ['Find', [{ label: 'GitHub', url: 'https://github.com/Tsk78' }, { label: 'LinkedIn', url: 'https://www.linkedin.com/in/surajthesun' }]],
    ],
    tags: ['SUTD', 'TypeScript', 'Python', 'Swift'],
    link: { label: 'LinkedIn', url: 'https://www.linkedin.com/in/surajthesun' },
  },
  {
    key: '2', node: 5, id: 'keyglance', slug: 'keyglance',
    mark: ".:::.\n:::::\n'---'",
    landmark: 'The Key Tower',
    title: 'Keyglance',
    desc: 'A Raycast command that floats a cheat-sheet of your current keyboard layout over every window, one hotkey away. It reads the real layout from macOS, colours each key by finger, ghosts the old QWERTY letters, and has a typing pad with live WPM. Made for learning Colemak, Dvorak and co.',
    tags: ['Swift', 'Raycast', 'macOS'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/keyglance' },
  },
  {
    key: '3', node: 6, id: 'mvp', slug: 'wifi-fall-detection',
    mark: " ))) \n  |  \n /_\\ ",
    landmark: 'The Signal Tower',
    title: 'Wi-Fi fall detection',
    desc: 'A hackathon prototype that senses movement through Wi-Fi. A grid of phones sends packets to an ESP32-S3, which reads the channel state information (CSI) of each link and lights up when a link shows sustained unusual variation. Includes tools to log and label data.',
    tags: ['ESP32', 'Wi-Fi CSI', 'C', 'Python'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/MVP' },
  },
  {
    key: '4', node: 7, id: '4fingers', slug: 'mandai-wilddex',
    mark: " oOo \no   o\n (_) ",
    landmark: 'The Market',
    title: 'Mandai WildDex',
    desc: 'Our app for the SCS × AWS Kiro hackathon 2026: an offline iOS web app for wildlife spotting, with a map, a camera scan, quests and a journal. It runs fully on the device, honours reduced motion, and installs to the home screen.',
    tags: ['TypeScript', 'PWA', 'Hackathon'],
    link: { label: 'try the demo', url: 'https://4-fingers.vercel.app' },
  },
  {
    key: '5', node: 8, id: 'telebot', slug: 'telebot',
    mark: ".---.\n| ..|\n'v--'",
    landmark: 'The Bridge',
    title: 'TELEBOT',
    desc: 'Watches your Telegram group chats for events, uses Claude to pick the ones that match your interests, and messages you each one with Accept, Reject and Snooze. Accepting sends a calendar file and reminders before every deadline.',
    tags: ['Python', 'Telegram', 'Claude'],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/TELEBOT' },
  },
  {
    key: '6', node: 9, id: 'mylifeos', slug: 'mylifeos',
    mark: ".-^-.\n| |_|\n'---'",
    landmark: 'The Chapel',
    title: 'MyLifeOS',
    desc: 'A personal life dashboard for the Mac: daily check-ins, habits, tasks, goals, a journal and a coach. Everything you enter stays on your Mac.',
    tags: ['macOS', 'App'],
    link: { label: 'download for Mac', url: 'https://github.com/Tsk78/MyLifeOS-releases/releases' },
  },
];
