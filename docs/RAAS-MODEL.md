# Shwari RaaS: we get paid for bookings and orders

Draft of 16 December 2026. **No buyer has seen these prices.** Every price and cost assumption here is a hypothesis to test.

## The model in one paragraph

The client pays a flat fee each time Shwari takes a booking or an order that stands. A monthly base is optional: only clients who want ad videos pay it. Result fees come out of prepaid credit and are capped each month. Ad spend and Meta's WhatsApp fees stay with the client, paid to Meta.

**One line for a buyer:** Pay per booking Shwari takes. Add ad videos for a monthly fee if you want them.

## Decisions already made

| Question | Decision |
|---|---|
| Billable result | A booking or order Shwari creates, not cancelled in time |
| Price shape | Fee per result + monthly cap. Base only for ads |
| Ad videos | Optional monthly add-on |
| Collection | Prepaid credit |

## 1. What we sell per business type

| Business type | Result | Kenya | US | UK |
|---|---|---|---|---|
| Salon, barber, spa | Booking | KES 150 | USD 5 | GBP 4 |
| Online shop | Order | KES 150 | USD 5 | GBP 4 |
| Studio, coach, training school | Class or session booking | KES 200 | USD 6 | GBP 5 |
| Home and repair services | Job booked | KES 300 | USD 10 | GBP 8 |
| Travel and tours | Trip booking or order | KES 500 | USD 15 | GBP 12 |
| Property agents | Viewing booked | KES 500 | USD 15 | GBP 12 |
| Clinics | Booking | KES 250, after a legal check | Not per result yet | Not per result yet |

The fee is flat, not a percentage. Appointments do not store a price, and a flat fee is easy to check.

- Start selling with **salons and spas**. Bookings are the cleanest record in the product, and the fee is small next to a visit. Check the visit value with each client: if the fee is above about 10% of it, lower the fee.
- Clinics: paying per patient booked can be treated as fee splitting or paid referral. This is from general knowledge and I have not checked the law. Ask a lawyer before billing any clinic per booking.
- The current outreach list favours online brands. Orders work, but Shwari does not track delivery or stock, so sell only "order taken".

**Not billed:** replies, leads, conversations, videos, posts, invoices, payments.

## 2. What counts, and how we prove it

### The billing rule

A result is billable when all of these are true:

1. **Shwari created it.** Either an agent made it in a customer chat, or the customer made it on the Shwari booking page. Records typed in by staff, or made by the owner through the manager agent, never bill.
2. **It stands.**
   - Booking: not cancelled before its start time. It bills 24 hours after that time.
   - Order: not cancelled within 48 hours of being placed.
3. **It is not a repeat.** A reschedule is the same booking. The same customer, service or item within 7 days counts once, and so do several bookings by one customer for the same day. Orders under KES 300 (USD 5, GBP 4) are free.
4. **It is not a test.** Phone numbers and accounts of the owner and staff are excluded.

The client has **7 days** after the monthly statement to dispute a line.

No-shows are billed, because the client marks them. As goodwill we credit reported no-shows up to 10% of that month's results.

We **do not** claim the ad videos caused the booking. We charge for Shwari taking it, so we do not need ad attribution to bill.

### What the product records today

| Need | Today | Gap |
|---|---|---|
| Booking made by an agent | `appointments.booked_by_agent` and `agent_tool_calls` | Small: usable now |
| Booking page vs typed by staff | Both leave `booked_by_agent` empty | **Cannot tell them apart** |
| Order made by an agent | `agent_tool_calls`; `orders` has no creator column | Needs a source column |
| Cancellation | `status` = cancelled | No clear record of when or by whom |
| No-show, completed | Set by hand by the client | Do not bill on it |
| Verified payment | `payments.verification_status`, pressed by the client | Do not bill on it |
| Leads, replies | `leads`, `conversation_messages` (customer, agent, staff) | Report only |
| AI token use per client | Not recorded | Costs below are estimates |
| WhatsApp messages and fees per client | No per-client cost figure | Client pays Meta directly |
| Ad source of a chat | Not captured | Not needed to bill |
| Credit, price per result, statements | None | All to be built |

This comes from reading the schema and server code. I did not query live data, so I have not confirmed that the rows are filled in as the code intends.

## 3. Pricing

| | Kenya | US | UK |
|---|---|---|---|
| Optional ads add-on per month (4 videos) | KES 10,000 | USD 199 | GBP 149 |
| Result fee | from section 1 | from section 1 | from section 1 |
| Cap on result fees per month | KES 15,000 | USD 200 | GBP 150 |
| Most a client can pay, without ads | KES 15,000 | USD 200 | GBP 150 |
| Most a client can pay, with ads | KES 25,000 | USD 399 | GBP 299 |
| Current flat offer, for comparison | KES 15,000 | USD 299 | GBP 229 |

- Setup is free. A client without ads pays nothing but result fees.
- With ads, the first add-on fee is due when the client approves their first full video. Fewer than 4 videos in a month and that month's add-on is free.
- Kenya's maximum of KES 25,000 sits at the low end of the typical SME social media package (25,000 to 45,000, asking prices in `pricing-research.md`).

