import React from 'react';
import {
  Instagram, CalendarCheck, Receipt, Wallet, ShieldCheck,
  Sparkles, ShoppingBag, LifeBuoy, CalendarDays, Megaphone, Bell, ThumbsUp, Image as ImageIcon,
  Users, PlusCircle, Gauge,
} from 'lucide-react';

/**
 * The illustration in each public page's hero: a phone showing what happens,
 * with cards around it. Drawn in code with demo values, so it follows the theme
 * and stays sharp. The real screens are further down the page.
 */

type Icon = React.ComponentType<{ size?: number }>;
type Tone = 'accent' | 'ok' | 'warn' | 'info';
type Card = [Icon, string, string, Tone];
/** 'in' is the customer, 'out' is the agent. */
type Line = ['in' | 'out', string];

interface Scene { label: string; who: string; status: string; lines?: Line[]; tiles?: boolean; cards: Card[] }

const SCENES: Record<string, Scene> = {
  '/how-it-works': {
    label: 'A customer asks for a slot, the agent books it, and a receipt follows',
    who: 'Jane Wanjiru', status: 'WhatsApp · agent replying',
    lines: [['in', 'Do you have a slot on Saturday?'], ['out', 'Yes, 10:00 or 14:00. Which suits you?'], ['in', '10:00 please'], ['out', 'Booked. Your confirmation is on its way.']],
    cards: [
      [CalendarCheck, 'Booking recorded', 'Saturday, 10:00', 'accent'],
      [Instagram, 'Also on Instagram', 'Same inbox', 'info'],
      [Receipt, 'Receipt sent', 'PDF on your letterhead', 'ok'],
    ],
  },
  '/whatsapp-automation': {
    label: 'A customer orders on WhatsApp, the agent records the order and sends an invoice',
    who: 'Peter Kamau', status: 'WhatsApp · agent replying',
    lines: [['in', 'How much is the large frame?'], ['out', 'KES 2,500. Would you like one?'], ['in', 'Yes, two please'], ['out', 'Order recorded. Here is your invoice.']],
    cards: [
      [ShoppingBag, 'Order recorded', 'Two items', 'accent'],
      [Receipt, 'Invoice sent', 'PDF in the chat', 'info'],
      [Users, 'Take over', 'You or your staff, any time', 'ok'],
    ],
  },
  '/whatsapp-chatbot-kenya': {
    label: 'A customer writes in Swahili and the agent books a slot in Swahili',
    who: 'Jane Wanjiru', status: 'WhatsApp · agent replying',
    lines: [['in', 'Habari, mna nafasi Jumamosi?'], ['out', 'Ndiyo, saa 4 asubuhi au saa 8 mchana. Ipi inakufaa?'], ['in', 'Saa 4 asubuhi'], ['out', 'Sawa, nimekuwekea Jumamosi saa 4 asubuhi.']],
    cards: [
      [CalendarCheck, 'Booking recorded', 'Saturday, 10:00', 'accent'],
      [Wallet, 'M-Pesa or card', 'By payment link', 'ok'],
      [Receipt, 'Receipt sent', 'PDF on your letterhead', 'info'],
    ],
  },
  '/getting-paid': {
    label: 'A customer pays the business directly and gets a receipt',
    who: 'Amani Home Studio', status: 'Payment request',
    lines: [['out', 'Your total is KES 3,500.'], ['out', 'Pay by M-Pesa or card with this link.'], ['in', 'Done'], ['out', 'Payment confirmed. Here is your receipt.']],
    cards: [
      [Wallet, 'KES 3,500', 'To your own account', 'ok'],
      [ShieldCheck, 'Confirmed', 'By Paystack, or by you', 'accent'],
      [Receipt, 'Receipt.pdf', 'Chat and email', 'info'],
    ],
  },
  '/social-media': {
    label: 'A week of posts waiting for approval',
    who: 'This week', status: 'Instagram and Facebook',
    tiles: true,
    cards: [
      [ImageIcon, 'Your own photos', 'Nothing generated', 'info'],
      [ThumbsUp, 'Approve week', 'You decide', 'accent'],
      [CalendarDays, 'Mon · Wed · Fri', '18:00', 'ok'],
    ],
  },
  '/your-staff': {
    label: 'Alerts arriving on a phone',
    who: 'Alerts', status: 'On your phone',
    lines: [['out', 'New order ORD-00042'], ['out', 'A payment is waiting for your check'], ['out', 'A customer asked for a person'], ['in', 'On it']],
    cards: [
      [Bell, 'You hear at once', 'WhatsApp and Telegram', 'warn'],
      [Users, 'Staff access', 'Four roles', 'accent'],
      [ShieldCheck, 'Recorded by name', 'Who verified what', 'ok'],
    ],
  },
  '/pricing': {
    label: 'Credit is used only when Shwari takes a booking or order',
    who: 'Billing', status: 'Pay per booking or order',
    lines: [['in', 'Add KES 3,000 credit'], ['out', 'Credit added.'], ['out', 'Booking taken. Fee KES 150.'], ['out', 'Staff bookings are free.']],
    cards: [
      [PlusCircle, 'No subscription', 'Top up when you like', 'accent'],
      [CalendarCheck, 'KES 150', 'Per booking, salons and shops', 'ok'],
      [Gauge, 'Monthly cap', 'KES 15,000', 'info'],
    ],
  },
};

