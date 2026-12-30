import { getTikTokCreator, type TikTokChoices } from '../lib/api/tiktok';
import { useAsync } from '../hooks';
import { Checkbox, Field, InlineError, LoadingState, Select } from './ui';

/**
 * The choices TikTok requires a person to make for each post. TikTok's rules for
 * this screen: show the account, preselect nothing, offer only what the account
 * allows, and state what posting agrees to.
 */

export type TikTokForm = Omit<TikTokChoices, 'privacy'> & { privacy: string; disclose: boolean };

export function tiktokForm(saved: TikTokChoices | null | undefined): TikTokForm {
  return {
    privacy: saved?.privacy ?? '',
    allowComment: saved?.allowComment ?? false,
    allowDuet: saved?.allowDuet ?? false,
    allowStitch: saved?.allowStitch ?? false,
    ownBrand: saved?.ownBrand ?? false,
    paidPartnership: saved?.paidPartnership ?? false,
    disclose: Boolean(saved?.ownBrand || saved?.paidPartnership),
  };
}

export function tiktokFormProblem(form: TikTokForm): string | null {
  if (!form.privacy) return 'Choose who can view this post on TikTok.';
  if (form.disclose && !form.ownBrand && !form.paidPartnership) {
    return 'Say whether this promotes your own brand, a third party, or both.';
  }
  if (form.paidPartnership && form.privacy === 'SELF_ONLY') return 'Branded content cannot be private.';
  return null;
}

export function tiktokChoices(form: TikTokForm): TikTokChoices {
  return {
    privacy: form.privacy as TikTokChoices['privacy'],
    allowComment: form.allowComment,
    allowDuet: form.allowDuet,
    allowStitch: form.allowStitch,
    ownBrand: form.disclose && form.ownBrand,
    paidPartnership: form.disclose && form.paidPartnership,
  };
}

const PRIVACY_LABEL: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
};

const link = (href: string, text: string) => (
  <a href={href} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>{text}</a>
);

export function TikTokPostSettings({ form, onChange, video }: {
  form: TikTokForm; onChange: (next: TikTokForm) => void; video: boolean;
}) {
  const creator = useAsync(() => getTikTokCreator(), []);
  const set = (patch: Partial<TikTokForm>) => onChange({ ...form, ...patch });

  if (creator.loading && !creator.data) return <LoadingState rows={2} />;
  if (!creator.data) return <InlineError message={creator.error ?? 'TikTok settings could not be loaded.'} />;
  const account = creator.data;

  const interactions = [
    { key: 'allowComment' as const, label: 'Comment', off: account.commentDisabled },
    ...(video ? [
      { key: 'allowDuet' as const, label: 'Duet', off: account.duetDisabled },
      { key: 'allowStitch' as const, label: 'Stitch', off: account.stitchDisabled },
    ] : []),
  ];

  return (
    <div style={{ display: 'grid', gap: 12, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>
        Posting to TikTok as {account.nickname ?? 'your account'}
        {account.username ? ` (@${account.username})` : ''}
      </div>

      <Field label="Who can view this post" required>
        <Select
          aria-label="Who can view this post" value={form.privacy} placeholder="Choose"
          onChange={(e) => set({ privacy: e.target.value })}
          options={account.privacyOptions
            .filter((p) => !(form.disclose && form.paidPartnership && p === 'SELF_ONLY'))
            .map((p) => ({ value: p, label: PRIVACY_LABEL[p] ?? p }))}
        />
      </Field>

      <Field label="Allow users to">
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {interactions.map((i) => (
            <Checkbox
              key={i.key} label={i.off ? `${i.label} (off in your TikTok settings)` : i.label}
              disabled={i.off} checked={!i.off && form[i.key]}
              onChange={(e) => set({ [i.key]: e.target.checked })}
            />
          ))}
        </div>
      </Field>

      <Checkbox
        label="Disclose commercial content (this post promotes a brand, product or service)"
        checked={form.disclose} onChange={(e) => set({ disclose: e.target.checked })}
      />
      {form.disclose && (
        <Field
          label="What does it promote?"
          hint={form.paidPartnership ? 'TikTok will label the post "Paid partnership".'
            : form.ownBrand ? 'TikTok will label the post "Promotional content".' : 'Choose at least one.'}
        >
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Checkbox label="Your brand" checked={form.ownBrand} onChange={(e) => set({ ownBrand: e.target.checked })} />
            <Checkbox
              label="Branded content (a third party)"
              checked={form.paidPartnership}
              onChange={(e) => set({
                paidPartnership: e.target.checked,
                ...(e.target.checked && form.privacy === 'SELF_ONLY' ? { privacy: '' } : {}),
              })}
            />
          </div>
        </Field>
      )}

      <p style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.55 }}>
        By posting, you agree to TikTok&apos;s{' '}
        {form.disclose && form.paidPartnership && (
          <>{link('https://www.tiktok.com/legal/page/global/bc-policy/en', 'Branded Content Policy')} and </>
        )}
        {link('https://www.tiktok.com/legal/page/global/music-usage-confirmation/en', 'Music Usage Confirmation')}.
        After publishing, it can take a few minutes for the post to appear on your profile.
      </p>
    </div>
  );
}
