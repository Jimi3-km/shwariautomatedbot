---
name: shwari-agency-offer
description: Prospect businesses that already run ads and draft a personalised email offering ad videos plus Shwari as one package. Use when the user says "find agency leads", "run the Shwari outreach", "draft pitches" or "who should I pitch Shwari to".
---

# Shwari agency offer: ads that get answered

Read `.claude/skills/shwari-marketing/SKILL.md` first. Its "Never claim" list applies to every email, video and call.

## The offer

**One line:** 4 ad videos a month and an AI team that answers the people who reply, for KES 15,000. You pay after you approve your first video.

**Why:** the business already pays for attention. A reply that waits hours wastes it. Do not say they are losing sales unless you have seen it; ask.

### The package: KES 15,000 a month
- 4 short ad videos every month (15 s, voiced, captioned, sized for reels and status)
- Shwari set up on their price list: WhatsApp, Instagram, Messenger, Telegram, web chat
- Their own booking page
- Setup: KES 0
- A short monthly report from the dashboard

### Why saying yes is safe
1. **See it first.** A 15 s sample is made for every lead that passes the gates and is linked in the first email.
2. **Pay after you approve.** The first KES 15,000 is due when they approve their first full video. Channels go live on payment.
3. **Delivery promise.** Fewer than 4 videos in a month, and that month is free. (The month counts from the day they send their price list and photos.)
4. **No contract.** Cancel any month. They keep every video they paid for.
5. **Changes included.** One round of edits per video.

### Founding price
KES 15,000 stays fixed for 12 months for the first 10 clients. Keep a count in `outreach/leads.csv` and remove this line when 10 have signed. Never invent other scarcity or deadlines.

### If they still say no
Offer Shwari without videos: KES 5,000 a month, setup KES 0.

### Always say before they sign
- Ad spend and Meta's WhatsApp fees are paid by them, directly to Meta. Since 1 Oct 2026 each number gets 1,000 free service messages a month, then pays per message.
- Ad management is not included. No promised leads, sales or response times.
- A person confirms every payment. WhatsApp, Instagram and Messenger need Meta approval.
- "Free website" means the booking page at `ai.tryavora.space/b/<name>`. Use "free" only if the user confirms it is free on every plan.

Do not put the price in the first email.

**US and UK:** use `GLOBAL.md` for price, market and legal rules.

## ICP and scoring (v2: buyers of motion and AI ads)

Pivot: sell to businesses that already pay for video ads and buy creative often, because a better ad is an easy yes for them. Shwari answering their messages is the second line of the pitch, not the first.

Who, in order: online stores and DTC brands (fashion, beauty and skincare products, jewellery, home, gifts, food and drink); online coaches, course makers and training schools; app and software startups; real estate developers and agents; travel and tour operators; salons, spas and clinics only when they run several video ads. Markets: Kenya, US, UK, and other English-speaking markets.

Look for a business with a website or store, a published email and a founder or marketing contact, that runs several ads and refreshes them.

Score 1 point each (max 6):
1. 3 or more ads live now.
2. New ads started in the last 30 days (they keep spending).
3. The ads are video, carousel or UGC-style (they already buy creative).
4. The creative looks static, stock or low effort (our upgrade is obvious).
5. Website or store with a published business email.
6. Founder, owner or marketing lead can be named.

A = 5-6, B = 4 (pitch if time), below 4 = skip. Skip: large brands and chains with in-house studios, gambling, lending, adult, politics, medical or weight-loss claims, crypto, and anything needing automatic payment matching.

Pitch order for brands: the sample motion ad first, then "four like it every month", then Shwari answering DMs and comments from your catalogue. Never claim the video will lift sales. Shwari does not reserve stock or track delivery: say so if asked.

Use email variant B (see Email) for online brands.

## Workflow

Follow `SOP.md` in this folder: four agents (scout, researcher, ad-maker, packager), file handoffs, one approval before anything is sent. `outreach/` is gitignored; `leads.csv` columns:
`business,slug,website,category,city,ad_source,ad_seen,ad_date,contact_name,email,email_source,score,status,sent_date,followups,notes`

