import React, { useEffect, useState } from 'react';
import { Calendar, Clock, CheckCircle2, Phone, Mail, ShoppingBag } from 'lucide-react';
import { getPublicBookingSite, submitPublicBooking, type PublicBookingData } from '../lib/api';

export const Booking: React.FC<{ slug?: string }> = ({ slug: propSlug }) => {
  const slug = propSlug || window.location.pathname.match(/^\/b\/([^/]+)/)?.[1] || 'booking';
  const [data, setData] = useState<PublicBookingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedService, setSelectedService] = useState('');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ service_name: string; scheduled_at: string } | null>(null);

  useEffect(() => {
    // Allow scrolling on public booking page
    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
    const root = document.getElementById('root');
    if (root) root.style.height = 'auto';

    setLoading(true);
    getPublicBookingSite(slug)
      .then((res) => {
        setData(res);
        if (res.services.length > 0) setSelectedService(res.services[0].id);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Booking page not found.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService || !appointmentDate || !name.trim() || (!email.trim() && !phone.trim())) {
      setSubmitError('Please select a service, date/time, your name, and an email or phone number.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitPublicBooking(slug, {
        service_id: selectedService,
        customer_name: name.trim(),
        customer_email: email.trim() || undefined,
        customer_phone: phone.trim() || undefined,
        appointment_date: appointmentDate,
        notes: notes.trim() || undefined,
      });
      setConfirmed(res.appointment);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not complete booking. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0b0c10', color: '#94a3b8', fontFamily: 'Inter, system-ui, sans-serif' }}>
        Loading booking page…
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0b0c10', color: '#f1f5f9', fontFamily: 'Inter, system-ui, sans-serif', padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Page not found</h1>
          <p style={{ fontSize: 14, color: '#94a3b8' }}>{loadError || 'This booking link is not active.'}</p>
        </div>
      </div>
    );
  }

  const { business, site, services, products } = data;
  const isDark = site.theme === 'dark';
  const bg = isDark ? '#0b0c10' : '#f8fafc';
  const cardBg = isDark ? '#141720' : '#ffffff';
  const border = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.09)';
  const text1 = isDark ? '#f8fafc' : '#0f172a';
  const text2 = isDark ? '#94a3b8' : '#475569';
  const inputBg = isDark ? '#0f1118' : '#f8fafc';

  if (confirmed) {
    return (
      <div style={{ minHeight: '100vh', background: bg, color: text1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ maxWidth: 440, width: '100%', background: cardBg, border: `1px solid ${border}`, borderRadius: 16, padding: 32, textAlign: 'center' }}>
          <CheckCircle2 size={44} color={site.accent_color} style={{ margin: '0 auto 14px' }} />
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 8px' }}>Booking confirmed</h2>
          <p style={{ fontSize: 14, color: text2, margin: '0 0 20px', lineHeight: 1.6 }}>
            Your appointment for <strong>{confirmed.service_name}</strong> with <strong>{business.name}</strong> is scheduled for{' '}
            <strong>{new Date(confirmed.scheduled_at).toLocaleString()}</strong>.
          </p>
          <button
            type="button"
            onClick={() => { setConfirmed(null); setNotes(''); }}
            style={{
              padding: '10px 20px', borderRadius: 10, border: 0, cursor: 'pointer',
              background: site.accent_color, color: '#fff', fontSize: 14, fontWeight: 600,
            }}
          >
            Book another appointment
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: bg, color: text1, fontFamily: 'Inter, system-ui, sans-serif' }}>
      {/* Header */}
      <header style={{ background: cardBg, borderBottom: `1px solid ${border}`, padding: '32px 20px', textAlign: 'center' }}>
        <div style={{ maxWidth: 760, margin: '0 auto' }}>
          {site.logo_url && (
            <img src={site.logo_url} alt={business.name} style={{ width: 60, height: 60, borderRadius: 14, objectFit: 'cover', margin: '0 auto 14px' }} />
          )}
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: site.accent_color, marginBottom: 6 }}>
            {business.name}
          </div>
          <h1 style={{ fontSize: 'clamp(24px, 4vw, 34px)', fontWeight: 800, letterSpacing: '-0.025em', margin: '0 0 10px' }}>
            {site.headline}
          </h1>
          <p style={{ fontSize: 15, color: text2, maxWidth: 520, margin: '0 auto', lineHeight: 1.6 }}>
            {site.tagline}
          </p>
          {(site.contact_phone || site.contact_email) && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 16, fontSize: 13, color: text2, flexWrap: 'wrap' }}>
              {site.contact_phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Phone size={14} /> {site.contact_phone}</span>}
              {site.contact_email && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Mail size={14} /> {site.contact_email}</span>}
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 20px 64px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 28, alignItems: 'start' }}>
        {/* Services & Products */}
        <div style={{ display: 'grid', gap: 24 }}>
          <section>
            <h2 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: text2, marginBottom: 12 }}>
              Select a service
            </h2>
            {services.length === 0 ? (
              <div style={{ padding: 24, borderRadius: 12, background: cardBg, border: `1px solid ${border}`, color: text2, fontSize: 14 }}>
                No services are currently listed.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {services.map((s) => {
                  const active = selectedService === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedService(s.id)}
                      style={{
                        textAlign: 'left',
                        padding: '14px 16px',
                        borderRadius: 12,
                        background: cardBg,
                        border: `2px solid ${active ? site.accent_color : border}`,
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        color: text1,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 600 }}>{s.name}</div>
                        {s.description && <div style={{ fontSize: 13, color: text2, marginTop: 3 }}>{s.description}</div>}
                        {s.duration_minutes && (
                          <div style={{ fontSize: 12, color: text2, display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 6 }}>
                            <Clock size={12} /> {s.duration_minutes} min
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: site.accent_color, whiteSpace: 'nowrap' }}>
                        {s.price_amount != null ? `KES ${s.price_amount.toLocaleString()}` : (s.price_note || 'Enquire')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {site.show_products && products.length > 0 && (
            <section>
              <h2 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: text2, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShoppingBag size={14} /> Products
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                {products.map((p) => (
                  <div key={p.id} style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 12, overflow: 'hidden' }}>
                    {p.image_url && (
                      <img src={p.image_url} alt={p.name} style={{ width: '100%', height: 130, objectFit: 'cover', display: 'block' }} />
                    )}
                    <div style={{ padding: 12 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</div>
                      {p.price != null && (
                        <div style={{ fontSize: 13, fontWeight: 700, color: site.accent_color, marginTop: 4 }}>
                          {p.currency || 'KES'} {p.price.toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Booking Form */}
        <form onSubmit={handleSubmit} style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 16, padding: 24, display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 700 }}>
            <Calendar size={18} color={site.accent_color} /> Book your appointment
          </div>

          {submitError && (
            <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 13 }}>
              {submitError}
            </div>
          )}

          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
            <span>Preferred date &amp; time *</span>
            <input
              type="datetime-local"
              required
              value={appointmentDate}
              onChange={(e) => setAppointmentDate(e.target.value)}
              style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
            />
          </label>

          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
            <span>Your name *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Doe"
              style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
            />
          </label>

          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
            <span>Phone number *</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+254 700 000 000"
              style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
            />
          </label>

          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
            <span>Email address</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
            />
          </label>

          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
            <span>Notes (optional)</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any special requests or details…"
              style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14, resize: 'vertical' }}
            />
          </label>

          <button
            type="submit"
            disabled={submitting || services.length === 0}
            style={{
              padding: '12px 18px',
              borderRadius: 10,
              border: 0,
              background: site.accent_color,
              color: '#ffffff',
              fontSize: 14.5,
              fontWeight: 600,
              cursor: submitting ? 'wait' : 'pointer',
              opacity: submitting || services.length === 0 ? 0.65 : 1,
            }}
          >
            {submitting ? 'Confirming…' : 'Confirm booking'}
          </button>
        </form>
      </main>
    </div>
  );
};
