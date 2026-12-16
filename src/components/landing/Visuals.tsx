import React from 'react';
import {
  MessageCircle, Inbox, Bot, CalendarCheck, Receipt, Wallet, ShieldCheck, Sparkles, Users,
  Image as ImageIcon, CalendarDays, ThumbsUp, Send, Bell, Smartphone, PlusCircle, Gauge,
} from 'lucide-react';

/**
 * The illustration beside each public page's heading, and the walk through the
 * product's screens below it. Screens are real captures with demo values; see
 * the masking rules in `.claude/skills/shwari-marketing/SKILL.md`.
 */

type Step = [React.ComponentType<{ size?: number }>, string, string];

const FLOWS: Record<string, { label: string; steps: Step[] }> = {
  '/how-it-works': { label: 'How a sale moves', steps: [
    [MessageCircle, 'A customer writes', 'WhatsApp, Instagram, Messenger, Telegram or web chat'],
    [Inbox, 'It lands in one inbox', 'Marked with its channel and lead stage'],
    [Bot, 'An agent answers', 'From your own services and prices'],
    [CalendarCheck, 'Booking or order', 'Recorded, with a reference'],
    [Receipt, 'Invoice and receipt', 'Sent as PDFs on your letterhead'],
  ] },
  '/getting-paid': { label: 'How money reaches you', steps: [
    [Receipt, 'The customer gets the amount', 'On your booking page, invoice or chat'],
    [Wallet, 'They pay you directly', 'Into your Paystack account, till or paybill'],
    [ShieldCheck, 'The payment is confirmed', 'By Paystack online, otherwise by you'],
    [Send, 'The receipt goes out', 'In the chat and by email'],
  ] },
  '/ai-team': { label: 'Who does what', steps: [
    [Users, 'You', 'Say what you want in plain words'],
    [Sparkles, 'Shwari', 'Sets it up and directs the team'],
    [Bot, 'Sales, Support, Bookings, Orders', 'Answer your customers'],
    [CalendarDays, 'Marketing', 'Plans and publishes your approved posts'],
  ] },
  '/social-media': { label: 'A week of posts', steps: [
    [ImageIcon, 'Your photos and videos', 'Nothing is generated'],
    [CalendarDays, 'Seven days planned', 'On the days and times you chose'],
    [ThumbsUp, 'You approve', 'The week, or each post'],
    [Send, 'Published', 'Instagram and your Facebook Page'],
  ] },
  '/your-staff': { label: 'When something needs you', steps: [
    [CalendarCheck, 'Something happens', 'An order, a payment to check, a customer asking for a person'],
    [Bell, 'You are alerted', 'In the dashboard, on WhatsApp or Telegram'],
    [Smartphone, 'Anyone with access acts', 'From a computer or a phone'],
  ] },
  '/pricing': { label: 'How you are charged', steps: [
    [PlusCircle, 'Add credit', 'Pay on Paystack by M-Pesa or card'],
    [CalendarCheck, 'Shwari takes a booking or order', 'Ones your staff type in are free'],
    [Wallet, 'A small fee comes off', 'Only after the owner has agreed'],
    [Gauge, 'Capped every month', 'Fees stop at the monthly limit'],
  ] },
};

export function Flow({ path }: { path: string }) {
  const flow = FLOWS[path];
  if (!flow) return null;
  return (
    <figure className="lp-flow">
      <figcaption>{flow.label}</figcaption>
      <ol>
        {flow.steps.map(([I, title, note]) => (
          <li key={title}>
            <span aria-hidden="true"><I size={18} /></span>
            <div><strong>{title}</strong><p>{note}</p></div>
          </li>
        ))}
      </ol>
    </figure>
  );
}

interface Screen { img: string; h?: number; title: string; text: string; alt: string }

