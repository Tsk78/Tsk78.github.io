// Each entry is a stop in the world. `node` is the road-graph node it sits on
// (see NODES in world.js). Edit text and links here, and keep the static list
// in index.html (#simple) in sync. `slug` is the card's address (/#/keyglance)
// and the id of its item in that list; `id` is only the saved-progress key.
// `mark` is its stamp in the stamp book: 3 lines of 5 glyphs, drawn for this site.
// `facts` are the card's rows, [word, value]; a value may be a list of links.
// `pass` draws the card as a wooden travel pass. Facts come from the site's own
// text and runemere/content.json: no levels, no scores, nothing made up. A row
// in [SQUARE BRACKETS] is waiting for its real value from Suraj; delete the row
// to leave it out. `pitch` leads the card, `desc` is the full text (on a phone
// it waits behind More).
export const PROJECTS = [
  {
    key: '1', node: 2, id: 'about', slug: 'about',
    mark: "n_n_n\n|===|\n|_n_|",
    landmark: 'The Castle',
    title: 'Suraj Kumar',
    pitch: 'Senior prompt engineer. Junior everything else.',
    desc: "I'm studying Computer Science and Design at SUTD. Every road out of this castle leads to something I've built: walk to a tower, or pick a project from the menu.",
    pass: true,
    facts: [
      ['Studies', 'Computer Science and Design, SUTD'],
      ['Makes', "tools for the Mac, the web, small hardware and the browser's 3D"],
      ['Carries', 'Swift, TypeScript, Python, C'],
      ['Find', [{ label: 'GitHub', url: 'https://github.com/Tsk78' }, { label: 'LinkedIn', url: 'https://www.linkedin.com/in/surajthesun' }]],
    ],
    link: { label: 'LinkedIn', url: 'https://www.linkedin.com/in/surajthesun' },
  },
  {
    key: '2', node: 5, id: 'keyglance', slug: 'keyglance',
    mark: ".:::.\n:::::\n'---'",
    landmark: 'The Key Tower',
    title: 'Keyglance',
    pitch: 'A floating cheat-sheet of your keyboard layout, one hotkey away.',
    desc: 'A Raycast command that floats a cheat-sheet of your current keyboard layout over every window, one hotkey away. It reads the real layout from macOS, colours each key by finger, ghosts the old QWERTY letters, and has a typing pad with live WPM. Made for learning Colemak, Dvorak and co.',
    facts: [['Kind', 'Raycast command'], ['Made of', 'Swift, Raycast'], ['State', 'Working, open source']],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/keyglance' },
  },
  {
    key: '3', node: 6, id: 'mvp', slug: 'wifi-fall-detection',
    mark: " ))) \n  |  \n /_\\ ",
    landmark: 'The Signal Tower',
    title: 'Wi-Fi fall detection',
    pitch: 'Sensing movement through Wi-Fi with an ESP32 and a grid of phones.',
    desc: 'A hackathon prototype that senses movement through Wi-Fi. A grid of phones sends packets to an ESP32-S3, which reads the channel state information (CSI) of each link and lights up when a link shows sustained unusual variation. Includes tools to log and label data.',
    facts: [['Kind', 'Hackathon prototype'], ['Made of', 'ESP32, Wi-Fi CSI, C, Python'], ['State', 'Prototype']],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/MVP' },
  },
  {
    key: '4', node: 7, id: '4fingers', slug: 'mandai-wilddex',
    mark: " oOo \no   o\n (_) ",
    landmark: 'The Market',
    title: 'Mandai WildDex',
    pitch: 'An offline wildlife-spotting web app with a map, a camera scan, quests and a journal.',
    desc: 'Our app for the SCS × AWS Kiro hackathon 2026: an offline iOS web app for wildlife spotting, with a map, a camera scan, quests and a journal. It runs fully on the device, honours reduced motion, and installs to the home screen.',
    facts: [['Kind', 'Offline iOS web app'], ['Made of', 'TypeScript, PWA'], ['State', 'Demo live']],
    link: { label: 'try the demo', url: 'https://4-fingers.vercel.app' },
  },
  {
    key: '5', node: 8, id: 'telebot', slug: 'telebot',
    mark: ".---.\n| ..|\n'v--'",
    landmark: 'The Bridge',
    title: 'TELEBOT',
    pitch: 'Picks the events you care about out of busy Telegram group chats.',
    desc: 'Watches your Telegram group chats for events, uses Claude to pick the ones that match your interests, and messages you each one with Accept, Reject and Snooze. Accepting sends a calendar file and reminders before every deadline.',
    facts: [['Kind', 'Telegram bot'], ['Made of', 'Python, Telegram, Claude'], ['State', 'Working, open source']],
    link: { label: 'open repository', url: 'https://github.com/Tsk78/TELEBOT' },
  },
  {
    key: '6', node: 9, id: 'mylifeos', slug: 'mylifeos',
    mark: ".-^-.\n| |_|\n'---'",
    landmark: 'The Chapel',
    title: 'MyLifeOS',
    pitch: 'A personal life dashboard for the Mac that keeps everything on the Mac.',
    desc: 'A personal life dashboard for the Mac: daily check-ins, habits, tasks, goals, a journal and a coach. Everything you enter stays on your Mac.',
    facts: [['Kind', 'Mac dashboard'], ['Made of', 'Swift, SwiftUI'], ['State', 'Released for Mac']],
    link: { label: 'download for Mac', url: 'https://github.com/Tsk78/MyLifeOS-releases/releases' },
  },
];
