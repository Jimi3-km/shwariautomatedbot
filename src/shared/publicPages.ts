/**
 * The public pages: one address each, with their own title, description and
 * heading. Read by the app and by scripts/prerender.mjs, so search engines see
 * the same words as people.
 */
/**
 * The free test preview.
 *
 * NVIDIA's trial terms, which the AI model runs under, allow testing and
 * evaluation only and no personal data. While FREE_BETA is true nothing is
 * charged, pricing is hidden and people are told to use made-up details.
 * Set it to false once the model is on a paid plan, and pricing comes back.
 */
export const FREE_BETA: boolean = true;

export const BOOK_CALL_URL = 'https://shwari.tryavora.space';

export const TEST_DATA_NOTICE =
  'Free beta. Use made-up names, numbers and orders only: the AI provider may record messages and use them to improve its models.';

/** One public page. */
export interface PublicPage {
  path: string;
  nav: string;
  title: string;
  desc: string;
  h1: string;
  intro: string;
  points: string[];
}

const ALL_PAGES: PublicPage[] = [
  {
    path: '/',
    nav: 'Home',
    title: 'Shwari Agents: AI team for bookings, orders and customer chats',
    desc: 'Approved by Meta for WhatsApp, Instagram and Facebook. AI agents answer your customers on WhatsApp, Instagram, Messenger, Telegram and web chat, take bookings and orders, and send invoices. ' + (FREE_BETA ? 'Free beta.' : 'Pay per booking.'),
    h1: 'An AI team that answers your customers, takes the order and gets you paid.',
    intro: 'Shwari Agents is six AI agents working from your own catalogue. They answer on WhatsApp, Instagram, Messenger, Telegram and web chat, record orders and bookings, and send invoices and receipts. Shwari is approved by Meta for WhatsApp, Instagram and Facebook.',
    points: ['Answers from your own price list and services', 'Takes bookings and orders', FREE_BETA ? 'Free beta, first month free when paid plans open' : 'You pay per booking or order, with a monthly cap'],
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
    desc: 'Customers pay online by M-Pesa or card and the money goes to your M-Pesa or bank. Invoices and receipts are sent as PDFs on your letterhead.',
    h1: 'Your customers pay you directly.',
    intro: 'Enter your M-Pesa or bank details once and customers can pay you online by M-Pesa or card. Without it, they pay the way they do today and you confirm it. An agent never marks a payment verified.',
    points: ['Paid out to your M-Pesa or bank', 'Invoices and receipts on your letterhead', 'Payment links on your booking page and in chats'],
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

/** Pricing is kept, and hidden while everything is free. */
export const PUBLIC_PAGES: PublicPage[] = ALL_PAGES.filter((p) => !(FREE_BETA && p.path === '/pricing'));

export const publicPage = (pathname: string): PublicPage | null =>
  PUBLIC_PAGES.find((p) => p.path === (pathname.replace(/\/+$/, '') || '/')) ?? null;
