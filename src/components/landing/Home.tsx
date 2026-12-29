import React from 'react';
import { BadgeCheck } from 'lucide-react';
import { BOOK_CALL_URL, FREE_BETA, HOME_FAQ, TEST_DATA_NOTICE, publicPage } from '../../shared/publicPages';
import { FaqList } from './Sections';

/**
 * The home page, from the hero to the closing call. Every picture is a real
 * screen or a document the product drew, with demo values.
 */

const STEPS = [
  ['A customer writes', 'It lands in one inbox, marked with its channel. You can take over at any time.'],
  ['An agent answers', 'From your own services and prices, then records the booking or order.'],
  ['The payment is confirmed', 'By Paystack when they pay online, otherwise by you. Then the receipt goes out.'],
];

const AGENTS = [
  ['Shwari', 'Runs the business with you and directs the team.'],
  ['Sales', 'Answers product and price questions and closes orders.'],
  ['Support', 'Handles problems and brings in a person when needed.'],
  ['Bookings', 'Looks after the diary: books, moves and confirms appointments.'],
  ['Orders & Payments', 'Tracks orders and records payment claims for you to verify.'],
  ['Marketing', 'Plans the week’s posts and publishes the ones you approve.'],
];

export function Home({ onStart }: { onStart: () => void }) {
  return (
    <>
      <section className="lp-w lp-home-hero">
        <p className="lp-approved"><BadgeCheck size={20} aria-hidden="true" /> Approved by Meta for WhatsApp, Instagram and Facebook</p>
        <div className="lp-home-head">
          <h1 className="lp-h1">{publicPage('/')!.h1}</h1>
          <div className="lp-home-intro">
            <p className="lp-sub">
              Six agents work from your own catalogue, on WhatsApp, Instagram, Messenger, Telegram and
              your website. Customers pay you directly.
            </p>
            <div className="lp-hero-actions">
              <button type="button" onClick={onStart} className="lp-primary-btn lp-lg">Start Free</button>
              <a href="/how-it-works" className="lp-outline-btn lp-lg">See how a sale happens</a>
            </div>
            {FREE_BETA && <p className="lp-small">Free beta. Use made-up names, numbers and orders for now.</p>}
          </div>
        </div>
        <figure className="lp-home-screen">
          <div className="lp-chat-crop">
            <img
              src="/landing/app/inbox.webp" width={1356} height={638} decoding="async"
              alt="The Shwari inbox: an agent answers a customer asking for a Saturday slot, gives the price and books 10:00"
            />
          </div>
          <figcaption className="lp-caption">The inbox, as it looks in the dashboard. Names and numbers are replaced with demo values.</figcaption>
        </figure>
      </section>

      <section className="lp-w lp-home-block">
        <h2 className="lp-title">From a message to money in your account</h2>
        <ol className="lp-steps-row">
          {STEPS.map(([title, text], i) => (
            <li key={title}><span aria-hidden="true">{i + 1}</span><h3 className="lp-h3">{title}</h3><p>{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="lp-w lp-home-block lp-home-paid">
        <div>
          <h2 className="lp-title">An agent never says you have been paid</h2>
          <p className="lp-lead">A customer’s “done” is only a claim until Paystack confirms it or you check it yourself.</p>
          <div className="lp-shot">
            <img src="/landing/payments.webp" width={1048} height={330} loading="lazy" decoding="async"
              alt="The Payments page: a verified payment of KES 22,000 with a Receipt button" />
          </div>
        </div>
        <figure>
          <img src="/landing/receipt.webp" width={720} height={748} loading="lazy" decoding="async"
            alt="A sample receipt on a business letterhead, marked paid, totalling KES 22,000" />
          <figcaption className="lp-caption">A receipt drawn by the product itself, with demo data.</figcaption>
        </figure>
      </section>

      <section className="lp-w lp-home-block lp-home-team">
        <div>
          <h2 className="lp-title">Six agents, each with one job</h2>
          <p className="lp-lead">You talk to Shwari, the manager, in plain language. The others look after your customers and your posts.</p>
        </div>
        <dl>
          {AGENTS.map(([name, does]) => (
            <div key={name}><dt>{name}</dt><dd>{does}</dd></div>
          ))}
        </dl>
      </section>

      <section className="lp-w lp-home-block lp-home-posts">
        <div className="lp-shot">
          <img src="/landing/app/marketing.webp" width={1356} height={638} loading="lazy" decoding="async"
            alt="The Marketing calendar with approved posts for Instagram and Facebook across the week" />
        </div>
        <div>
          <h2 className="lp-title">Your own photos, posted when you say so</h2>
          <p className="lp-lead">Nothing is generated and nothing goes out unapproved.</p>
          <a href="/social-media">How posting works</a>
          <a href="/your-staff">Staff roles, alerts and your phone</a>
        </div>
      </section>

      <section className="lp-w lp-home-block lp-home-team">
        <div>
          <h2 className="lp-title">WhatsApp automation that knows when to stop</h2>
        </div>
        <div className="lp-home-text">
          <p>
            Most WhatsApp chatbots send menus and fixed replies. Shwari’s agents read what the customer wrote, look it
            up in your catalogue and diary, and record the booking or order. When someone is upset, wants a refund or
            asks for a person, you or your staff take over.
          </p>
          <p>
            They are set to reply in the customer’s own language, including Swahili, and customers can pay online by
            M-Pesa or card.
          </p>
          <a href="/whatsapp-automation">WhatsApp automation for small businesses</a>
          <a href="/whatsapp-chatbot-kenya">WhatsApp chatbot for Kenyan businesses</a>
        </div>
      </section>

      <FaqList faq={HOME_FAQ} title="Common questions" />

      <section className="lp-w lp-home-end">
        <div className="lp-home-end-box">
          <div>
            <h2 className="lp-title">Approved by Meta. Open to your business.</h2>
            <p>
              Create an account and connect WhatsApp, Instagram and Facebook through Meta’s own sign-in. No tester
              invitation needed.
              {FREE_BETA && ` ${TEST_DATA_NOTICE}`}
            </p>
            {FREE_BETA && (
              <p className="lp-small">
                Your first month is free when paid plans open. <a href={BOOK_CALL_URL}>Book a free setup call</a>.
              </p>
            )}
          </div>
          <button type="button" onClick={onStart} className="lp-primary-btn lp-lg">Start Free</button>
        </div>
      </section>
    </>
  );
}
