'use strict';
/**
 * Starter content. `day` is an offset from the chosen start date (due date); `span` sets how
 * many days before `day` the work starts; `after` names an earlier item this one waits for.
 */
const t = (text, extra = {}) => ({ text, ...extra });

module.exports = [
  {
    key: 'groceries', group: 'Home', icon: '🛒', color: '#008a17', name: 'Groceries', single: true,
    blurb: 'Items sort themselves by aisle, and your regulars are one tap away.',
    lists: [{ name: 'Groceries', kind: 'checklist', icon: '🛒', items: ['Milk', 'Eggs', 'Bread', 'Bananas', 'Coffee', 'Chicken thighs', 'Spinach', 'Olive oil'].map((x) => t(x)) }],
  },
  {
    key: 'chores', group: 'Home', icon: '🧹', color: '#257de0', name: 'Household routine', single: true,
    blurb: 'Recurring chores that schedule themselves again when you finish.',
    lists: [{ name: 'Household routine', kind: 'tasks', icon: '🧹', items: [
      t('Take out bins', { day: 1, recur: ['week', 1] }), t('Laundry', { day: 2, recur: ['week', 1] }),
      t('Vacuum and mop', { day: 3, recur: ['week', 1] }), t('Clean bathroom', { day: 5, recur: ['week', 2] }),
      t('Change bed sheets', { day: 6, recur: ['week', 2] }), t('Pay bills', { day: 10, priority: 3, recur: ['month', 1] }),
      t('Replace HVAC filter', { day: 25, recur: ['month', 3] }),
    ] }],
  },
  {
    key: 'trip', group: 'Home', icon: '✈️', color: '#00b894', name: 'Trip planner',
    blurb: 'Bookings, a day plan and a packing checklist.',
    lists: [
      { name: 'Bookings', kind: 'tasks', icon: '🎟️', preset: 'budget', items: [
        t('Book flights', { day: 3, priority: 3 }), t('Reserve hotel', { day: 5, priority: 3, after: 'Book flights' }),
        t('Rental car or transit passes', { day: 10 }), t('Travel insurance', { day: 12 }), t('Check passports and visas', { day: 2, priority: 4 }),
      ] },
      { name: 'Things to do', kind: 'tasks', icon: '🗺️', items: [t('Pick must-see places', { day: 14 }), t('Make dinner reservations', { day: 18 }), t('Download offline maps', { day: 26 })] },
      { name: 'Packing', kind: 'checklist', icon: '🧳', items: ['Passport', 'Chargers and adapters', 'Medication', 'Toiletries', 'Comfortable shoes', 'Rain jacket', 'Sunscreen'].map((x) => t(x)) },
    ],
  },
  {
    key: 'move', group: 'Home', icon: '📦', color: '#f47230', name: 'Moving house',
    blurb: 'An eight-week countdown from notice to unpacked.',
    lists: [
      { name: 'Move plan', kind: 'tasks', icon: '🚚', items: [
        t('Give notice to landlord', { day: 2, priority: 4 }), t('Get three mover quotes', { day: 10, span: 6, priority: 3 }),
        t('Book movers', { day: 14, priority: 3, after: 'Get three mover quotes' }), t('Declutter room by room', { day: 28, span: 14 }),
        t('Transfer utilities and internet', { day: 35, priority: 3 }), t('Forward mail', { day: 40 }),
        t('Pack non-essentials', { day: 45, span: 12, after: 'Declutter room by room' }), t('Moving day', { day: 56, priority: 4, after: 'Book movers' }),
        t('Unpack kitchen first', { day: 58, after: 'Moving day' }),
      ] },
      { name: 'Buy for the new place', kind: 'checklist', icon: '🛋️', items: ['Shower curtain', 'Light bulbs', 'Extension leads', 'Cleaning supplies', 'Door mat'].map((x) => t(x)) },
    ],
  },
  {
    key: 'event', group: 'Home', icon: '🎉', color: '#ee7fac', name: 'Event or party',
    blurb: 'Budget, guest list with RSVPs, and a run-up timeline.',
    lists: [
      { name: 'Planning', kind: 'tasks', icon: '📋', items: [
        t('Set date and budget', { day: 2, priority: 4 }), t('Book venue', { day: 10, span: 7, priority: 4, after: 'Set date and budget' }),
        t('Send invitations', { day: 18, after: 'Book venue' }), t('Confirm catering', { day: 25, span: 8 }), t('Final headcount', { day: 35, priority: 3, after: 'Send invitations' }), t('Event day', { day: 42, priority: 4 }),
      ] },
      { name: 'Budget', kind: 'tasks', icon: '💰', preset: 'budget', items: ['Venue', 'Catering', 'Decorations', 'Music'].map((x) => t(x)) },
      { name: 'Guests', kind: 'tasks', icon: '💌', preset: 'guests', items: [t('Add your first guest')] },
    ],
  },
  {
    key: 'sprint', group: 'Work', icon: '🏃', color: '#6a4ce2', name: 'Two-week sprint',
    blurb: 'Backlog and sprint board with estimates for the workload view.',
    lists: [
      { name: 'Current sprint', kind: 'tasks', icon: '🏃', items: [
        t('Sprint planning', { day: 0, estimate: 2, priority: 3 }), t('Build feature A', { day: 6, span: 5, estimate: 20, priority: 3, after: 'Sprint planning' }),
        t('Build feature B', { day: 8, span: 6, estimate: 24, priority: 2, after: 'Sprint planning' }), t('Fix top reported bugs', { day: 7, span: 4, estimate: 10, priority: 3 }),
        t('QA pass', { day: 11, span: 2, estimate: 8, after: 'Build feature A' }), t('Release', { day: 12, estimate: 3, priority: 4, after: 'QA pass' }),
        t('Demo and retrospective', { day: 13, estimate: 2, after: 'Release' }),
      ] },
      { name: 'Backlog', kind: 'tasks', icon: '🗂️', items: [t('Idea: write it down here', { priority: 1 }), t('Tech debt: upgrade dependencies', { priority: 2, estimate: 8 })] },
    ],
  },
  {
    key: 'launch', group: 'Work', icon: '🚀', color: '#ec4647', name: 'Product launch',
    blurb: 'Six weeks of dependent work across product, marketing and support.',
    lists: [
      { name: 'Product', kind: 'tasks', icon: '🛠️', items: [
        t('Lock launch scope', { day: 4, priority: 4, estimate: 6 }), t('Feature complete', { day: 21, span: 16, priority: 4, estimate: 80, after: 'Lock launch scope' }),
        t('Beta with 10 customers', { day: 30, span: 8, priority: 3, estimate: 16, after: 'Feature complete' }), t('Go / no-go review', { day: 38, priority: 4, estimate: 2, after: 'Beta with 10 customers' }),
      ] },
      { name: 'Marketing', kind: 'tasks', icon: '📣', items: [
        t('Positioning and messaging', { day: 10, span: 7, priority: 3, estimate: 12 }), t('Landing page', { day: 24, span: 12, estimate: 24, after: 'Positioning and messaging' }),
        t('Launch email and social', { day: 35, span: 8, estimate: 10, after: 'Landing page' }), t('Launch day', { day: 42, priority: 4, estimate: 8, after: 'Go / no-go review' }),
      ] },
      { name: 'Support readiness', kind: 'tasks', icon: '🎧', items: [t('Write help articles', { day: 32, span: 8, estimate: 14 }), t('Train support team', { day: 36, estimate: 4, after: 'Write help articles' })] },
    ],
  },
  {
    key: 'onboarding', group: 'Work', icon: '👋', color: '#f2a600', name: 'New hire onboarding',
    blurb: 'Day one through day ninety for a new teammate.',
    lists: [{ name: 'Onboarding', kind: 'tasks', icon: '👋', items: [
      t('Order laptop and accounts', { day: 0, priority: 4, children: ['Laptop', 'Email and chat', 'Code or document access', 'Payroll'] }),
      t('Welcome lunch', { day: 1 }), t('Assign a buddy', { day: 1, priority: 3 }), t('First-week goals', { day: 2, priority: 3 }),
      t('Ship something small', { day: 10, priority: 2 }), t('30-day check-in', { day: 30, priority: 3 }), t('60-day check-in', { day: 60 }), t('90-day review', { day: 90, priority: 3 }),
    ] }],
  },
  {
    key: 'client', group: 'Work', icon: '🤝', color: '#0f4a96', name: 'Client project',
    blurb: 'From kickoff to handover, with a deliverables tracker.',
    lists: [
      { name: 'Delivery', kind: 'tasks', icon: '🤝', items: [
        t('Kickoff call', { day: 2, priority: 3, estimate: 1 }), t('Signed scope and timeline', { day: 6, priority: 4, estimate: 4, after: 'Kickoff call' }),
        t('First draft', { day: 20, span: 12, estimate: 30, after: 'Signed scope and timeline' }), t('Client review', { day: 25, estimate: 2, after: 'First draft' }),
        t('Revisions', { day: 32, span: 6, estimate: 16, after: 'Client review' }), t('Final handover', { day: 36, priority: 4, estimate: 3, after: 'Revisions' }),
      ] },
      { name: 'Invoices', kind: 'tasks', icon: '🧾', preset: 'budget', items: [t('Deposit invoice', { day: 6 }), t('Final invoice', { day: 38 })] },
    ],
  },
];
