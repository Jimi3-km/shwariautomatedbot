/**
 * The reel agent's side of the Instagram chat.
 *
 * It starts on each opportunity by itself, fills in the application in an
 * online browser, asks for what is missing, and sends it only after a clear yes
 * to the exact answers shown. Replies are matched by fixed rules, not by a model, so
 * nothing but the person's own yes can start a submission.
 *
 * One application is worked on at a time. Anything else that comes in joins the
 * queue quietly and never interrupts it.
 *
 * Every step is saved before it is acted on, and each change carries a version
 * number, so a repeated message or two overlapping runs cannot act twice.
 */
import crypto from 'node:crypto';
import type { Browser } from './browser.js';
import {
  accountTask, afterStepTask, ANSWER_SCHEMA, continueTask, holdTask, isPrivate, PERSON_MINUTES, readAnswer,
  startTask, submitTask, type Answer,
} from './tasks.js';
import type { Application, Detail, Status, Store } from './store.js';

export interface Deps {
  store: Store;
  browser: Browser;
  /** Sends one Instagram message. Rejects when Instagram refuses it. */
  send(accessToken: string, text: string): Promise<void>;
  /** A private page that opens this application's live browser. */
  openLink(applicationId: string): string;
  now(): number;
  wait(ms: number): Promise<void>;
}

export interface Incoming {
  mid: string;
  text: string;
  /** When the person sent it, in milliseconds. */
  at: number;
  /** A shared reel, post or picture. */
  hasPost: boolean;
}

export interface Found {
  key: string;
  title: string;
  url: string;
  /** False when it has closed, looks like a scam, or has no official page. */
  open: boolean;
  why: string;
  /** Instagram gave only the caption, so the video has not been watched. */
  unwatched?: boolean;
}

/** More than any real application needs; stops a loop from spending money. */
const MAX_RUNS = 25;
const RUN_LIMIT_MS = 40 * 60_000;
const START_LIMIT_MS = 3 * 60_000;
/** Opening the page for the person has to fit in one web request. */
const OPEN_LIMIT_MS = 60_000;
const OPEN_TRIES = 14;
/** Instagram refuses a message over 1,000 bytes. */
const MESSAGE_BYTES = 950;

