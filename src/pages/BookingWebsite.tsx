import React, { useEffect, useState } from 'react';
import { SeoChecklist } from '../components/SeoChecklist';
import {
  Copy, ExternalLink, Upload, Check, Sparkles, Monitor, Smartphone,
  Calendar, Clock, Phone, Mail, Save,
} from 'lucide-react';
import {
  getBookingWebsite, updateBookingWebsite, uploadBookingLogo, uploadBookingHero, getServices,
  type BookingSiteConfig,
} from '../lib/api';
import type { Service } from '../types';
import { Button, Card, Field, Input, PageHeader, Textarea, LoadingState, useToast } from '../components/ui';

const ACCENT_PRESETS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#111827'];

const BOOKING_PRESETS: Array<{ key: string; label: string; sub: string; unit: NonNullable<BookingSiteConfig['booking_unit']>; patch: Partial<BookingSiteConfig> }> = [
  { key: 'appt', label: 'Appointments', sub: 'Salon, clinic, consultant', unit: 'time_slots', patch: { ask_guests: false, ask_location: false, min_units: 1 } },
  { key: 'stay', label: 'Stays', sub: 'Airbnb, hotel, villa', unit: 'days', patch: { ask_guests: true, guests_label: 'Guests', ask_location: false, min_units: 1 } },
  { key: 'car', label: 'Rentals', sub: 'Cars, bikes, equipment', unit: 'hours', patch: { ask_guests: false, ask_location: true, location_label: 'Pickup location', min_units: 1 } },
  { key: 'event', label: 'Venues & events', sub: 'Halls, tours, workshops', unit: 'sessions', patch: { ask_guests: true, guests_label: 'Attendees', ask_location: false, min_units: 1 } },
  { key: 'enq', label: 'Enquiry / quote', sub: 'Custom jobs, no fixed slot', unit: 'flexible', patch: { ask_guests: false, ask_location: true, location_label: 'Location', min_units: 1 } },
];

