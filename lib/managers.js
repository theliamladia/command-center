// Named managers. Each one owns a set of scheduled tasks by name, plus her own run. Their tasks
// leave the general Agents list and their problems reach Decide under the
// manager's name, so you deal with the manager, not the tasks.
export const MANAGERS = [
  {
    id: 'katya',
    name: 'Katya',
    title: 'Social Media & Marketing Manager',
    tasks: ['Daily FELP Post', 'CRH AI Automailer', 'Daily FELP Post - Link in Comments', 'Freedom Practice Billing'],
    avatar: '/katya.png',
    // The manager's own scheduled run. It shows on her card, never in Other agents.
    run: 'Katya · Marketing Manager report',
  },
  {
    id: 'veruca',
    name: 'Veruca',
    title: 'Executive Assistant',
    tasks: ['Daily Inbox Summary', 'Holiday Party RSVP Tracker'],
    avatar: '/veruca.png',
    run: 'Veruca · Executive Assistant report',
  },
];

export function managerFor(taskName) {
  return MANAGERS.find((m) => m.tasks.includes(taskName)) || null;
}

export function managerById(id) {
  return MANAGERS.find((m) => m.id === id) || null;
}