const AGENTS: [Icon, string][] = [
  [ShoppingBag, 'Sales'], [LifeBuoy, 'Support'], [CalendarDays, 'Bookings'], [Receipt, 'Orders'], [Megaphone, 'Marketing'],
];

function FloatCard({ card, className }: { card: Card; className: string }) {
  const [I, title, note, tone] = card;
  return (
    <div className={`lp-float lp-tone-${tone} ${className}`}>
      <span><I size={16} /></span>
      <div><strong>{title}</strong><em>{note}</em></div>
    </div>
  );
}

/** Shwari in the middle, the five other agents around it. */
function Team() {
  const points = AGENTS.map((_, i) => {
    const a = (-90 + i * 72) * (Math.PI / 180);
    return [50 + 38 * Math.cos(a), 50 + 38 * Math.sin(a)];
  });
  return (
    <div className="lp-art lp-orbit" role="img" aria-label="Shwari directing the Sales, Support, Bookings, Orders and Marketing agents">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="38" />
        {points.map(([x, y], i) => <line key={i} x1="50" y1="50" x2={x} y2={y} />)}
      </svg>
      <div className="lp-hub"><Sparkles size={26} /><strong>Shwari</strong></div>
      {AGENTS.map(([I, name], i) => (
        <div key={name} className={`lp-node lp-delay-${i % 3}`} style={{ left: `${points[i][0]}%`, top: `${points[i][1]}%` }}>
          <span><I size={20} /></span><strong>{name}</strong>
        </div>
      ))}
    </div>
  );
}

export function HeroArt({ path }: { path: string }) {
  if (path === '/ai-team') return <Team />;
  const s = SCENES[path];
  if (!s) return null;
  return (
    <div className="lp-art" role="img" aria-label={s.label}>
      <div className="lp-device">
        <div className="lp-device-head">
          <span>{s.who.slice(0, 1)}</span>
          <div><strong>{s.who}</strong><em>{s.status}</em></div>
        </div>
        {s.tiles ? (
          <div className="lp-device-tiles">
            {['Mon', 'Wed', 'Fri', 'Sun'].map((d, i) => (
              <div key={d} className={`lp-tile lp-tile-${i}`}><ImageIcon size={22} /><em>{d}</em></div>
            ))}
          </div>
        ) : (
          <div className="lp-device-chat">
            {s.lines!.map(([side, text], i) => <p key={text} className={`lp-bubble lp-${side} lp-pop-${i}`}>{text}</p>)}
          </div>
        )}
      </div>
      {s.cards.map((c, i) => <FloatCard key={c[1]} card={c} className={`lp-pos-${i} lp-delay-${i}`} />)}
    </div>
  );
}
