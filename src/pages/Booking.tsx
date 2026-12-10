import React, { useEffect, useState } from 'react';
import { Calendar, Clock, CheckCircle2, Phone, Mail, ShoppingBag, Sparkles } from 'lucide-react';
import {
  getPublicBookingSite, submitPublicBooking, submitPublicOrder,
  type PublicBookingData,
} from '../lib/api';

type Mode = 'book' | 'order';

export const Booking: React.FC<{ slug?: string }> = ({ slug: propSlug }) => {
  const slug = propSlug || window.location.pathname.match(/^\/b\/([^/]+)/)?.[1] || 'booking';
  const [data, setData] = useState<PublicBookingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('book');

  const [selectedService, setSelectedService] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [appointmentDate, setAppointmentDate] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ title: string; detail: string } | null>(null);

  useEffect(() => {
    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
    const root = document.getElementById('root');
    if (root) root.style.height = 'auto';

    setLoading(true);
    getPublicBookingSite(slug)
      .then((res) => {
        setData(res);
        if (res.services.length > 0) setSelectedService(res.services[0].id);
        if (res.products.length > 0) setSelectedProduct(res.products[0].id);
        if (res.services.length === 0 && res.products.length > 0) setMode('order');
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Booking page not found.'))
      .finally(() => setLoading(false));
  }, [slug]);

  // Embed the business's webchat widget directly on the booking website
  useEffect(() => {
    const siteKey = data?.webchat_site_key;
    if (!siteKey) return;
    const existing = document.querySelector('script[data-shwari-webchat="1"]');
    if (existing) existing.remove();
    const script = document.createElement('script');
    script.src = `${window.location.origin}/api/webchat/widget.js`;
    script.async = true;
    script.setAttribute('data-site-key', siteKey);
    script.setAttribute('data-shwari-webchat', '1');
    document.body.appendChild(script);
    return () => { script.remove(); };
  }, [data?.webchat_site_key]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || (!email.trim() && !phone.trim())) {
      setSubmitError('Please enter your name and an email or phone number.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (mode === 'book') {
        if (!selectedService || !appointmentDate) {
          setSubmitError('Please select a service and preferred date & time.');
          setSubmitting(false);
          return;
        }
        const res = await submitPublicBooking(slug, {
          service_id: selectedService,
          customer_name: name.trim(),
          customer_email: email.trim() || undefined,
          customer_phone: phone.trim() || undefined,
          appointment_date: appointmentDate,
          notes: notes.trim() || undefined,
        });
        setConfirmed({
          title: 'Appointment confirmed',
          detail: `${res.appointment.service_name} on ${new Date(res.appointment.scheduled_at).toLocaleString()}`,
        });
      } else {
        if (!selectedProduct) {
          setSubmitError('Please select a product to order.');
          setSubmitting(false);
          return;
        }
        const prod = data?.products.find((p) => p.id === selectedProduct);
        const res = await submitPublicOrder(slug, {
          product_id: selectedProduct,
          quantity,
          customer_name: name.trim(),
          customer_email: email.trim() || undefined,
          customer_phone: phone.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        const totalTxt = res.order.total_amount != null ? ` (${res.order.currency} ${res.order.total_amount.toLocaleString()})` : '';
        setConfirmed({
          title: 'Order received',
          detail: `${quantity} × ${prod?.name || 'Product'}${totalTxt}`,
        });
      }
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not complete request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#090a0f', color: '#94a3b8', fontFamily: 'Inter, system-ui, sans-serif' }}>
        Loading…
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#090a0f', color: '#f1f5f9', fontFamily: 'Inter, system-ui, sans-serif', padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Page not found</h1>
          <p style={{ fontSize: 14, color: '#94a3b8' }}>{loadError || 'This booking link is not active.'}</p>
        </div>
      </div>
    );
  }

  const { business, site, services, products } = data;
  const isDark = site.theme === 'dark';
  const bg = isDark ? '#090a0f' : '#fafafa';
  const cardBg = isDark ? '#12141c' : '#ffffff';
  const border = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const text1 = isDark ? '#f8fafc' : '#0f172a';
  const text2 = isDark ? '#94a3b8' : '#64748b';
  const inputBg = isDark ? '#0b0d13' : '#f8fafc';

  if (confirmed) {
    return (
      <div style={{ minHeight: '100vh', background: bg, color: text1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ maxWidth: 440, width: '100%', background: cardBg, border: `1px solid ${border}`, borderRadius: 20, padding: 36, textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,0.08)' }}>
          <CheckCircle2 size={46} color={site.accent_color} style={{ margin: '0 auto 16px' }} />
          <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', margin: '0 0 8px' }}>{confirmed.title}</h2>
          <p style={{ fontSize: 14.5, color: text2, margin: '0 0 24px', lineHeight: 1.6 }}>
            {confirmed.detail} with <strong>{business.name}</strong>.
          </p>
          <button
            type="button"
            onClick={() => { setConfirmed(null); setNotes(''); }}
            style={{
              padding: '11px 22px', borderRadius: 10, border: 0, cursor: 'pointer',
              background: site.accent_color, color: '#fff', fontSize: 14, fontWeight: 600,
            }}
          >
            Back to {business.name}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: bg, color: text1, fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}>
      {/* Editorial Hero Header */}
      <header style={{ background: cardBg, borderBottom: `1px solid ${border}`, padding: '44px 20px 36px', textAlign: 'center' }}>
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          {site.logo_url ? (
            <img src={site.logo_url} alt={business.name} style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover', margin: '0 auto 16px', border: `1px solid ${border}` }} />
          ) : (
            <div style={{ width: 48, height: 48, borderRadius: 14, background: site.accent_color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <Sparkles size={22} />
            </div>
          )}
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: site.accent_color, marginBottom: 8 }}>
            {business.name}
          </div>
          <h1 style={{ fontSize: 'clamp(26px, 4.5vw, 38px)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.15, margin: '0 0 12px' }}>
            {site.headline}
          </h1>
          <p style={{ fontSize: 15.5, color: text2, maxWidth: 520, margin: '0 auto', lineHeight: 1.6 }}>
            {site.tagline}
          </p>
          {(site.contact_phone || site.contact_email) && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 18, fontSize: 13, color: text2, flexWrap: 'wrap' }}>
              {site.contact_phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Phone size={14} /> {site.contact_phone}</span>}
              {site.contact_email && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Mail size={14} /> {site.contact_email}</span>}
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main style={{ maxWidth: 1040, margin: '0 auto', padding: '36px 20px 80px' }}>
        {/* Mode Switcher if both services and products exist */}
        {services.length > 0 && products.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 28 }}>
            <div style={{ display: 'inline-flex', padding: 4, borderRadius: 12, background: cardBg, border: `1px solid ${border}` }}>
              <button
                type="button"
                onClick={() => setMode('book')}
                style={{
                  padding: '8px 18px', borderRadius: 8, border: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
                  background: mode === 'book' ? site.accent_color : 'transparent',
                  color: mode === 'book' ? '#fff' : text2,
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                }}
              >
                <Calendar size={14} /> Book a Service ({services.length})
              </button>
              <button
                type="button"
                onClick={() => setMode('order')}
                style={{
                  padding: '8px 18px', borderRadius: 8, border: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
                  background: mode === 'order' ? site.accent_color : 'transparent',
                  color: mode === 'order' ? '#fff' : text2,
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                }}
              >
                <ShoppingBag size={14} /> Shop Products ({products.length})
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 28, alignItems: 'start' }}>
          {/* Left: Catalogue */}
          <div style={{ display: 'grid', gap: 16 }}>
            {mode === 'book' ? (
              <>
                <h2 style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: text2, margin: 0 }}>
                  Select a service
                </h2>
                {services.length === 0 ? (
                  <div style={{ padding: 24, borderRadius: 14, background: cardBg, border: `1px solid ${border}`, color: text2, fontSize: 14 }}>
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
                            padding: '16px 18px',
                            borderRadius: 14,
                            background: cardBg,
                            border: `2px solid ${active ? site.accent_color : border}`,
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 14,
                            color: text1,
                            transition: 'border-color 0.15s ease',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 15, fontWeight: 600 }}>{s.name}</div>
                            {s.description && <div style={{ fontSize: 13, color: text2, marginTop: 4, lineHeight: 1.45 }}>{s.description}</div>}
                            {s.duration_minutes && (
                              <div style={{ fontSize: 12, color: text2, display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 8 }}>
                                <Clock size={12} /> {s.duration_minutes} min
                              </div>
                            )}
                          </div>
                          <div style={{ fontSize: 14.5, fontWeight: 700, color: site.accent_color, whiteSpace: 'nowrap' }}>
                            {s.price_amount != null ? `KES ${s.price_amount.toLocaleString()}` : (s.price_note || 'Enquire')}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <h2 style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: text2, margin: 0 }}>
                  Select a product
                </h2>
                {products.length === 0 ? (
                  <div style={{ padding: 24, borderRadius: 14, background: cardBg, border: `1px solid ${border}`, color: text2, fontSize: 14 }}>
                    No products are currently in stock.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
                    {products.map((p) => {
                      const active = selectedProduct === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedProduct(p.id)}
                          style={{
                            textAlign: 'left',
                            background: cardBg,
                            border: `2px solid ${active ? site.accent_color : border}`,
                            borderRadius: 14,
                            overflow: 'hidden',
                            cursor: 'pointer',
                            color: text1,
                            padding: 0,
                          }}
                        >
                          {p.image_url && (
                            <img src={p.image_url} alt={p.name} style={{ width: '100%', height: 140, objectFit: 'cover', display: 'block' }} />
                          )}
                          <div style={{ padding: 14 }}>
                            <div style={{ fontSize: 14.5, fontWeight: 600 }}>{p.name}</div>
                            {p.description && <div style={{ fontSize: 12.5, color: text2, marginTop: 4 }}>{p.description}</div>}
                            {p.price != null && (
                              <div style={{ fontSize: 14, fontWeight: 700, color: site.accent_color, marginTop: 8 }}>
                                {p.currency || 'KES'} {p.price.toLocaleString()}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right: Action Form */}
          <form onSubmit={handleSubmit} style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 18, padding: 26, display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 700 }}>
              {mode === 'book' ? <Calendar size={18} color={site.accent_color} /> : <ShoppingBag size={18} color={site.accent_color} />}
              {mode === 'book' ? 'Book your appointment' : 'Place your order'}
            </div>

            {submitError && (
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 13 }}>
                {submitError}
              </div>
            )}

            {mode === 'book' ? (
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                <span>Preferred date &amp; time *</span>
                <input
                  type="datetime-local"
                  required
                  value={appointmentDate}
                  onChange={(e) => setAppointmentDate(e.target.value)}
                  style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                />
              </label>
            ) : (
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                <span>Quantity *</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value || '1', 10)))}
                  style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                />
              </label>
            )}

            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
              <span>Your name *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
              />
            </label>

            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
              <span>Phone number *</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+254 700 000 000"
                style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
              />
            </label>

            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
              <span>Email address</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jane@example.com"
                style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
              />
            </label>

            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
              <span>Notes (optional)</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any special requests or delivery details…"
                style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14, resize: 'vertical' }}
              />
            </label>

            <button
              type="submit"
              disabled={submitting || (mode === 'book' ? services.length === 0 : products.length === 0)}
              style={{
                padding: '12px 18px',
                borderRadius: 10,
                border: 0,
                background: site.accent_color,
                color: '#ffffff',
                fontSize: 14.5,
                fontWeight: 600,
                cursor: submitting ? 'wait' : 'pointer',
                opacity: submitting ? 0.65 : 1,
              }}
            >
              {submitting ? 'Submitting…' : mode === 'book' ? 'Confirm booking' : 'Place order'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
