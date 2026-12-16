/**
 * The public pages: one address each, with their own title, description and
 * heading. Read by the app and by scripts/prerender.mjs, so search engines see
 * the same words as people.
 */
export interface PublicPage {
  path: string;
  nav: string;
  title: string;
  desc: string;
  h1: string;
  intro: string;
  points: string[];
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: '/',
    nav: 'Home',
    title: 'Shwari Agents: AI team for bookings, orders and customer chats',
    desc: 'AI agents answer your customers on WhatsApp, Instagram, Messenger, Telegram and web chat, take bookings and orders, and send invoices. Pay per booking.',
    h1: 'An AI team that answers your customers, takes the order and gets you paid.',
    intro: 'Shwari Agents is six AI agents working from your own catalogue. They answer on WhatsApp, Instagram, Messenger, Telegram and web chat, record orders and bookings, and send invoices and receipts.',
    points: ['Answers from your own price list and services', 'Takes bookings and orders', 'You pay per booking or order, with a monthly cap'],
  },
  {
    path: '/how-it-works',
    nav: 'How it works',
    title: 'How Shwari turns a chat message into a sale | Shwari Agents',
    desc: 'See how one inbox for WhatsApp, Instagram, Messenger, Telegram and web chat takes a customer from first message to booking, order and receipt.',
    h1: 'From the first message to a receipt.',
    intro: 'Customers write wherever they already are. Every conversation lands in one inbox, and an agent takes it from the question to the booking or order.',
    points: ['Five channels, one inbox', 'Take over any conversation yourself', 'Every customer shows on your leads board'],
  },
  {
    path: '/getting-paid',
    nav: 'Getting paid',
    title: 'Get paid by M-Pesa or card, with invoices and receipts | Shwari Agents',
    desc: 'Customers pay into your own Paystack account by M-Pesa or card, or you verify a payment yourself. Invoices and receipts are sent as PDFs on your letterhead.',
    h1: 'Your customers pay you directly.',
    intro: 'Connect your own Paystack account and customers pay you by M-Pesa or card. Without it, they pay the way they do today and you confirm it. An agent never marks a payment verified.',
    points: ['Money goes straight to your account', 'Invoices and receipts on your letterhead', 'Payment links on your booking page and in chats'],
  },
  {
    path: '/ai-team',
    nav: 'The team',
    title: 'Six AI agents for sales, bookings, support and orders | Shwari Agents',
    desc: 'Meet the team: Shwari the manager, Sales, Support, Bookings, Orders and Payments, and Marketing. Each has one job and rules it follows.',
    h1: 'Six agents, each with one job.',
    intro: 'Shwari works with you, four departments answer your customers, and Marketing keeps you posting.',
    points: ['Sells only what is in your catalogue', 'Brings in a person when needed', 'Run the business by saying what you want'],
  },
  {
    path: '/social-media',
    nav: 'Marketing',
    title: 'Schedule Instagram and Facebook posts you approve | Shwari Agents',
    desc: 'Upload your own photos and videos. The Marketing agent plans the week for Instagram and your Facebook Page and publishes what you approve.',
    h1: 'Your own photos, a week approved at a time.',
    intro: 'The Marketing agent lays out the next seven days from your own content library. Nothing is published unapproved.',
    points: ['Your photos and videos only', 'Approve the week or each post', 'Pause everything at once'],
  },
  {
    path: '/your-staff',
    nav: 'Your staff',
    title: 'Team access, alerts and a phone dashboard | Shwari Agents',
    desc: 'Invite staff with the access their job needs, get alerts on WhatsApp and Telegram, and run your business from your phone.',
    h1: 'Your staff, your alerts, your phone.',
    intro: 'Give each person the access their job needs, hear at once when something needs you, and use the whole dashboard on a phone.',
    points: ['Owner, manager, staff and viewer roles', 'Alerts to WhatsApp and Telegram', 'Works in your phone browser'],
  },
  {
    path: '/pricing',
    nav: 'Pricing',
    title: 'Pricing: pay per booking or order | Shwari Agents',
    desc: 'No subscription needed. Pay a small fee for each booking or order Shwari takes, from KES 150, with a monthly cap. Optional ad videos.',
    h1: 'Pay when Shwari brings you a booking or order.',
    intro: 'There is no monthly subscription. You add credit in advance and each booking or order Shwari takes uses a small fee.',
    points: ['Salons, spas and shops: KES 150 each', 'Never more than KES 15,000 in fees a month', 'Bookings your staff type in are free'],
  },
];

export const publicPage = (pathname: string): PublicPage | null =>
  PUBLIC_PAGES.find((p) => p.path === (pathname.replace(/\/+$/, '') || '/')) ?? null;
