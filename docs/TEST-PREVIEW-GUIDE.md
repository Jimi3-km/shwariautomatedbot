# Shwari free test preview: setup guide

Shwari is free while it runs on NVIDIA's trial service. That service is for
**testing only** and must not receive personal data. NVIDIA may record messages
and use them to improve its models. So everyone here uses made-up details.

## Part 1: for testers

### Rules

- Use a made-up business name, products, customers, phone numbers and orders.
- Do not serve real customers yet.
- Do not connect real payments (M-Pesa, Paystack) or type payment details that work.
- Message your test assistant only from your own phone or a friend who knows it is a test.

### Set up (web chat, about five minutes)

1. Open https://ai.tryavora.space and press **Start Free**. Use an email address you can open.
2. Enter a business name, the kind of business and what you sell with prices,
   for example `Haircut KES 500, braiding KES 1,500`.
3. Tick the test preview box and press **Start my assistant**.
4. Open **Integrations**. Web chat is already on. Copy its snippet to try it on a test page.
5. Ask it a price, make a booking or order, then look in **Inbox**, **Leads** and **Orders**.

### Add Telegram (no approval needed)

1. In Telegram, message **@BotFather**, send `/newbot` and follow the prompts.
2. In Shwari, open **Integrations**, choose Telegram, paste the token and press **Connect bot**.
3. Message your bot and watch the conversation arrive in **Inbox**.

### Instagram, Facebook Page and WhatsApp

These need your account added as a tester on our Meta app first.
[Book a free call](https://shwari.tryavora.space) and we will do it together.
Use a test Page or account where you can.

### Send feedback

Book a call at https://shwari.tryavora.space, or email kimiinvestske@gmail.com.
Tell us what you tried, what you expected and what happened.

## Part 2: for the operator

### Before inviting anyone

1. Deploy the test preview changes and open the site signed out: there should be
   no Pricing link, and `/pricing` should show the home page.
2. On https://shwari.tryavora.space, check the free setup call has open times.
   Edit the page text that still offers paid ad packages.

### Adding a Meta tester (up to your 50)

Meta changes these screens, so follow the dashboard if a label differs.

1. Ask for the person's Facebook profile and Instagram username.
2. At developers.facebook.com, open your app, then **App roles > Roles > Add People**.
3. Add them as **Tester**. For Instagram, also add them as **Instagram Tester**.
4. They accept the Facebook invite at developers.facebook.com/requests.
   They accept the Instagram invite in Instagram, under
   **Settings > Website permissions > Apps and websites > Tester invites**.
5. They connect the channel in Shwari under **Integrations**. Do this on the call.

WhatsApp is the least certain. Try one tester end to end before offering it to more.

Keep a list: name, email, date added, channels connected. Remove testers who stop.

### The setup call (20 minutes)

1. Say it is a test, free, and uses made-up details only.
2. Sign them up and build a sample catalogue.
3. Connect Telegram, then Meta channels if they were added as testers.
4. Run one booking and one order together.
5. Ask: what would stop you using this? What would you pay for?

### Analysing results

- **Analytics** and **Leads** show each business's conversations and stages.
- Platform console shows the businesses that signed up.
- Booking and order results are recorded and settled as free
  (`billing_results`, reason `Free test preview`), so you can count them.
- Keep call notes per tester: where they got stuck, what they asked for.

### Ending the preview

1. Get a paid NVIDIA subscription (or another provider whose terms allow
   production use and personal data), and point the app at it.
2. Update the privacy policy and terms.
3. Set `FREE_BETA` to `false` in `src/shared/publicPages.ts`, restore the
   `/pricing` line in `public/llms.txt`, and deploy. Pricing and billing return.
4. Tell testers before anything is charged. Nobody is charged for the preview.
