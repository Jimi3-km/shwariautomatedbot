import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  createOnboardingBusiness, getOnboardingState, saveOnboardingAgent,
  completeOnboarding, startChannelConnect,
} from '../lib/api';
import { useMutation } from '../hooks';
import { BOOK_CALL_URL, FREE_BETA, TEST_DATA_NOTICE } from '../shared/publicPages';
import { Button, Card, Field, Input, Textarea, Select, InlineError, LoadingState } from '../components/ui';

/**
 * Setup, on one screen.
 *
 * Name, kind of business and what is sold are all a working assistant needs.
 * One button then creates the business, switches web chat on, teaches the
 * assistant and launches it. WhatsApp and the other channels, which each send
 * the owner to another company's sign-in, are connected from the dashboard.
 */

const CATEGORIES = [
  'Retail & shopping', 'Electronics & phones', 'Fashion & beauty', 'Food & drink',
  'Health & wellness', 'Home & furniture', 'Professional services', 'Education',
  'Travel & events', 'Other',
].map((c) => ({ value: c, label: c }));

export function Onboarding({ onFinished, onSignOut }: {
  onFinished: () => void;
  onSignOut: () => void;
}) {
  const [booting, setBooting] = useState(true);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [sells, setSells] = useState('');
  const [mpesa, setMpesa] = useState('');
  const [agreed, setAgreed] = useState(!FREE_BETA);
  const [timezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  // Someone who left part way comes back with what they already gave.
  const resume = useCallback(async () => {
    try {
      const state = await getOnboardingState();
      if (state.complete) { onFinished(); return; }
      if (state.business) {
        setName(state.business.business_name);
        setCategory(state.business.business_category || '');
        setSells(state.business.business_description?.replace(/^Sells: /, '') || '');
      }
    } catch {
      // The form still works; saving will say what is wrong.
    }
    setBooting(false);
  }, [onFinished]);

  useEffect(() => { void resume(); }, [resume]);

  // Every call below can be repeated, so pressing the button again after a
  // failure carries on rather than making a second business.
  const launch = useMutation(async () => {
    await createOnboardingBusiness({
      business_name: name.trim(),
      business_category: category || undefined,
      timezone,
    });
    await startChannelConnect('webchat');
    await saveOnboardingAgent({ sells: sells.trim(), tone: 'friendly', mpesa: mpesa.trim() || undefined });
    await completeOnboarding();
    onFinished();
  });

  return (
    <div
      className="scroll-y"
      style={{ height: '100%', display: 'flex', justifyContent: 'center', background: 'var(--bg)', padding: '32px 16px' }}
    >
      <div style={{ width: '100%', maxWidth: 460, margin: 'auto' }}>
        {booting ? <LoadingState label="Getting things ready…" /> : (
          <Card>
            <h1 style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em' }}>Set up your assistant</h1>
            <p style={{ fontSize: 13.5, color: 'var(--text-2)', margin: '4px 0 18px' }}>
              About a minute. You can change all of this later.
            </p>

            <form onSubmit={(e) => { e.preventDefault(); void launch.run(); }} style={{ display: 'grid', gap: 13 }}>
              <InlineError message={launch.error} onDismiss={launch.clearError} />

              <Field label="Business name" required>
                <Input required autoFocus value={name} placeholder="e.g. Glow Beauty Spa" onChange={(e) => setName(e.target.value)} />
              </Field>

              <Field label="What kind of business is it?">
                <Select options={CATEGORIES} placeholder="Choose one" value={category} onChange={(e) => setCategory(e.target.value)} />
              </Field>

              <Field label="What do you sell?" required hint="Add prices like “Haircut KES 500” and they go straight into your price list.">
                <Textarea
                  required rows={3} value={sells}
                  placeholder="e.g. Haircut KES 500, braiding KES 1,500"
                  onChange={(e) => setSells(e.target.value)}
                />
              </Field>

              <Field label="M-Pesa Till or Paybill" hint="Optional. Your assistant shows it to customers who want to pay.">
                <Input value={mpesa} placeholder="e.g. Till 123456" onChange={(e) => setMpesa(e.target.value)} />
              </Field>

              {FREE_BETA && (
                <label style={{ display: 'flex', gap: 8, fontSize: 13, color: 'var(--text-2)' }}>
                  <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                  <span>
                    {TEST_DATA_NOTICE} I agree. <a href={BOOK_CALL_URL} target="_blank" rel="noreferrer">Book a free setup call</a>.
                  </span>
                </label>
              )}

              <Button
                type="submit" variant="solid" size="lg" style={{ width: '100%' }} icon={<ArrowRight size={14} />}
                loading={launch.busy} disabled={!name.trim() || !sells.trim() || !agreed}
              >
                Start my assistant
              </Button>
            </form>
          </Card>
        )}

        <div style={{ textAlign: 'center', marginTop: 20 }}>
          <button onClick={onSignOut} style={{ fontSize: 12.5, color: 'var(--text-3)' }}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
