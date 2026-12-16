import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Send, Sparkles, SquarePen, Square, X } from 'lucide-react';
import { ApiError, NetworkError } from '../../lib/api';
import { holdUpdates } from '../../lib/appUpdate';
import {
  actionById, buildRequest, fitForModel, GUIDE_ACTIONS, needsConfirm, pageFor, roleAllows, SECRET_TEXT,
  type ActionArgs,
} from '../../lib/guide/catalog';
import {
  collectNames, guideStep, runAction, type GuideButton, type GuideMessage, type GuideStep,
} from '../../lib/guide/run';
import { useSession } from '../../app/SessionContext';
import { useIsMobile, useMediaQuery } from '../../hooks';
import { Button } from '../ui';

/** Too narrow to sit beside the page: the guide covers it instead. */
export const useGuideOverlay = () => useMediaQuery('(max-width: 1279px)');

/** How many changes and reads one request may chain before the guide checks in. */
const MAX_STEPS = 10;
const HISTORY = 36;

type Entry =
  | { kind: 'you' | 'shwari' | 'error'; text: string; buttons?: GuideButton[] }
  | { kind: 'done' | 'failed'; text: string };

interface Pending { title: string; rows: Array<[string, string]>; answer: (yes: boolean) => void }

/** Keep the request small, cutting only where a new message from the person starts. */
function recent(history: GuideMessage[]): GuideMessage[] {
  if (history.length <= HISTORY) return history;
  const from = history.findIndex((m, i) => i >= history.length - HISTORY && m.role === 'user');
  return history.slice(from < 0 ? history.map((m) => m.role).lastIndexOf('user') : from);
}

