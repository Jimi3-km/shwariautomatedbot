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
 * Take the /pricing redirect out of vercel.json in the same change.
 */
export const FREE_BETA: boolean = true;

/** The day the public pages last changed, for the sitemap. Move it when their words change. */
export const PAGES_UPDATED = '2026-12-29';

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
  /** Linked from the footer and other pages, not from the top menu. */
  footerOnly?: boolean;
  sections?: { h2: string; text: string; items?: string[]; link?: [href: string, label: string] }[];
  faq?: Faq[];
}

export type Faq = [question: string, answer: string];

/** Shown on the home page and, with the rest, on /faq. */
export const HOME_FAQ: Faq[] = [
  ['What is Shwari Agents?', 'Shwari Agents is a team of six AI agents for small businesses. They answer customers on WhatsApp, Instagram, Messenger, Telegram and web chat from the business’s own catalogue, record bookings and orders, and send invoices and receipts.'],
  ['Is it a WhatsApp chatbot?', 'It does the job people want from a WhatsApp chatbot. Customers write in their own words, an agent answers from your services and prices, and you or your staff can take over any conversation.'],
  ['Do I need the WhatsApp Business API?', 'You do not have to set it up yourself. Sign in with Meta, approve access and your number is set up for you. Shwari is approved by Meta for WhatsApp, Instagram and Facebook.'],
  ['Can customers pay by M-Pesa?', 'Yes. Add your M-Pesa or bank details once and customers can pay online by M-Pesa or card. If they pay another way, you check that the money arrived before anything is marked paid.'],
  ['Which languages do the agents use?', 'They are set to reply in the language the customer writes in, including Swahili and a mix of Swahili and English.'],
  ['How much does it cost?', FREE_BETA
    ? 'Nothing during the free beta, and your first month is free when paid plans open. For now, use made-up names, numbers and orders only.'
    : 'You pay a small fee for each booking or order Shwari takes, with a monthly cap. There is no subscription.'],
];

const MORE_FAQ: Faq[] = [
  ['Can I take over from an agent?', 'Yes. Every conversation is in one inbox, marked with who is handling it. Take over and the agent stops replying to that customer.'],
  ['Can an agent invent a price?', 'Agents are held to your catalogue: they offer, quote, book and sell only what is in it.'],
  ['Does an agent confirm payments?', 'No. A customer saying they have paid is recorded as a claim. Paystack confirms online payments, and a person on your side verifies every other one.'],
  ['Can customers book without messaging?', 'Yes. Each business gets its own public booking page with its services, products and a web chat.'],
  ['Will Shwari post on my social media by itself?', 'It publishes only what you have approved, from photos and videos you upload.'],
  ['Is there an app to install?', 'No. The dashboard runs in your phone or computer browser.'],
];