### Prepaid credit

- Client tops up by M-Pesa or card through Paystack (section 9). Until that is built, we check payments by hand and add the credit.
- Suggested first top-up: KES 2,000 (USD 50, GBP 40). Unused credit carries over and is refundable when they leave.
- Warn at 25% left.
- **At zero, Shwari keeps answering.** Cutting off replies hurts their customers. The balance may go negative for 14 days, then we pause new videos, if they take ads. We only pause agents after written notice.

## 4. Unit economics

### Cost per client per month (estimates, nothing measured)

| Item | Assumption | KES |
|---|---|---|
| AI model | About 2,000 replies. Shwari runs NVIDIA Nemotron; I have no production price for it | 500 to 1,000 (use 750) |
| 4 videos, voice and render | | 500 |
| Hosting share | | 300 |
| **Cash cost** | | **about 1,550** |
| Founder time | 4 videos at 2.5 h + 2 h upkeep | 12 h |

WhatsApp: each number gets 1,000 free service messages a month, then about KES 0.52 each in Kenya (third-party figure). The client pays. If we ever absorb it, 2,000 messages costs about KES 520.

### Kenya salon without ads

Cash cost is about KES 1,050 a month (AI and hosting) plus about 2 h of upkeep. That takes 7 bookings a month to cover, before paying for any time. A client with no bookings costs us that much every month, so review anyone under 7 after two months.

### Kenya salon with ads, at KES 150 a booking

| Bookings a month | Revenue | Left after cash cost | Per founder hour |
|---|---|---|---|
| 0 | 10,000 | 8,450 | 700 |
| 20 | 13,000 | 11,450 | 950 |
| 34 | 15,100 | 13,550 | 1,130 |
| 60 | 19,000 | 17,450 | 1,450 |
| 100 or more (cap) | 25,000 | 23,450 | 1,950 |

**The key number: below about 34 bookings a month we earn less than the current KES 15,000 offer.** We do not know how many bookings a client gets through Shwari. Measure that before selling widely.

US and UK break even against the current flat offer at 20 results a month. Cash cost there is not estimated separately; the Kenya figure is about USD 12 at an assumed KES 130 to the dollar.

Cancelled bookings and chats that never book cost us AI replies and earn nothing. At well under KES 1 a reply this is small.

## 5. Guarantees and abuse

**Guarantees**

1. Without ads you pay only for results. With ads, nothing until you approve your first video.
2. No booking or order, no result fee.
3. Result fees never go above the cap.
4. With ads: 4 videos a month, or that month's add-on is free.
5. No contract. Unused credit is refunded.

Never guarantee a number of bookings, leads or sales.

**Abuse and failure cases**

| Case | What we do |
|---|---|
| Client cancels real bookings to avoid the fee | Only cancellations before the start time count. Review any client cancelling over 25% |
| Client takes the customer off Shwari ("call me instead") | Watch staff takeovers and chats that stop before booking. Talk to them; end the plan if it continues |
| Client switches agents off and books by hand | Nothing bills. Without ads we carry the cost, so close idle accounts |
| Fake bookings on the public booking page (bot, competitor) | Require a phone number, rate limit, dedupe, client disputes within 7 days |
| Agent books the wrong thing or double books | Not billed; credit back |
| Customer splits one visit into several bookings | Same customer, same day counts once |
| We inflate results (our own incentive) | Client sees every billed line with date, customer and chat link |
| Client never tops up | Negative balance limit, pause videos, then agents after written notice |
| Very low ticket value | No fee on orders under KES 300 (USD 5, GBP 4) |

## 6. Kenya, US and UK

- **Kenya:** first market. M-Pesa top-ups through Paystack, by hand until it is built.
- **US and UK:** lead with Instagram, Messenger, web chat and the booking page. Many appointment businesses already use Fresha or Booksy. Bookings made there do not bill, so per-booking income may be low; test online shops and home services first.
- **Card top-ups abroad:** use Paystack (section 9). It charges in USD, so quote UK clients in USD until Paystack confirms GBP.
- **Legal:** follow the outreach gates in `GLOBAL.md`. Customer data is used for billing, so terms must say what we count and show. Get a lawyer on the terms, clinic billing and holding client credit.

## 7. What must be built

**Before billing anyone**

1. A `source` field on appointments and orders: agent, booking page, staff, manager. Set by the server, never editable.
2. Cancellation time and who cancelled.
3. A results ledger: one row per billable result, written by a scheduled job using the rules above, unique per booking or order.
4. Per-client prices, cap, and a credit balance with top-ups that only the platform admin can add.
5. A statement page for the client with a dispute button.

**Soon after**

6. AI tokens recorded per client, so costs stop being guesses.
7. Low-credit alerts, rate limits and phone checks on the booking page, a flag for high cancel rates.

**Later:** ad source capture from click-to-WhatsApp.

## 8. Test before building