export const BookingWebsite: React.FC = () => {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [menuCollapsed, setMenuCollapsed] = useState(false);
  const [services, setServices] = useState<Service[]>([]);

  const [slug, setSlug] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [site, setSite] = useState<BookingSiteConfig>({
    business_name: '',
    theme: 'light',
    accent_color: '#4f46e5',
    headline: '',
    tagline: '',
    logo_url: '',
    hero_image_url: '',
    contact_phone: '',
    contact_email: '',
    booking_unit: 'time_slots',
    min_units: 1,
    ask_guests: false,
    guests_label: 'Guests',
    max_guests: 10,
    ask_location: false,
    location_label: 'Pickup location',
    show_price_estimate: true,
    cta_label: '',
    show_products: false,
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getBookingWebsite(),
      getServices().catch(() => ({ services: [] as Service[] })),
    ])
      .then(([bw, svc]) => {
        if (cancelled) return;
        setSlug(bw.booking_slug || '');
        setSite(bw.site);
        // Only a subdomain address differs from the /b/ one built here.
        if (bw.public_url && !bw.public_url.includes('/b/')) setSavedUrl(bw.public_url);
        setServices((svc.services ?? []).filter((s) => s.active));
      })
      .catch((e) => {
        if (!cancelled) toast.push('error', e instanceof Error ? e.message : 'Could not load booking website settings.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const toggleSeoDone = async (key: string) => {
    const done = site.seo_done ?? [];
    const next = { ...site, seo_done: done.includes(key) ? done.filter((k) => k !== key) : [...done, key] };
    setSite(next);
    try {
      await updateBookingWebsite({ ...next, booking_slug: slug });
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Could not save.');
    }
  };

  const publicUrl = savedUrl || `${window.location.origin}/b/${slug || 'your-business'}`;

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const { url } = await uploadBookingLogo(file);
      setSite((prev) => ({ ...prev, logo_url: url }));
      toast.push('success', 'Logo uploaded.');
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingHero(true);
    try {
      const { url } = await uploadBookingHero(file);
      setSite((prev) => ({ ...prev, hero_image_url: url }));
      toast.push('success', 'Hero banner uploaded.');
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Hero upload failed.');
    } finally {
      setUploadingHero(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateBookingWebsite({ ...site, booking_slug: slug });
      setSlug(res.booking_slug);
      setSite(res.site);
      toast.push('success', 'Booking website saved.');
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : 'Could not save booking website.');
    } finally {
      setSaving(false);
    }
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(publicUrl);
    setCopied(true);
    toast.push('success', 'Booking link copied.');
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <>
        <PageHeader title="Booking website" subtitle="Customize your public booking page." />
        <LoadingState label="Loading builder…" />
      </>
    );
  }

  const isDark = site.theme === 'dark';

  return (
    <>
      <PageHeader
        title="Booking website"
        subtitle="Build and share a sleek public page where customers can book appointments."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button variant="outline" size="sm" icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={copyLink}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer">
              <Button variant="solid" size="sm" icon={<ExternalLink size={14} />}>
                Open live page
              </Button>
            </a>
          </div>
        }
      />

      <div className="scroll-y" style={{ flex: 1, padding: 20 }}>
        <div className={menuCollapsed ? 'bw-builder bw-builder-wide' : 'bw-builder'} style={{
          maxWidth: 1360,
          margin: '0 auto',
          display: 'grid',
          gap: 24,
          alignItems: 'stretch',
        }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <SeoChecklist
              site={site}
              services={services}
              publicUrl={publicUrl}
              onToggle={toggleSeoDone}
              onServiceSaved={(saved) => setServices((list) => list.map((s) => (s.id === saved.id ? saved : s)))}
            />
          </div>

          {/* Left: Customization Form */}
          {!menuCollapsed && (
          <Card>
            <form onSubmit={handleSave} style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="section-label">Customize</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Auto-syncs with Appointments</span>
              </div>

              <Field label="Business name">
                <Input id="bw-name"
                  value={site.business_name}
                  onChange={(e) => setSite({ ...site, business_name: e.target.value })}
                  placeholder="e.g. Studio Lumiere"
                  required
                />
              </Field>

              <Field label="Public URL slug" hint={`Live at: ${publicUrl}`}>
                <Input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'))}
                  placeholder="my-business"
                  required
                />
              </Field>

              <Field label="Logo">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {site.logo_url ? (
                    <img
                      src={site.logo_url}
                      alt="Logo"
                      style={{ width: 44, height: 44, borderRadius: 10, objectFit: 'cover', border: '1px solid var(--border)' }}
                    />
                  ) : (
                    <div style={{
                      width: 44, height: 44, borderRadius: 10, background: 'var(--surface-2)',
                      border: '1px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'var(--text-3)',
                    }}>
                      <Sparkles size={16} />
                    </div>
                  )}
                  <label style={{ cursor: 'pointer' }}>
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} style={{ display: 'none' }} />
                    <span className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12.5 }}>
                      <Upload size={13} /> {uploadingLogo ? 'Uploading…' : 'Upload logo'}
                    </span>
                  </label>
                  {site.logo_url && (
                    <button
                      type="button"
                      onClick={() => setSite({ ...site, logo_url: '' })}
                      style={{ fontSize: 12, color: 'var(--text-3)', background: 'none', border: 0, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </Field>

              <Field label="Hero banner image" hint="Optional wide photo shown at the top of your website.">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {site.hero_image_url && (
                    <img
                      src={site.hero_image_url}
                      alt="Hero"
                      style={{ width: 72, height: 42, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
                    />
                  )}
                  <label style={{ cursor: 'pointer' }}>
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleHeroUpload} style={{ display: 'none' }} />
                    <span className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12.5 }}>
                      <Upload size={13} /> {uploadingHero ? 'Uploading…' : 'Upload banner'}
                    </span>
                  </label>
                  {site.hero_image_url && (
                    <button
                      type="button"
                      onClick={() => setSite({ ...site, hero_image_url: '' })}
                      style={{ fontSize: 12, color: 'var(--text-3)', background: 'none', border: 0, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Theme">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {(['light', 'dark'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSite({ ...site, theme: t })}
                        style={{
                          padding: '7px 10px',
                          borderRadius: 8,
                          border: `1px solid ${site.theme === t ? 'var(--accent)' : 'var(--border)'}`,
                          background: site.theme === t ? 'var(--surface-2)' : 'transparent',
                          color: 'var(--text-1)',
                          fontSize: 12.5,
                          fontWeight: 500,
                          textTransform: 'capitalize',
                          cursor: 'pointer',
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="Accent color">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 4 }}>
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSite({ ...site, accent_color: c })}
                        aria-label={c}
                        style={{
                          width: 22, height: 22, borderRadius: '50%', background: c, border: 0, cursor: 'pointer',
                          outline: site.accent_color === c ? '2px solid var(--text-1)' : 'none',
                          outlineOffset: 2,
                        }}
                      />
                    ))}
                  </div>
                </Field>
              </div>

              <Field label="Headline">
                <Input id="bw-headline"
                  value={site.headline}
                  onChange={(e) => setSite({ ...site, headline: e.target.value })}
                  placeholder="Book your next appointment"
                />
              </Field>

              <Field label="Tagline">
                <Textarea id="bw-tagline"
                  rows={2}
                  value={site.tagline}
                  onChange={(e) => setSite({ ...site, tagline: e.target.value })}
                  placeholder="Choose a service and pick a time that works for you."
                />
              </Field>

              <Field label="Hero banner image" hint="Optional wide photo shown at the top of your website.">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {site.hero_image_url && (
                    <img
                      src={site.hero_image_url}
                      alt="Hero"
                      style={{ width: 72, height: 42, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
                    />
                  )}
                  <label style={{ cursor: 'pointer' }}>
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleHeroUpload} style={{ display: 'none' }} />
                    <span className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12.5 }}>
                      <Upload size={13} /> {uploadingHero ? 'Uploading…' : 'Upload banner'}
                    </span>
                  </label>
                  {site.hero_image_url && (
                    <button
                      type="button"
                      onClick={() => setSite({ ...site, hero_image_url: '' })}
                      style={{ fontSize: 12, color: 'var(--text-3)', background: 'none', border: 0, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Contact phone">
                  <Input id="bw-phone"
                    value={site.contact_phone}
                    onChange={(e) => setSite({ ...site, contact_phone: e.target.value })}
                    placeholder="+254 700 000 000"
                  />
                </Field>
                <Field label="Contact email">
                  <Input
                    type="email"
                    value={site.contact_email}
                    onChange={(e) => setSite({ ...site, contact_email: e.target.value })}
                    placeholder="hello@business.com"
                  />
                </Field>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
                <Field label="Street address" hint="Helps customers nearby find you on Google.">
                  <Input id="bw-address" value={site.address || ''} onChange={(e) => setSite({ ...site, address: e.target.value })} placeholder="Ngong Road, Prestige Plaza" />
                </Field>
                <Field label="Town or city">
                  <Input id="bw-city" value={site.city || ''} onChange={(e) => setSite({ ...site, city: e.target.value })} placeholder="Nairobi" />
                </Field>
              </div>

              <Field label="Booking style" hint="Pick the preset closest to your business, then fine-tune below. Customers see only what you enable.">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                  {BOOKING_PRESETS.map((p) => {
                    const active = (site.booking_unit || 'time_slots') === p.unit && !!site.ask_guests === !!p.patch.ask_guests && !!site.ask_location === !!p.patch.ask_location;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setSite({ ...site, booking_unit: p.unit, ...p.patch })}
                        style={{
                          textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
                          border: `1px solid ${active ? site.accent_color : 'var(--border)'}`,
                          background: active ? 'rgba(99,102,241,0.12)' : 'transparent', color: 'inherit',
                        }}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{p.label}</div>
                        <div style={{ fontSize: 11.5, opacity: 0.65, marginTop: 2 }}>{p.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Date model">
                  <select
                    value={site.booking_unit || 'time_slots'}
                    onChange={(e) => setSite({ ...site, booking_unit: e.target.value as BookingSiteConfig['booking_unit'] })}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', background: '#18181b', color: '#f4f4f5', fontSize: 13.5 }}
                  >
                    <option value="time_slots">Single date &amp; time</option>
                    <option value="days">Check-in / check-out (nights)</option>
                    <option value="hours">Pickup / return (date &amp; time)</option>
                    <option value="sessions">Session date &amp; time</option>
                    <option value="flexible">Enquiry first (no date)</option>
                  </select>
                </Field>
                <Field label="Minimum stay / rental" hint="Nights, days or hours">
                  <Input type="number" min={1} value={site.min_units ?? 1} onChange={(e) => setSite({ ...site, min_units: Math.max(1, Number(e.target.value) || 1) })} />
                </Field>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!site.ask_guests} onChange={(e) => setSite({ ...site, ask_guests: e.target.checked })} />
                <span>Ask how many guests / passengers / participants</span>
              </label>
              {site.ask_guests && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field label="Label"><Input value={site.guests_label || ''} onChange={(e) => setSite({ ...site, guests_label: e.target.value })} placeholder="Guests" /></Field>
                  <Field label="Maximum"><Input type="number" min={1} value={site.max_guests ?? 10} onChange={(e) => setSite({ ...site, max_guests: Math.max(1, Number(e.target.value) || 1) })} /></Field>
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!site.ask_location} onChange={(e) => setSite({ ...site, ask_location: e.target.checked })} />
                <span>Ask for a location (pickup, delivery, venue address)</span>
              </label>
              {site.ask_location && (
                <Field label="Location label"><Input value={site.location_label || ''} onChange={(e) => setSite({ ...site, location_label: e.target.value })} placeholder="Pickup location" /></Field>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={site.show_price_estimate !== false} onChange={(e) => setSite({ ...site, show_price_estimate: e.target.checked })} />
                <span>Show a live price estimate (price × nights / days / hours / guests)</span>
              </label>
              <Field label="Booking button text" hint="Optional, e.g. Reserve, Request to book, Book this car.">
                <Input value={site.cta_label || ''} onChange={(e) => setSite({ ...site, cta_label: e.target.value })} placeholder="Book now" />
              </Field>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={site.show_products}
                  onChange={(e) => setSite({ ...site, show_products: e.target.checked })}
                />
                <span>Also showcase in-stock products on the booking page</span>
              </label>

              <Button type="submit" variant="solid" loading={saving} icon={<Save size={14} />} style={{ width: '100%' }}>
                Save &amp; publish
              </Button>
            </form>
          </Card>
          )}

          {/* Right: Live Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 'calc(100vh - 150px)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setMenuCollapsed((v) => !v)}
                  style={{
                    padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border)',
                    background: 'var(--surface-2)', color: 'var(--text-1)', fontSize: 12, cursor: 'pointer',
                  }}
                >
                  {menuCollapsed ? 'Show editor' : 'Hide editor'}
                </button>
                <span className="section-label">Live preview</span>
              </div>
              <div style={{ display: 'flex', gap: 4, background: 'var(--surface-2)', padding: 3, borderRadius: 8 }}>
                <button
                  type="button"
                  onClick={() => setPreviewMode('desktop')}
                  style={{
                    padding: '4px 10px', borderRadius: 6, border: 0, cursor: 'pointer',
                    background: previewMode === 'desktop' ? 'var(--surface-1)' : 'transparent',
                    color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12,
                  }}
                >
                  <Monitor size={13} /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('mobile')}
                  style={{
                    padding: '4px 10px', borderRadius: 6, border: 0, cursor: 'pointer',
                    background: previewMode === 'mobile' ? 'var(--surface-1)' : 'transparent',
                    color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12,
                  }}
                >
                  <Smartphone size={13} /> Mobile
                </button>
              </div>
            </div>

            <div style={{
              margin: '0 auto',
              width: previewMode === 'mobile' ? 375 : '100%',
              flex: 1,
              minHeight: 'calc(100vh - 200px)',
              transition: 'width 0.2s ease',
              borderRadius: 16,
              overflow: 'hidden',
              border: '1px solid var(--border)',
              background: isDark ? '#0b0c10' : '#f8fafc',
              color: isDark ? '#f1f5f9' : '#0f172a',
              boxShadow: '0 12px 32px rgba(0,0,0,0.12)',
            }}>
              {/* Preview Header */}
              <div style={{
                padding: '28px 24px',
                borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'}`,
                background: isDark ? '#11131a' : '#ffffff',
                textAlign: 'center',
              }}>
                {site.logo_url && (
                  <img
                    src={site.logo_url}
                    alt={site.business_name}
                    style={{ width: 52, height: 52, borderRadius: 12, objectFit: 'cover', margin: '0 auto 12px' }}
                  />
                )}
                <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: site.accent_color, marginBottom: 6 }}>
                  {site.business_name || 'Your Business'}
                </div>
                <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', margin: '0 0 8px' }}>
                  {site.headline || 'Book your appointment'}
                </h2>
                <p style={{ fontSize: 13.5, opacity: 0.72, maxWidth: 440, margin: '0 auto' }}>
                  {site.tagline || 'Choose a service and pick a time that works for you.'}
                </p>
                {(site.contact_phone || site.contact_email) && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 14, fontSize: 12, opacity: 0.7 }}>
                    {site.contact_phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} /> {site.contact_phone}</span>}
                    {site.contact_email && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Mail size={12} /> {site.contact_email}</span>}
                  </div>
                )}
              </div>

              {/* Preview Body */}
              <div style={{ padding: 24, display: 'grid', gap: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.6 }}>
                  Available services ({services.length})
                </div>
                {services.length === 0 ? (
                  <div style={{
                    padding: 20, borderRadius: 12, textAlign: 'center', fontSize: 13, opacity: 0.7,
                    border: `1px dashed ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.15)'}`,
                  }}>
                    No active services yet. Add services in the Services page to display them here.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {services.slice(0, 4).map((s) => (
                      <div key={s.id} style={{
                        padding: '12px 14px',
                        borderRadius: 10,
                        background: isDark ? '#161922' : '#ffffff',
                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'}`,
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      }}>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{s.name}</div>
                          {s.duration_minutes && (
                            <div style={{ fontSize: 12, opacity: 0.65, display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                              <Clock size={11} /> {s.duration_minutes} min
                            </div>
                          )}
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: site.accent_color }}>
                          {s.price_amount != null ? `KES ${s.price_amount.toLocaleString()}` : (s.price_note || 'Enquire')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{
                  marginTop: 4,
                  padding: '11px 16px',
                  borderRadius: 10,
                  background: site.accent_color,
                  color: '#ffffff',
                  fontSize: 13.5,
                  fontWeight: 600,
                  textAlign: 'center',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}>
                  <Calendar size={15} /> Book Appointment
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