const ALL_PAGES: PublicPage[] = [
  {
    path: '/',
    nav: 'Home',
    title: 'WhatsApp AI Agents for Bookings and Orders | Shwari Agents',
    desc: 'AI agents that answer customers on WhatsApp, Instagram and Facebook, take bookings and orders, and send invoices. Approved by Meta. ' + (FREE_BETA ? 'Free beta.' : 'Pay per booking.'),
    h1: 'AI agents that answer your WhatsApp, take the order and get you paid.',
    intro: 'Shwari Agents is six AI agents working from your own catalogue. They answer on WhatsApp, Instagram, Messenger, Telegram and web chat, record orders and bookings, and send invoices and receipts. Shwari is approved by Meta for WhatsApp, Instagram and Facebook.',
    points: ['Answers from your own price list and services', 'Takes bookings and orders', FREE_BETA ? 'Free beta, first month free when paid plans open' : 'You pay per booking or order, with a monthly cap'],
  },
  {
    path: '/how-it-works',
    nav: 'How it works',
    title: 'WhatsApp, Instagram, Facebook in One Inbox | Shwari Agents',
    desc: 'See how one inbox for WhatsApp, Instagram, Messenger, Telegram and web chat takes a customer from first message to booking, order and receipt.',
    h1: 'One inbox for WhatsApp, Instagram and Facebook, from first message to receipt.',
    intro: 'Customers write wherever they already are. Every conversation lands in one inbox, and an agent takes it from the question to the booking or order.',
    points: ['Five channels, one inbox', 'Take over any conversation yourself', 'Every customer shows on your leads board'],
  },
  {
    path: '/getting-paid',
    nav: 'Getting paid',
    title: 'M-Pesa and Card Payments with Invoices | Shwari Agents',
    desc: 'Customers pay online by M-Pesa or card and the money goes to your M-Pesa or bank. Invoices and receipts are sent as PDFs on your letterhead.',
    h1: 'M-Pesa and card payments, paid to you directly.',
    intro: 'Enter your M-Pesa or bank details once and customers can pay you online by M-Pesa or card. Without it, they pay the way they do today and you confirm it. An agent never marks a payment verified.',
    points: ['Paid out to your M-Pesa or bank', 'Invoices and receipts on your letterhead', 'Payment links on your booking page and in chats'],
  },
  {
    path: '/ai-team',
    nav: 'The team',
    title: 'AI Customer Service and Sales Agents | Shwari Agents',
    desc: 'Meet the team: Shwari the manager, Sales, Support, Bookings, Orders and Payments, and Marketing. Each has one job and rules it follows.',
    h1: 'AI agents for customer service, sales and bookings.',
    intro: 'Six agents, each with one job. Shwari works with you, four departments answer your customers, and Marketing keeps you posting.',
    points: ['Sells only what is in your catalogue', 'Brings in a person when needed', 'Run the business by saying what you want'],
  },
  {
    path: '/social-media',
    nav: 'Marketing',
    title: 'Social Media Automation You Approve | Shwari Agents',
    desc: 'Upload your own photos and videos. The Marketing agent plans the week for Instagram and your Facebook Page and publishes what you approve.',
    h1: 'Social media automation, with your photos and your approval.',
    intro: 'The Marketing agent lays out the next seven days from your own content library. Nothing is published unapproved.',
    points: ['Your photos and videos only', 'Approve the week or each post', 'Pause everything at once'],
  },
  {
    path: '/your-staff',
    nav: 'Your staff',
    title: 'Staff Roles, Alerts and Phone Dashboard | Shwari Agents',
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
  {
    path: '/whatsapp-automation',
    nav: 'WhatsApp automation',
    footerOnly: true,
    title: 'WhatsApp Automation for Small Business | Shwari Agents',
    desc: 'WhatsApp automation that answers from your own price list, takes the booking or order and sends the invoice. A person can take over any chat.',
    h1: 'WhatsApp automation that takes the booking, not just the message.',
    intro: 'WhatsApp automation means software replies to customers and does the follow-up work for you. Shwari answers from your own services and prices, records the booking or order, and sends the invoice in the same chat.',
    points: ['Answers questions in the customer’s own words', 'Records bookings, orders and leads', 'Hands over to you or your staff'],
    sections: [
      { h2: 'What you can automate on WhatsApp', text: 'These are the jobs that fill an owner’s day, and the agents do them inside the chat.', items: [
        'Price, service and availability questions, answered from your catalogue.',
        'Bookings: finding a free time, booking it, moving it and confirming it.',
        'Orders: what the customer wants, their name, phone and delivery location.',
        'Invoices and receipts, sent as PDFs on your letterhead.',
      ] },
      { h2: 'What stays with a person', text: 'Some things should not be left to software. Shwari brings in you or your staff for these.', items: [
        'Checking that money arrived, when a customer did not pay online.',
        'Refunds, disputes and upset customers.',
        'Anyone who asks to talk to a person.',
      ], link: ['/getting-paid', 'How payments are confirmed'] },
      { h2: 'WhatsApp chatbot or WhatsApp AI agent?', text: 'A menu chatbot follows buttons and fixed replies, so it stops when a customer types something it was not set up for. An AI agent reads the message, looks up your catalogue and diary, and does the task. Shwari is a team of AI agents, each with one job and rules it follows.', link: ['/ai-team', 'Meet the six agents'] },
      { h2: 'How to set up WhatsApp automation', text: 'You do not need to write code or apply for the WhatsApp Business API yourself.', items: [
        'Create an account and tell Shwari about your business in plain language.',
        'Check the services, products and prices it sets up.',
        'Sign in with Meta and approve access for your WhatsApp number.',
        'Watch the conversations in your inbox, and take over whenever you want.',
      ], link: ['/how-it-works', 'See a sale from message to receipt'] },
    ],
    faq: [
      ['Is Shwari approved by Meta?', 'Yes. Shwari is approved by Meta for WhatsApp, Instagram and Facebook, and you connect through Meta’s own sign-in.'],
      ['Does it work on Instagram and Messenger too?', 'Yes. WhatsApp, Instagram, Messenger, Telegram and web chat all arrive in the same inbox.'],
      ['Can I change what the agents say?', 'Yes. Open any agent to add your own instructions, or switch it off.'],
    ],
  },
  {
    path: '/whatsapp-chatbot-kenya',
    nav: 'WhatsApp chatbot Kenya',
    footerOnly: true,
    title: 'WhatsApp Chatbot in Kenya with M-Pesa | Shwari Agents',
    desc: 'A WhatsApp chatbot for Kenyan businesses. AI agents reply in English or Swahili, take bookings and orders, and customers pay by M-Pesa or card.',
    h1: 'A WhatsApp chatbot for Kenyan businesses paid by M-Pesa.',
    intro: 'Shwari Agents answers your WhatsApp customers in English, Swahili or a mix of both, takes the booking or order, and sends a payment link for M-Pesa or card. It is run from Nairobi.',
    points: ['Replies in the language the customer writes in', 'Customers pay by M-Pesa or card', 'Prices, invoices and receipts in shillings'],
    sections: [
      { h2: 'It answers the way your customers write', text: 'Customers mix English, Swahili and Sheng in one message. The agents are set to match them: Swahili gets Swahili, English gets English, and a mix gets a mix. Prices always come from your own catalogue.' },
      { h2: '“Nimetuma” is not a payment', text: 'Anyone can say they have sent the money. Shwari records it as a claim and asks you to check, so an order is never marked paid on a customer’s word.', items: [
        'Online payments by M-Pesa or card are confirmed by Paystack.',
        'The money is paid out to the M-Pesa or bank details you enter.',
        'For any other payment, you check your phone and press Verify. The receipt then goes out.',
      ], link: ['/getting-paid', 'How M-Pesa and card payments work'] },
      { h2: 'Who it suits', text: 'Shwari is for businesses that sell through chats and are often too busy to answer them.', items: [
        'Salons, barbers and spas that fill a diary.',
        'Shops that take orders on WhatsApp and Instagram.',
        'Studios, coaches and schools that book sessions.',
        'Cleaning, repair and other home services.',
      ] },
      { h2: 'WhatsApp, Instagram and Facebook together', text: 'Many customers see you on Instagram and then write on WhatsApp. Both land in one inbox, with Messenger, Telegram and the chat on your website.', link: ['/whatsapp-automation', 'What WhatsApp automation can do'] },
    ],
    faq: [
      ['How much does a WhatsApp chatbot cost in Kenya?', FREE_BETA
        ? 'Shwari is free during the beta, and your first month is free when paid plans open. For now, use made-up names, numbers and orders only.'
        : 'Shwari charges a small fee for each booking or order it takes, from KES 150 for salons and shops, with a monthly cap and no subscription.'],
      ['Does it connect to my M-Pesa till?', 'Not directly. Customers pay through a payment link by M-Pesa or card and the money goes to the M-Pesa or bank details you enter. If they pay your till as they do today, you verify the payment yourself.'],
      ['Is Shwari Agents the same as M-Shwari?', 'No. M-Shwari is a savings and loan service on M-Pesa. Shwari Agents is separate software that answers customers and takes bookings and orders for businesses.'],
    ],
  },
  {
    path: '/faq',
    nav: 'Questions',
    footerOnly: true,
    title: 'WhatsApp AI Agent Questions and Answers | Shwari Agents',
    desc: 'Answers about Shwari Agents: channels, WhatsApp setup, M-Pesa payments, languages, cost, and what the AI agents will and will not do.',
    h1: 'Questions about Shwari Agents.',
    intro: 'What the agents do, what they leave to you, and how to connect WhatsApp, Instagram and Facebook.',
    points: [],
    faq: [...HOME_FAQ, ...MORE_FAQ],
  },
];

/** Pricing is kept, and hidden while everything is free. */
export const PUBLIC_PAGES: PublicPage[] = ALL_PAGES.filter((p) => !(FREE_BETA && p.path === '/pricing'));

export const publicPage = (pathname: string): PublicPage | null =>
  PUBLIC_PAGES.find((p) => p.path === (pathname.replace(/\/+$/, '') || '/')) ?? null;