function describe(args: ActionArgs, names: Map<string, string>): Pick<Pending, 'title' | 'rows'> {
  const action = actionById(args.action)!;
  const named = (v: unknown): string => {
    if (Array.isArray(v)) return v.map(named).join(', ');
    if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${named(x)}`).join(', ');
    return names.get(String(v)) ?? String(v);
  };
  const rows: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(args.params ?? {})) {
    if (action.path.includes(`:${key}`)) rows.push([key === 'id' ? 'For' : key, named(value)]);
  }
  for (const [key, value] of Object.entries(buildRequest(args).body ?? {})) {
    rows.push([key.replace(/_/g, ' '), named(value)]);
  }
  return { title: action.label, rows };
}

/**
 * A Confirm card must say what it acts on. When nothing read so far names a
 * record, its list is read first (the person's own list, never the model's word).
 */
async function lookUpNames(args: ActionArgs, names: Map<string, string>): Promise<void> {
  const action = actionById(args.action)!;
  const id = args.params?.id;
  if (id === undefined || names.has(String(id))) return;
  const collection = action.path.split('/:')[0];
  const list = GUIDE_ACTIONS.find((x) => x.method === 'GET' && x.path === collection);
  if (!list) return;
  try { collectNames(await runAction({ action: list.id }), names); } catch { /* the card shows the id */ }
}

export function Guide({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const { role } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const overlay = useGuideOverlay();

  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  /** A reply that arrived while the panel was put away so the page could be seen. */
  const [peek, setPeek] = useState<string | null>(null);

  const history = useRef<GuideMessage[]>([]);
  const names = useRef(new Map<string, string>());
  const sawUntrusted = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;
  const path = useRef(pathname);
  path.current = pathname;

  const panel = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const confirmBox = useRef<HTMLDivElement>(null);

  const visible = open;
  const starters = pageFor(pathname)?.starters ?? [];

  useEffect(() => { if (open) setPeek(null); }, [open]);
  useEffect(() => { holdUpdates(busy || !!pending); }, [busy, pending]);
  // The preview gets out of the way on its own; the reply stays in the guide.
  useEffect(() => {
    if (!peek) return;
    const t = setTimeout(() => setPeek(null), 12_000);
    return () => clearTimeout(t);
  }, [peek]);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, busy, pending, visible]);

  useEffect(() => { if (pending) confirmBox.current?.focus(); }, [pending]);

  // Focus on opening. On a phone the panel, not the box, so no keyboard pops up.
  useEffect(() => {
    if (!visible) return;
    (isMobile ? panel.current : composer.current)?.focus();
  }, [visible, isMobile]);

  // A phone keyboard covers the bottom of the screen without shrinking it, so
  // the panel follows the part that is actually visible.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!visible || !isMobile || !vv) return;
    const fit = () => {
      const el = panel.current;
      if (!el) return;
      el.style.height = `${vv.height}px`;
      el.style.top = `${vv.offsetTop}px`;
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [visible, isMobile]);

  const stop = useCallback(() => {
    abort.current?.abort();
    pendingRef.current?.answer(false);
    setBusy(false);
  }, []);
  useEffect(() => () => stop(), [stop]);

  const add = (entry: Entry) => setEntries((list) => [...list, entry]);

  async function confirmed(args: ActionArgs): Promise<boolean> {
    await lookUpNames(args, names.current);
    return new Promise((resolve) => {
      setPending({
        ...describe(args, names.current),
        answer: (yes) => { pendingRef.current = null; setPending(null); resolve(yes); },
      });
    });
  }

  /** Carry out one call and put what happened into the transcript. */
  async function perform(step: Extract<GuideStep, { type: 'call' }>, signal: AbortSignal): Promise<{ result: string; moved: boolean }> {
    const { call, args } = step;
    if (call.name === 'go_to') {
      navigate(String(args.path));
      return { result: JSON.stringify({ ok: true, now_on: args.path }), moved: true };
    }
    if (call.name === 'read_screen') {
      sawUntrusted.current = true;
      // A moment for a page that was just opened to finish loading.
      await new Promise((r) => setTimeout(r, 600));
      const text = document.querySelector<HTMLElement>('main.app-main')?.innerText ?? '';
      const safe = text.replace(SECRET_TEXT, '[hidden]').replace(/\b[\w-]{40,}\b/g, '[hidden]').slice(0, 4000);
      return { result: JSON.stringify({ path: path.current, screen: safe }), moved: false };
    }

    const request = args as ActionArgs;
    const action = actionById(request.action);
    if (!action || !roleAllows(role, action.role)) {
      return { result: JSON.stringify({ error: 'That is not available to this person.' }), moved: false };
    }
    if (needsConfirm(request, sawUntrusted.current)) {
      const yes = await confirmed(request);
      // Stopped or started over while the card was up: say nothing more.
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!yes) {
        add({ kind: 'failed', text: `Not done: ${action.label}` });
        return { result: JSON.stringify({ ok: false, declined: 'The person said no. Nothing was changed.' }), moved: false };
      }
    }
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    try {
      const result = await runAction(request);
      collectNames(result, names.current);
      if (action.untrusted) sawUntrusted.current = true;
      if (action.method !== 'GET') add({ kind: 'done', text: action.label });
      return { result: fitForModel(result, request.find), moved: false };
    } catch (e) {
      const message = e instanceof ApiError || e instanceof NetworkError ? e.message : 'The request failed.';
      if (action.method !== 'GET') add({ kind: 'failed', text: `${action.label}: ${message}` });
      return { result: JSON.stringify({ ok: false, error: message }), moved: false };
    }
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    if (message.search(SECRET_TEXT) >= 0) {
      add({ kind: 'error', text: "That looks like a key or token, so I haven't sent it. Enter secrets only in the field on the page itself." });
      setDraft('');
      return;
    }

    setDraft('');
    setBusy(true);
    add({ kind: 'you', text: message });
    history.current.push({ role: 'user', content: message });
    const controller = new AbortController();
    abort.current = controller;
    let moved = false;

    try {
      for (let i = 0; i < MAX_STEPS; i++) {
        const step = await guideStep(path.current, recent(history.current), controller.signal);
        if (controller.signal.aborted) return;
        if (step.type === 'reply') {
          const reply = step.message.replace(/\*\*/g, '');
          history.current.push({ role: 'assistant', content: reply });
          add({ kind: 'shwari', text: reply, buttons: step.buttons });
          if (moved && isMobile) { setPeek(reply); onClose(); }
          return;
        }
        // The call and its result go in together, so a stop in between never
        // leaves a transcript the model cannot read.
        const done = await perform(step, controller.signal);
        moved = moved || done.moved;
        history.current.push(
          { role: 'assistant', content: null, toolCalls: [step.call] },
          { role: 'tool', toolCallId: step.call.id, content: done.result },
        );
      }
      add({ kind: 'shwari', text: "I've done part of that. Shall I carry on?", buttons: [{ label: 'Carry on', say: 'Carry on' }] });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      add({
        kind: 'error',
        text: e instanceof ApiError || e instanceof NetworkError ? e.message : 'Something went wrong. Try again.',
      });
      setDraft(message);
    } finally {
      // A newer request may own the panel by now.
      if (abort.current === controller) {
        setBusy(false);
        setPending(null);
      }
    }
  }

  function press(button: GuideButton) {
    if (button.to) {
      navigate(button.to);
      if (overlay) onClose();
      return;
    }
    void send(button.say ?? button.label);
  }

  function newChat() {
    stop();
    history.current = [];
    names.current.clear();
    sawUntrusted.current = false;
    setEntries([]);
    setDraft('');
    composer.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    // Covering the page, the panel keeps keyboard focus inside itself.
    if (e.key !== 'Tab' || !overlay) return;
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled)')
    );
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  if (!visible) {
    if (!peek && !pending) return null;
    return (
      <button type="button" className="guide-peek" onClick={onOpen}>
        <Sparkles size={15} aria-hidden />
        <span>{pending ? `Waiting for your OK: ${pending.title}` : peek}</span>
      </button>
    );
  }

  const lastButtons = entries.length - 1;

  return (
    <>
      {overlay && !isMobile && <div className="guide-backdrop" onMouseDown={onClose} />}
      <div
        ref={panel}
        id="shwari-guide"
        className="guide-panel"
        role={overlay ? 'dialog' : 'complementary'}
        aria-modal={overlay || undefined}
        aria-label="Shwari guide"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="guide-head">
          <Sparkles size={16} style={{ color: 'var(--accent)' }} aria-hidden />
          <h2>Shwari</h2>
          <span className="guide-where">on {pageFor(pathname)?.title ?? 'this page'}</span>
          <button type="button" className="guide-icon" onClick={newChat} aria-label="New chat" title="New chat">
            <SquarePen size={16} />
          </button>
          <button type="button" className="guide-icon" onClick={onClose} aria-label="Close guide" title="Close">
            <X size={18} />
          </button>
        </div>

        <div ref={log} className="guide-log" role="log" aria-live="polite" aria-label="Conversation">
          {!entries.length && (
            <div className="guide-intro">
              <p>Tell me what you want done, or tap one. I ask before anything is sent, published or deleted.</p>
              <div className="guide-buttons">
                {starters.map((s) => (
                  <button key={s} type="button" className="guide-chip" onClick={() => send(s)}>{s}</button>
                ))}
              </div>
            </div>
          )}

          {entries.map((e, i) => {
            if (e.kind === 'done' || e.kind === 'failed') {
              return (
                <div key={i} className={`guide-step ${e.kind}`}>
                  {e.kind === 'done' ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
                  <span>{e.text}</span>
                </div>
              );
            }
            const buttons = 'buttons' in e && i === lastButtons && !busy
              ? (e.buttons?.length ? e.buttons : e.kind === 'shwari' ? starters.map((s) => ({ label: s })) : [])
              : [];
            return (
              <div key={i} className={`guide-turn ${e.kind}`}>
                <div className="guide-bubble">{e.text}</div>
                {buttons.length > 0 && (
                  <div className="guide-buttons">
                    {buttons.map((b: GuideButton) => (
                      <button key={b.label} type="button" className="guide-chip" onClick={() => press(b)}>
                        {b.label}
                        {b.to && <ArrowRight size={13} aria-hidden />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {pending && (
            <div ref={confirmBox} className="guide-confirm" role="group" aria-label={`Confirm: ${pending.title}`} tabIndex={-1}>
              <strong>{pending.title}?</strong>
              {pending.rows.length > 0 && (
                <dl>
                  {pending.rows.map(([k, v], i) => (
                    <React.Fragment key={i}><dt>{k}</dt><dd>{v}</dd></React.Fragment>
                  ))}
                </dl>
              )}
              <div className="guide-buttons">
                <Button variant="accent" size="sm" onClick={() => pending.answer(true)}>Yes, do it</Button>
                <Button variant="subtle" size="sm" onClick={() => pending.answer(false)}>No, cancel</Button>
              </div>
            </div>
          )}

          {busy && !pending && (
            <div className="guide-thinking" role="status">
              <span className="shwari-dot" /><span className="shwari-dot" style={{ animationDelay: '160ms' }} /><span className="shwari-dot" style={{ animationDelay: '320ms' }} />
              <span className="guide-sr">Shwari is working</span>
            </div>
          )}
        </div>

        <form className="guide-composer" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
          <textarea
            ref={composer}
            className="field"
            rows={1}
            value={draft}
            aria-label="Message Shwari"
            placeholder="What do you want to do?"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); }
            }}
          />
          {busy ? (
            <Button type="button" variant="subtle" icon={<Square size={14} />} onClick={stop} aria-label="Stop" />
          ) : (
            <Button type="submit" variant="accent" icon={<Send size={14} />} disabled={!draft.trim()} aria-label="Send" />
          )}
        </form>
      </div>
    </>
  );
}
