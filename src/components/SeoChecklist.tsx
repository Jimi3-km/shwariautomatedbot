import { useState } from 'react';
import { Link } from 'react-router-dom';
import { updateService, draftServiceDescription, type BookingSiteConfig } from '../lib/api';
import type { Service } from '../types';
import { Button, Card, useToast } from './ui';

type Item = { key: string; label: string; done: boolean; points: number; why: string; field?: string; to?: string; manual?: boolean };

const GOOD_DESCRIPTION = 80;

export function SeoChecklist({ site, services, publicUrl, onToggle, onServiceSaved }: {
  site: BookingSiteConfig;
  services: Service[];
  publicUrl: string;
  onToggle: (key: string) => void;
  onServiceSaved: (s: Service) => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const has = (v?: string | null) => !!v?.trim();
  const ticked = (k: string) => (site.seo_done ?? []).includes(k);
  const thin = services.filter((s) => (s.description ?? '').trim().length < GOOD_DESCRIPTION);
  const every = (f: (s: Service) => boolean) => services.length > 0 && services.every(f);

  const items: Item[] = [
    { key: 'google', manual: true, points: 20, done: ticked('google'), label: 'Create a Google Business Profile and add your website link', why: 'Usually the biggest factor for "near me" searches.' },
    { key: 'reviews', manual: true, points: 12, done: ticked('reviews'), label: 'Ask recent customers for Google reviews', why: 'Reviews build trust and ranking.' },
    { key: 'social', manual: true, points: 6, done: ticked('social'), label: 'Put your website link in your Instagram and Facebook bio', why: 'Links help Google find and trust the site.' },
    { key: 'city', points: 10, done: has(site.city), field: 'bw-city', label: 'Add your town or city', why: 'It goes into your page title.' },
    { key: 'address', points: 6, done: has(site.address), field: 'bw-address', label: 'Add your street address', why: 'Places you on the local map.' },
    { key: 'phone', points: 6, done: has(site.contact_phone), field: 'bw-phone', label: 'Add a phone number', why: 'Use the same number as on Google.' },
    { key: 'headline', points: 8, done: has(site.headline), field: 'bw-headline', label: 'Write a headline saying what you do', why: 'The main heading on your page.' },
    { key: 'tagline', points: 8, done: (site.tagline ?? '').trim().length >= 50, field: 'bw-tagline', label: 'Write a description of at least 50 characters', why: 'Google often shows it under your link.' },
    { key: 'photo', points: 6, done: has(site.hero_image_url) || has(site.logo_url), label: 'Upload a logo or cover photo', why: 'Shown when your link is shared.' },
    { key: 'services', points: 6, done: services.length >= 3, to: '/services', label: 'List at least 3 services', why: 'Each one is something people search for.' },
    { key: 'descriptions', points: 8, done: every((s) => !thin.includes(s)), to: '/services', label: 'Describe every service', why: `${thin.length} need a longer description.` },
    { key: 'prices', points: 4, done: every((s) => s.price_amount != null || has(s.price_note)), to: '/services', label: 'Show a price or price note on every service', why: 'People look for prices before they book.' },
  ];

  const score = items.reduce((n, i) => n + (i.done ? i.points : 0), 0);
  const left = items.filter((i) => !i.done).length;

  const goTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return toast.push('error', 'Open the settings panel to edit this.');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };

  const makeDraft = async (s: Service) => {
    setBusy(s.id);
    try {
      setDraft({ id: s.id, text: (await draftServiceDescription(s.id)).draft });
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Could not draft.');
    } finally {
      setBusy(null);
    }
  };

  const saveDraft = async (s: Service) => {
    if (!draft) return;
    setBusy(s.id);
    try {
      await updateService(s.id, {
        name: s.name, description: draft.text, price_amount: s.price_amount, price_note: s.price_note,
        duration_minutes: s.duration_minutes, booking_mode: s.booking_mode, active: s.active,
      });
      onServiceSaved({ ...s, description: draft.text });
      setDraft(null);
      toast.push('success', 'Description saved.');
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="seo-list"
        style={{ all: 'unset', display: 'block', width: '100%', cursor: 'pointer' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontWeight: 600 }}>
          <span>Get found on Google</span>
          <span>{score}/100 · {left ? `${left} to do` : 'all done'} {open ? '▲' : '▼'}</span>
        </div>
        <progress value={score} max={100} aria-label="Search readiness score" style={{ width: '100%', height: 8, marginTop: 8, accentColor: 'var(--accent)' }} />
      </button>

      {open && (
        <div id="seo-list" style={{ marginTop: 12, display: 'grid', gap: 10 }}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {[...items].sort((a, b) => Number(a.done) - Number(b.done)).map((i) => (
              <li key={i.key} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                {i.manual ? (
                  <input type="checkbox" checked={i.done} onChange={() => onToggle(i.key)} aria-label={i.label} style={{ width: 22, height: 22 }} />
                ) : (
                  <span aria-label={i.done ? 'Done' : 'To do'} role="img" style={{ width: 22, textAlign: 'center' }}>{i.done ? '✅' : '○'}</span>
                )}
                <span style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13.5 }}>{i.label}</span>
                  {!i.done && <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>{i.why}</span>}
                </span>
                {!i.done && i.field && <Button size="sm" variant="outline" onClick={() => goTo(i.field!)}>Fix</Button>}
                {!i.done && i.to && <Link to={i.to} className="btn btn-outline btn-sm">Open services</Link>}
                {!i.done && i.key === 'google' && <a href="https://business.google.com/" target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm">Open Google</a>}
                {!i.done && i.key === 'social' && <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(publicUrl); toast.push('success', 'Link copied.'); }}>Copy link</Button>}
              </li>
            ))}
          </ul>

          {thin.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Let Shwari draft descriptions (you approve each one)</strong>
              {thin.slice(0, 5).map((s) => (
                <div key={s.id} style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 13.5 }}>{s.name}</span>
                    <Button size="sm" variant="outline" loading={busy === s.id} onClick={() => makeDraft(s)}>Draft</Button>
                  </div>
                  {draft?.id === s.id && (
                    <>
                      <textarea className="input" rows={4} aria-label={`Description for ${s.name}`} value={draft.text} onChange={(e) => setDraft({ id: s.id, text: e.target.value })} style={{ width: '100%' }} />
                      <Button size="sm" loading={busy === s.id} onClick={() => saveDraft(s)}>Save description</Button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