1. **Shadow month.** Sign 3 salons. Charge only the ads add-on, if they take it. Count results by hand from the database and send each a statement showing what they would have paid.
2. Ask: would you have paid this? Which lines would you dispute?
3. Go ahead if clients accept at least 90% of lines and the median client passes 34 bookings. If bookings are far lower, raise the fee before building billing.
4. Manual billing from a spreadsheet is enough for the first 10 clients. Build items 3 to 5 after that.

## Still open

- How many bookings does a typical client get through chat and the booking page?
- The real AI cost per reply.
- Does "pay per booking" sell better than a flat KES 15,000? Offer both to the first 10 and compare.
- The outreach emails and `shwari-agency-offer` still describe the flat price. Update them only after this is tested.

## 9. Payment gateway: Paystack

Checked 16 December 2026. This is for money clients pay **us**. How a client's own customers pay them is in section 10.

| | [Paystack Kenya](https://paystack.com/ke/pricing) |
|---|---|
| M-Pesa | 1.5% |
| Kenyan cards | 2.9% |
| International cards | 3.8%, charged in KES or USD |
| Monthly fee | None |
| Settlement | 2 working days |

- International cards must be enabled on the account, and USD payouts need a USD account at a Kenyan bank ([Paystack help](https://support.paystack.com/en/articles/2130690), which may be dated).
- Saved cards can be re-charged for automatic top-ups. M-Pesa cannot: the client approves each top-up on their phone ([docs](https://paystack.com/docs/payments/payment-channels/)).

**Why not the others**
- **Paddle:** bans marketing services and is meant for software ([rules](https://www.paddle.com/help/start/intro-to-paddle/what-am-i-not-allowed-to-sell-on-paddle)).
- **Stripe:** reported as not directly available to Kenyan accounts. Not checked on Stripe's own site.
- **Flutterwave:** international cards reported at 4.8%. Keep it as the backup.
- **IntaSend:** international cards 4.5% by its own help page.

### Integration plan

1. You open the Paystack account, pass its checks, request international payments and add the USD account. You enter the keys into the environment yourself.
2. Credit ledger and top-up table.
3. Top-up button that opens Paystack checkout.
4. Webhook that checks the signature, verifies the transaction with Paystack and adds credit once.
5. Test with test keys (M-Pesa and card), then one small live payment.

**Status 16 December 2026:** steps 2 to 4 are written and unit tested, not committed or deployed. Migration `0039` was applied to production (JibuWhatsapp) on 16 December 2026. Nothing has been run against Paystack. Result fees, saved-card auto top-up and the ads add-on charge are not built.

## 10. How money moves

Two flows that never mix. **Shwari never holds a client's money.**

### A. A customer pays the client

The money goes straight to the client. Which route depends on what the client has:

| Client has | How it works | Automatic? |
|---|---|---|
| M-Pesa Till or Paybill | Shwari sends a payment prompt to the customer's phone using the client's own Safaricom Daraja credentials. The money lands in their till | Yes |
| Own Paystack account | Shwari sends a payment link (M-Pesa or card) from their account. Paystack pays them out | Yes |
| Personal number or Pochi only | Customer sends the money, Shwari records the claim, a person presses Verify | No |
| US or UK | Their own payment link or processor | Manual at first |

Automatic means: the server gets the provider's notice, **asks the provider again** to confirm it, checks amount, currency and reference, marks the order paid once, and sends the receipt. A mismatch goes to a person. An agent still never decides that money arrived.

**Why we do not collect for them:** Paystack's Kenya [terms](https://paystack.com/ke/terms) appear to forbid merchants from aggregating payments for others, and make the merchant liable for disputes. This is from a summary of a partly read page. Confirm with Paystack before ever considering split payments. Collecting and paying out may also need a Central Bank licence (general knowledge, not checked).

### B. The client pays Shwari

All to our Paystack account.

1. At signup the client picks card or M-Pesa and tops up.
2. Each billable booking or order comes off the balance after its waiting window (section 2). The client sees the line.
3. Low balance: a saved card is charged automatically, if they agreed. M-Pesa users get a prompt link and approve it.
4. The ads add-on, if taken, is charged monthly the same way.
5. Zero balance follows the rules in section 3.

### What this changes in the product

- The rule "a person verifies every payment" becomes "the payment provider or a person confirms it". **The owner approved this on 16 December 2026.** It is not built for client payments yet; the landing page and outreach wording change when it is.
- Clients paste their Daraja or Paystack keys into a settings page. They are stored encrypted and never shown again or logged.
- Each client with a till needs their own Daraja go-live, so onboarding takes longer. I could not open Safaricom's page; till support comes from third-party guides.

### Build order

1. Our own billing: credit ledger and Paystack top-ups (section 9).
2. Client's own Paystack connection. Easiest to test.
3. Daraja for tills and paybills.
4. Card options for US and UK clients.

## 11. Built on 16 Dec 2026 (not deployed)

- Migration 20261216_0040_results_and_collection.sql (not applied).
- Fee per booking or order: services/resultBilling.ts, prices in src/shared/pricing.ts. Starts only when the owner agrees in Settings, Billing. Runs on the daily internal cron.
- Own-account collection: each business connects its Paystack secret key. No direct Daraja till payments.
- Public pages, pricing page, currency by visitor country.