export const SCREENS: Record<string, Screen[]> = {
  '/how-it-works': [
    { img: 'integrations', title: 'Connect your channels', text: 'Add Telegram, WhatsApp Business, Instagram, your Facebook Page and web chat. Each shows whether it is connected.', alt: 'Integrations page with Telegram, WhatsApp Business and Instagram connected' },
    { img: 'inbox', title: 'Read every conversation in one inbox', text: 'See which agent is handling it and press Take over to answer yourself.', alt: 'Inbox with a list of conversations and a web chat where an agent books a Saturday slot' },
    { img: 'leads', title: 'Follow each customer to a sale', text: 'The leads board moves from New to Won, with the channel and an interest score on every card.', alt: 'Leads board with columns for Contacted, Interested, Quoted and Payment claimed' },
    { img: 'services', title: 'Tell the agents what you sell', text: 'Agents quote and book only from your services and products. They do not invent prices.', alt: 'Services page listing services with prices and whether they can be booked directly' },
    { img: 'booking-builder', title: 'Build your booking website', text: 'Set your headline, colours and booking style and watch the preview change.', alt: 'Booking website builder with the editor beside a live preview' },
    { img: 'booking-page', title: 'Give customers one link', text: 'Your own page where they see what you offer, book and chat.', alt: 'A published booking page with a headline and a Book a setup call button' },
    { img: 'orders', title: 'Track orders', text: 'Every order has a reference, an amount, a payment state and a status you can change.', alt: 'Orders table with two pending orders' },
    { img: 'analytics', title: 'See what is working', text: 'Conversations, leads, orders and verified revenue over 7, 30 or 90 days.', alt: 'Analytics page with totals and charts' },
  ],
  '/getting-paid': [
    { img: 'payment-setup', title: 'Connect your own account', text: 'Paste your Paystack key and customers pay you by M-Pesa or card. You can also list a till or paybill number.', alt: 'Settings, Payments: connect Paystack and list payment details' },
    { img: 'invoices', h: 460, title: 'Send invoices and watch what is owed', text: 'Awaiting payment, overdue and paid this month sit at the top of the list.', alt: 'Invoices page with totals and one paid invoice' },
  ],
  '/ai-team': [
    { img: 'agents', title: 'Open any agent', text: 'Read what it handles and what it can do, switch it on or off and add your own instructions.', alt: 'Your AI team page with Shwari expanded to show what it handles' },
  ],
  '/social-media': [
    { img: 'marketing', title: 'Check the week before it goes out', text: 'Each post shows its picture, caption, time and channel, with Edit and Cancel.', alt: 'Marketing calendar with approved posts for Instagram and Facebook across the week' },
  ],
  '/your-staff': [
    { img: 'overview', title: 'Start with what needs you', text: 'Conversations, how many the agents handled, leads and verified revenue on one screen.', alt: 'Overview page with conversation, AI, lead and sales figures' },
    { img: 'notifications', h: 550, title: 'Choose where alerts go', text: 'The dashboard bell, WhatsApp numbers you add and a Telegram bot of your own.', alt: 'Settings, Notifications' },
    { img: 'team', title: 'Invite your staff', text: 'Owner, Manager, Staff and Viewer roles, each with a plain list of what it can do.', alt: 'Settings, Team: invite by email with a role' },
  ],
  '/pricing': [
    { img: 'billing', title: 'Your balance, in Settings', text: 'See your credit, the fee per booking and the monthly cap, and add credit when you like. Nothing is charged until the owner agrees.', alt: 'Settings, Billing: credit balance, what credit is for and add credit' },
  ],
};

export function ScreenTour({ path }: { path: string }) {
  const screens = SCREENS[path];
  if (!screens) return null;
  return (
    <section className="lp-section">
      <div className="lp-w">
        <h2 className="lp-h2">Inside the dashboard</h2>
        <p className="lp-desc">Real screens. Customer names, numbers and messages are replaced with demo values. Select a screen to see it full size.</p>
        <ol className="lp-tour">
          {screens.map((s) => (
            <li key={s.img}>
              <div><h3 className="lp-h3">{s.title}</h3><p className="lp-p">{s.text}</p></div>
              <a className="lp-frame" href={`/landing/app/${s.img}.webp`} target="_blank" rel="noopener noreferrer">
                <img src={`/landing/app/${s.img}.webp`} alt={s.alt} width={1356} height={s.h ?? 638} loading="lazy" decoding="async" />
              </a>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