## Email

Every first email carries the whole offer: the sample video, four videos a month, and Shwari (ai.tryavora.space) with its two selling points: **a free website page for the business** and **AI agents that do the work** (answer customers, take orders and bookings, send invoices). A person confirms every payment. WhatsApp needs Meta approval. No price in a first email. The email must say the videos are made to the client's liking (they can ask for changes to the product, wording, voice or look before they pay); promise no unlimited revisions. Plain text, under 150 words, one attached sample (or one link), opt-out line.

**Variant A, local services** (ad seen live):
Subject: your <offer> ad

> Hi <name or "there">,
>
> I saw your ad for <specific offer> on <platform> on <date>. It asks people to <action>. Who answers those messages after hours?
>
> I made a 15-second sample for <business>, attached. Want four like it every month? You pay only after you approve your first full video. The videos are made to your liking: tell me the product, wording, voice or look you would change and I will adjust it before you pay.
>
> Every package also includes Shwari (ai.tryavora.space): a free website page for your business, plus AI agents that do the work. They answer customers on Instagram, Messenger, web chat and WhatsApp (once Meta approves your account), take bookings and send invoices. You confirm every payment yourself.
>
> <sender>, Shwari, <phone>
> <postal address (US: required)>
> Reply "no" and I will not email again.

**Variant B, online brands** (store read from their own site; never claim they run ads):
Subject: a 15-second motion ad for <business>

> Hi there,
>
> I came across <business> and <product> (<price>) on your site. I made a 15-second motion ad for it, attached.
>
> Want four like it every month? You pay only after you approve your first full video. The videos are made to your liking: tell me the product, wording, voice or look you would change and I will adjust it before you pay.
>
> Every package also includes Shwari (ai.tryavora.space): a free website page for your business, plus AI agents that do the work. They answer customers on Instagram, Messenger, web chat and WhatsApp (once Meta approves your account), take orders and bookings, and send invoices. You confirm every payment yourself.
>
> <sender>, Shwari
> <postal address (US: required)>
> Reply "no" and I will not email again.

**Follow-up 1** (3 to 4 days later, same thread, never "Re:" faked): one new useful idea for their ad or page, then: "Shwari at ai.tryavora.space gives you a free website page and agents that answer your messages and send invoices. I can set it up with you in about 20 minutes. The videos are made to your liking: they can ask for changes before paying." **Follow-up 2** (a week later): close politely, offer to send the second sample. Never fake urgency.

## Closing and onboarding

A yes is not a close until the client is live on Shwari. When someone says yes:
1. Send the first full video within the delivery promise, and agree the monthly price in writing (Kenya KES 15,000, US USD 299, UK GBP 229; founding price rule above).
2. **Onboard on Shwari at https://ai.tryavora.space** (the official address; never another domain): the client signs up with their own email, then talks to Shwari, the manager agent, to set up the business from plain language. Add the catalogue (products or services with prices), turn on the agents, connect channels (Instagram, Facebook Page, Telegram and web chat now; WhatsApp after Meta approves), set the invoice letterhead, and invite their team.
3. Their free website page goes live at ai.tryavora.space/b/<their-name>: check it with them and link it from their ads and bio.
4. Tell them plainly: a new business is reviewed before its agents answer customers; a person on their side confirms every payment.
5. Book a 15-minute check after one week.
Log it in shwaricloser: event `won`, then `onboard` when sign-up starts (stage Onboarding), then `live` when their agents are answering (stage Live on Shwari).

## Data rules (Kenya)

- The Data Protection Act 2019, its 2021 General Regulations (opt-out, reg. 17) and KICA consumer protection rules apply to marketing. Sources disagree on consent for B2B email: tell the user to confirm with a lawyer before scaling past small hand-picked batches.
- Always identify the sender, honour "no" the same day, and be able to say where an address came from.
- A sample video using their name or material goes only to them. Never publish it or use it as a case study without written permission.

## Measure

Per batch: sent, bounced, replied, positive, calls, pilots. After 30 sends change one thing at a time: category, subject, or offer.