const YES = /^(yes|yes please|yeah|yep|ok|okay|y|go ahead|apply|submit|submit it|send it|yes,? (submit|send|apply)( it)?|ndio|sawa)[.!]*$/i;
/** Sending an application takes more than an "ok". */
const SUBMIT = /^(yes|yes please|submit|submit it|send it|yes,? (submit|send)( it)?|ndio)[.!]*$/i;
const NO = /^(no|nope|n|skip|no thanks|not now|hapana)[.!]*$/i;
const STOP = /^(stop|cancel|stop it|drop it)[.!]*$/i;
const DONE = /^(i(['\u2019]?m| am|['\u2019]?ve| have)? )?(done|finished|completed|logged in|signed in|verified)( it| now)?\W*$/i;
const OPEN = /^(open|open it|open again|reopen)[.!]*$/i;
const LINK = /https:\/\/[^\s<>"|]+/i;
const ONLY_LINK = /^https:\/\/[^\s<>"|]+$/i;

const INTRO = `Before I start, tell me about yourself in one message. I'll use it for every application, and I'll show you the answers before I send anything:
• Full name, email and phone
• City and country
• What you do or study, and your experience
• Anything you're proud of
• A link to your CV, if you have one (for example Google Drive, set to "anyone with the link")

Please don't send passwords, ID numbers or card details here.`;

const HELP = 'Send me a reel about an opportunity, or paste a link to one. I\'ll find the official page and fill in the application. Nothing is sent until you\'ve seen every answer and replied YES. STATUS shows where things are, STOP drops the current application, and FORGET ME deletes what I know about you.';

/** Split for Instagram, on line breaks where possible. */
export function pieces(text: string): string[] {
  const out: string[] = [];
  let current = '';
  const size = (s: string) => Buffer.byteLength(s, 'utf8');
  for (const line of text.split('\n')) {
    const joined = current ? `${current}\n${line}` : line;
    if (size(joined) <= MESSAGE_BYTES) { current = joined; continue; }
    if (current.trim()) out.push(current);
    current = '';
    for (const char of line) {
      if (size(current + char) > MESSAGE_BYTES) { out.push(current); current = ''; }
      current += char;
    }
  }
  if (current.trim()) out.push(current);
  return out;
}

const personPage = (app: Application) => app.detail.page ?? app.url;

const newPassword = () => `${crypto.randomBytes(15).toString('base64url').replace(/[-_]/g, 'x')}Aa7!`;

export function createReelAgent({ store, browser, send, openLink, now, wait }: Deps) {
  /** False when the message did not get through, for example after 24 quiet hours. */
  async function say(text: string): Promise<boolean> {
    try {
      const account = await store.account();
      if (!account) return false;
      for (const piece of pieces(text)) await send(account.accessToken, piece);
      return true;
    } catch (e) {
      console.warn('[reels] a message was not delivered:', e instanceof Error ? e.message : e);
      return false;
    }
  }

  /** Where an application stands, in words. */
  function words(app: Application): string {
    const { note, questions, review } = app.detail;
    const said = note ? `${note}\n\n` : '';
    switch (app.status) {
      case 'waiting': return `${app.title} is in the queue.`;
      case 'offered':
        return `${said}${app.title}\n${app.url}\n\nShall I apply for you? If it needs an account, I'll make one with your email. I'll show you every answer before I send anything.\n\nReply YES or NO.`;
      case 'intro': return `I'm going to apply for ${app.title}.\n${app.url}\n\n${INTRO}`;
      case 'running': return `I'm filling in the application for ${app.title}.\n${app.url}\n\nI'll message you when I need something or it's ready to check. This can take a few minutes. Reply STOP to drop it.`;
      case 'asking': return `${app.title}:\n${questions?.[0] ?? ''}`;
      case 'person':
        return `${app.title} needs you for a moment.\n${said}Open the page here:\n${openLink(app.id)}\n\nIt's the page I'm working on. Let it settle, then do that step yourself. I'll keep it open for ${PERSON_MINUTES} minutes without touching it.\n\nReply DONE when you've finished and I'll carry on from there. Don't send passwords or codes in this chat, and don't share the link.`;
      case 'confirm':
        return `${app.title} is filled in. Please check every answer:\n\n${(review ?? []).map((r) => `${r.field}: ${r.value || '(empty)'}`).join('\n')}\n\nReply YES and I'll submit it. To change something, tell me what. STOP drops it.`;
      case 'submitting': return `I'm submitting ${app.title} now. I'll tell you when the site confirms it.`;
      case 'submitted': return `Submitted: ${app.title}. ${note ?? ''}`.trim();
      case 'stopped': return `I've stopped ${app.title}.`;
      case 'failed': return app.detail.skipped ?? `I couldn't finish ${app.title}. ${note ?? ''}`.trim();
    }
  }

  /** Tell the person, and record that they have been told. False when it did not get through. */
  async function tell(app: Application | null): Promise<boolean> {
    if (!app || !(await say(words(app)))) return false;
    return Boolean(await store.move(app, { toldAt: now() }));
  }

  /** What was kept back while another application was going on. */
  async function catchUp(): Promise<void> {
    for (let i = 0; i < 10; i++) {
      if (!(await tell(await store.untold()))) return;
    }
  }

  const moveTo = (app: Application, status: Status, detail: Detail = {}) =>
    store.move(app, { status, detail, runId: null, toldAt: null });

  /** Finish with one application and go on to the next. */
  async function finish(
    app: Application, status: 'submitted' | 'stopped' | 'failed', note?: string, askFirst = false
  ): Promise<void> {
    const done = await moveTo(app, status, { note });
    if (!done) return;
    await tell(done);
    await startNext(askFirst);
  }

  /**
   * Starts the next application in the queue. `askFirst` is for when the online
   * browser is not working: starting the rest would only fail them one by one.
   */
  async function startNext(askFirst = false): Promise<void> {
    if (await store.active()) return;
    await catchUp();
    const next = await store.nextWaiting();
    if (!next) return;
    if (askFirst) return void await tell(await store.move(next, { status: 'offered', toldAt: null }));
    return prepare(next);
  }

  /** Begin, or first ask who the person is. */
  async function prepare(app: Application): Promise<void> {
    if ((await store.account())?.about) return begin(app);
    await tell(await moveTo(app, 'intro'));
  }

  async function profile(): Promise<string> {
    const known = (await store.account())?.profileId;
    if (known) return known;
    const profileId = await browser.createProfile();
    await store.saveAccount({ profileId });
    return profileId;
  }

  /**
   * Start a stretch of browser work. The step is saved first: if this stops
   * halfway, the work is reported as unclear and never started twice.
   */
  async function run(
    app: Application,
    task: string,
    options: { status?: 'running' | 'submitting'; secret?: { alias: string; value: string; host: string }; quiet?: boolean } = {}
  ): Promise<void> {
    const status = options.status ?? 'running';
    if (app.runs >= MAX_RUNS) {
      return finish(app, 'failed', 'It went back and forth too many times. You can finish it yourself on the site.');
    }
    const claimed = await store.move(app, { status, runId: null, runs: app.runs + 1, toldAt: null });
    if (!claimed) return;
    try {
      const started = await browser.start({
        task, outputSchema: ANSWER_SCHEMA, profileId: await profile(), sessionId: app.sessionId, secret: options.secret,
      });
      const going = await store.move(claimed, started);
      // Stopped while it was starting.
      if (!going) return void await browser.cancel(started.runId);
      if (!options.quiet) await tell(going);
    } catch (e) {
      console.error('[reels] could not start the online browser:', e instanceof Error ? e.message : e);
      await finish(claimed, 'failed', status === 'submitting' ? UNSURE
        : 'The online browser did not start. Its account may be out of credit. Send me the link again to retry.', true);
    }
  }

  const UNSURE = 'I can\'t tell whether it was sent. Check your email and the site before trying again, so you don\'t apply twice.';

  async function act(app: Application, answer: Answer): Promise<void> {
    const note = answer.message || undefined;
    switch (answer.outcome) {
      case 'needs_info': {
        if (!answer.questions.length) return needPerson(app, note, answer.page);
        // A question that should never be answered in a chat is done on the page.
        const hidden = answer.questions.filter(isPrivate);
        if (hidden.length) return needPerson(app, `The form asks for: ${hidden.join('; ')}`, answer.page);
        return void await tell(await moveTo(app, 'asking', { questions: answer.questions }));
      }
      case 'needs_account': {
        if (!answer.accountHost) return needPerson(app, note, answer.page);
        const host = answer.accountHost;
        const facts = (await store.account())?.about ?? '';
        const value = await store.passwordFor(host, newPassword());
        return run(app, accountTask(facts, host, 'site-password'), { secret: { alias: 'site-password', value, host }, quiet: true });
      }
      case 'needs_person': return needPerson(app, note, answer.page);
      case 'ready_to_submit':
        if (!answer.review.length) return needPerson(app, 'I couldn\'t list the answers for you to check, so please look at the page.', answer.page);
        return void await tell(await moveTo(app, 'confirm', { review: answer.review }));
      case 'submitted':
        return finish(app, 'submitted', app.status === 'submitting' ? note
          : `The site shows it as sent. If you didn't send it yourself, it went before I could ask you, and I'm sorry. Please check it there. ${note ?? ''}`.trim());
      case 'cannot_apply': return finish(app, 'failed', note);
    }
  }

  const needPerson = async (app: Application, note?: string, page?: string | null): Promise<void> =>
    void await tell(await moveTo(app, 'person', { note, page: page ?? undefined }));

  /** The run that keeps the browser open for the person. Its ending is not news to them. */
  async function checkHold(app: Application): Promise<void> {
    if (!app.runId) return;
    const result = await browser.result(app.runId);
    if (result.state === 'working') {
      if (now() - app.updatedAt <= RUN_LIMIT_MS) return;
      await browser.cancel(app.runId);
    }
    const answer = result.state === 'done' ? readAnswer(result.output) : null;
    if (answer?.outcome === 'submitted' || answer?.outcome === 'cannot_apply') return act(app, answer);
    await store.move(app, { runId: null });
  }

  /** Look at the work in progress and act on it if it has ended. */
  async function check(app: Application): Promise<void> {
    if (app.status === 'person') return checkHold(app);
    if (app.status !== 'running' && app.status !== 'submitting') return;
    const lost = app.status === 'submitting' ? UNSURE : 'The online browser stopped before it finished. Send me the link again to retry.';
    const age = now() - app.updatedAt;
    if (!app.runId) {
      if (age > START_LIMIT_MS) await finish(app, 'failed', lost);
      return;
    }
    const result = await browser.result(app.runId);
    if (result.state === 'working') {
      if (age <= RUN_LIMIT_MS) return;
      await browser.cancel(app.runId);
      return finish(app, 'failed', lost);
    }
    const answer = result.state === 'done' ? readAnswer(result.output) : null;
    if (!answer) return finish(app, 'failed', lost);
    return act(app, answer);
  }

  async function resume(app: Application, what: string, quiet = false): Promise<void> {
    await run(app, continueTask((await store.account())?.about ?? '', what), { quiet });
  }

  async function begin(app: Application): Promise<void> {
    await run(app, startTask(app, (await store.account())?.about ?? ''));
  }

  async function remember(line: string): Promise<void> {
    const before = (await store.account())?.about ?? '';
    await store.saveAccount({ about: `${before}\n${line}`.trim().slice(-20_000) });
  }

  async function answerText(app: Application, text: string, at: number): Promise<void> {
    // They have not seen the current question, so this cannot be its answer.
    // Someone who has opened the page for their step has seen it.
    const seen = app.toldAt !== null && at > app.toldAt;
    if (!seen && !(app.status === 'person' && app.detail.openedAt)) return void await tell(app);

    switch (app.status) {
      case 'offered':
        if (NO.test(text)) return finish(app, 'stopped');
        if (!YES.test(text)) return void await say('Reply YES to apply or NO to skip.');
        return prepare(app);

      case 'intro':
        if (text.length < 40 || !/\S+@\S+\.\S+/.test(text)) {
          return void await say('I need a bit more than that, including your full name and email address, in one message.');
        }
        await remember(text);
        return begin(app);

      case 'asking': {
        const [question, ...rest] = app.detail.questions ?? [];
        await remember(`Question: ${question}\nAnswer: ${text}`);
        if (rest.length) return void await tell(await moveTo(app, 'asking', { questions: rest }));
        return resume(app, 'The person has answered your questions; the answers are at the end of what they told you.');
      }

      case 'person':
        if (DONE.test(text)) {
          // Its browser stays open for at least two minutes, for the next run to take over.
          if (app.runId) await browser.cancel(app.runId).catch(() => undefined);
          return run(app, afterStepTask((await store.account())?.about ?? '', personPage(app)));
        }
        if (OPEN.test(text)) return void await tell(app);
        return void await say('Reply DONE when you\'ve finished that step, OPEN to get the link again, or STOP to drop this application.');

      case 'confirm':
        if (SUBMIT.test(text)) return run(app, submitTask(app.detail.review ?? []), { status: 'submitting' });
        if (YES.test(text)) return void await say('To be sure: reply YES and I\'ll submit it.');
        if (NO.test(text)) return void await say('OK, I haven\'t sent it. Tell me what to change, or reply STOP to drop it.');
        return resume(app, `The person read your answers and asked for this change: ${JSON.stringify(text)}. Make it, then finish with ready_to_submit and the full review.`);
    }
  }

  async function addLink(mid: string, url: string): Promise<void> {
    let title = url;
    try { title = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep the link */ }
    await store.add({ sourceKey: `link-${mid}`, title, url });
    const current = await store.active();
    if (current) await say(`Added to the queue. I'll start it when ${current.title} is finished.`);
    else await startNext();
  }

  return {
    async hear(message: Incoming): Promise<void> {
      if (!(await store.firstTime(message.mid))) return;
      const text = message.text.trim();

      if (message.hasPost) {
        const current = await store.active();
        await say(current
          ? `Got it. I'll look it up quietly and add it to the queue if it's open. I'm staying on ${current.title} until that's finished.`
          : 'Got it. I\'ll go through it and look for the official page. It can take up to 15 minutes.');
        return;
      }
      if (!text) return;

      if (/^forget me[.!]*$/i.test(text)) {
        await store.saveAccount({ about: '' });
        await say('I\'ve deleted what you told me about yourself. Accounts already made on other sites stay there.');
        return;
      }

      let app = await store.active();
      if (app && STOP.test(text)) {
        const { runId, status } = app;
        if (runId) await browser.cancel(runId).catch(() => undefined);
        if (status === 'submitting') return finish(app, 'failed', UNSURE);
        return finish(app, 'stopped');
      }
      if (app && (app.status === 'running' || app.status === 'submitting')) {
        const before = app.version;
        await check(app);
        app = await store.active();
        // It moved on, and the person has just been told.
        if (!app || app.version !== before) return;
        const link = text.match(LINK)?.[0];
        if (link) return addLink(message.mid, link);
        await say(words(app));
        return;
      }
      if (/^status[.!?]*$/i.test(text)) {
        const last = app ?? await store.untold();
        if (last) await tell(last);
        else await say('Nothing is in progress. ' + HELP);
        return;
      }
      // A link on its own is another opportunity, unless it answers a question.
      if (app && app.status !== 'asking' && ONLY_LINK.test(text)) return addLink(message.mid, text);
      if (app) return answerText(app, text, message.at);

      const missed = await store.untold();
      if (missed) await tell(missed);
      const link = text.match(LINK)?.[0];
      if (link) return addLink(message.mid, link);
      if (!missed) await say(HELP);
    },

    /** What the Google script found in a reel. Says nothing while an application is going on. */
    async found(reel: Found): Promise<void> {
      const busy = Boolean(await store.active());
      if (!reel.open) {
        const why = [
          reel.title ? `I looked at ${reel.title}.` : 'I read that reel.',
          reel.why ? `I won't apply: ${reel.why}.` : 'There is nothing to apply for.',
          reel.url ? `The page is ${reel.url}. Paste the link here if you want me to try anyway.` : '',
          reel.unwatched ? 'Instagram gave me only the caption, not the video. Send me a screen recording of it, or a screenshot that shows the names, and I\'ll read that.' : '',
        ].filter(Boolean).join(' ');
        if (busy) await store.add({ sourceKey: reel.key, title: reel.title, url: reel.url, skipped: why });
        else await say(why);
        return;
      }
      if (await store.add({ sourceKey: reel.key, title: reel.title, url: reel.url }) && !busy) await startNext();
    },

    /** A reel that lists several. The script then looks each one up and reports it by itself. */
    async foundSeveral(names: string[]): Promise<void> {
      if (await store.active()) return;
      await say(`That one lists ${names.length} opportunities:\n${names.map((name) => `• ${name}`).join('\n')}\n\nI'll look each one up, which can take a while, and apply for the ones that are open, one at a time.`);
    },

    /** Scheduled: pick up work that has ended since the last look. */
    async tick(): Promise<void> {
      const app = await store.active();
      if (app) await check(app);
      else await startNext();
    },

    /**
     * The agent's own browser, for the step that is waiting for the person. The
     * agent is put to waiting in it, which keeps it open. Null when nothing is
     * waiting for them. Rejects when the browser does not open.
     */
    async livePage(applicationId: string): Promise<string | null> {
      const waiting = async () => {
        const app = await store.active();
        return app?.id === applicationId && app.status === 'person' ? app : null;
      };

      let app = await waiting();
      if (!app) return null;
      await checkHold(app);
      app = await waiting();
      if (!app) return null;

      const opening = app.detail.openedAt !== undefined && now() - app.detail.openedAt < OPEN_LIMIT_MS;
      if (!app.runId && !opening) {
        const { detail } = app;
        // Pressed twice: only one of them gets to start it.
        const claimed = await store.move(app, { detail: { ...detail, openedAt: now() } });
        if (claimed) {
          try {
            const started = await browser.start({
              task: holdTask((await store.account())?.about ?? '', detail.note ?? '', personPage(app)),
              outputSchema: ANSWER_SCHEMA, profileId: await profile(), sessionId: app.sessionId,
            });
            // They finished or stopped it meanwhile.
            if (!(await store.move(claimed, started))) await browser.cancel(started.runId);
          } catch (e) {
            await store.move(claimed, { detail });
            throw e;
          }
        }
      }

      for (let i = 0; i < OPEN_TRIES; i++) {
        app = await waiting();
        if (!app) return null;
        const url = app.runId && app.sessionId ? await browser.liveUrl(app.sessionId) : null;
        if (url) return url;
        await wait(2000);
      }
      throw new Error('the browser took too long to open');
    },
  };
}
