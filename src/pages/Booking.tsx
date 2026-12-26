import React, { useEffect, useState } from 'react';
import { Calendar, Clock, CheckCircle2, Phone, Mail, ShoppingBag, Sparkles, ArrowRight, Menu, X } from 'lucide-react';
import {
  getPublicBookingSite, submitPublicBooking, submitPublicOrder,
  type PublicBookingData,
} from '../lib/api';
import { useDisplayCurrency } from '../lib/useDisplayCurrency';
import { DISPLAY_CURRENCIES, canConvert, showPrice } from '../shared/currency';
import { dollarPrice } from '../shared/pricing';

type Mode = 'book' | 'order';
type PageTab = 'home' | 'services' | 'products' | 'gallery' | 'detail' | 'checkout';

function site_cta(st?: { cta_label?: string; booking_unit?: string }) {
  if (st?.cta_label) return st.cta_label;
  switch (st?.booking_unit) {
    case 'days': return 'Reserve your stay';
    case 'hours': return 'Reserve a vehicle';
    case 'sessions': return 'Book a session';
    case 'flexible': return 'Request a quote';
    default: return 'Book a service';
  }
}

function ItemMedia({
  imageUrl, videoUrl, gallery, alt, border, fullGallery = false,
}: {
  imageUrl?: string | null;
  videoUrl?: string | null;
  gallery?: Array<{ url: string; kind: 'image' | 'video' }>;
  alt: string;
  border: string;
  fullGallery?: boolean;
}) {
  const items: Array<{ url: string; kind: 'image' | 'video' }> = [];
  if (imageUrl) items.push({ url: imageUrl, kind: 'image' });
  if (videoUrl) items.push({ url: videoUrl, kind: 'video' });
  if (Array.isArray(gallery)) {
    for (const g of gallery) {
      if (g?.url && !items.some((x) => x.url === g.url)) items.push(g);
    }
  }
  const [idx, setIdx] = useState(0);
  if (items.length === 0) return null;
  const cur = items[idx] ?? items[0];

  return (
    <div>
      {cur.kind === 'video' ? (
        <video
          src={cur.url}
          controls
          muted
          playsInline
          style={{ width: '100%', height: fullGallery ? 'auto' : 240, maxHeight: fullGallery ? 540 : 240, objectFit: 'cover', background: '#000', display: 'block' }}
        />
      ) : (
        <img
          src={cur.url}
          alt={alt}
          style={{ width: '100%', height: fullGallery ? 'auto' : 240, maxHeight: fullGallery ? 540 : 240, objectFit: 'cover', display: 'block' }}
        />
      )}
      {items.length > 1 && (
        fullGallery ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10, padding: 14 }}>
            {items.map((m, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setIdx(i)}
                style={{
                  height: 120, borderRadius: 10, overflow: 'hidden', padding: 0, cursor: 'pointer',
                  border: i === idx ? '2px solid currentColor' : `1px solid ${border}`,
                }}
              >
                {m.kind === 'video'
                  ? <video src={m.url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted />
                  : <img src={m.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </button>
            ))}
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, padding: '8px 12px 0', overflowX: 'auto' }}>
            {items.map((m, i) => (
              <button
                key={i}
                type="button"
                onClick={(e) => { e.stopPropagation(); setIdx(i); }}
                style={{
                  width: 44, height: 44, borderRadius: 6, overflow: 'hidden', padding: 0, cursor: 'pointer',
                  border: i === idx ? '2px solid currentColor' : `1px solid ${border}`, flexShrink: 0,
                }}
              >
                {m.kind === 'video'
                  ? <video src={m.url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted />
                  : <img src={m.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

export const Booking: React.FC<{ slug?: string }> = ({ slug: propSlug }) => {
  const slug = propSlug || window.location.pathname.match(/^\/b\/([^/]+)/)?.[1] || 'booking';
  const [data, setData] = useState<PublicBookingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('book');
  const [page, setPage] = useState<PageTab>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<{ kind: 'service' | 'product'; id: string } | null>(null);

  const [selectedService, setSelectedService] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [appointmentDate, setAppointmentDate] = useState('');
  const [checkoutDate, setCheckoutDate] = useState('');
  const [guests, setGuests] = useState(1);
  const [location, setLocation] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ title: string; detail: string; payUrl?: string | null; meetLink?: string | null } | null>(null);

  const { rates, currency, choose } = useDisplayCurrency();

  // Public page scrolls the document; restore the app's scroll lock on leave.
  useEffect(() => {
    const body = document.body;
    const root = document.getElementById('root');
    const prev = { o: body.style.overflow, h: body.style.height, r: root?.style.height ?? '' };
    body.style.overflow = 'auto';
    body.style.height = 'auto';
    if (root) root.style.height = 'auto';
    return () => {
      body.style.overflow = prev.o;
      body.style.height = prev.h;
      if (root) root.style.height = prev.r;
    };
  }, []);

  useEffect(() => {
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

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const unit = data?.site.booking_unit;
  const isRange = unit === 'days' || unit === 'hours';
  const unitWord = unit === 'days' ? 'night' : 'hour';
  const units = (() => {
    if (!isRange || !appointmentDate || !checkoutDate) return 0;
    const ms = new Date(checkoutDate).getTime() - new Date(appointmentDate).getTime();
    if (!(ms > 0)) return 0;
    return unit === 'days' ? Math.max(1, Math.round(ms / 86400000)) : Math.max(1, Math.ceil(ms / 3600000));
  })();

  /** What a service costs: in shillings, unless it has a set dollar price and the visitor is not viewing shillings. */
  const quote = (s: { name: string; price_amount: number | null }): { amount: number; from: string } => {
    const usd = canConvert('KES', currency, rates) ? dollarPrice(data?.business.slug ?? slug, s.name) : null;
    return usd != null ? { amount: usd, from: 'USD' } : { amount: s.price_amount ?? 0, from: 'KES' };
  };

  const heroCta = site_cta(data?.site);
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
        const svc = data?.services.find((s) => s.id === selectedService);
        const isEnquiry = svc?.booking_mode === 'enquiry';
        if (!selectedService || (!isEnquiry && !appointmentDate)) {
          setSubmitError('Please select a service and preferred date & time.');
          setSubmitting(false);
          return;
        }
        const st = data!.site;
        if (isRange) {
          if (!checkoutDate || units === 0) {
            setSubmitError(`Please choose an ${unit === 'days' ? 'check-out' : 'return'} date after the ${unit === 'days' ? 'check-in' : 'pickup'}.`);
            setSubmitting(false);
            return;
          }
          if (units < (st.min_units || 1)) {
            setSubmitError(`Minimum booking is ${st.min_units} ${unitWord}${(st.min_units || 1) > 1 ? 's' : ''}.`);
            setSubmitting(false);
            return;
          }
        }
        if ((svc as { online_meeting?: boolean } | undefined)?.online_meeting && !email.trim()) {
          setSubmitError('This is an online meeting. Please add your email so we can send you the link.');
          setSubmitting(false);
          return;
        }
        const noteParts: string[] = [];
        if (isRange) noteParts.push(`${unit === 'days' ? 'Check-out' : 'Return'}: ${checkoutDate} (${units} ${unitWord}${units > 1 ? 's' : ''})`);
        if (st.ask_guests) noteParts.push(`${st.guests_label || 'Guests'}: ${guests}`);
        if (st.ask_location && location.trim()) noteParts.push(`${st.location_label || 'Location'}: ${location.trim()}`);
        // Say what was quoted: the booking itself only knows the shilling price.
        const q = svc && svc.price_amount != null ? quote(svc) : null;
        const inDollars = q?.from === 'USD';
        if (q && inDollars) noteParts.push(`Price shown: USD ${q.amount.toLocaleString()}`);
        if (notes.trim()) noteParts.push(notes.trim());
        const extraNote = noteParts.join(' | ');
        const booking = {
          service_id: selectedService,
          customer_name: name.trim(),
          customer_email: email.trim() || undefined,
          customer_phone: phone.trim() || undefined,
          appointment_date: appointmentDate || new Date().toISOString(),
          end_date: isRange ? checkoutDate : undefined,
          notes: extraNote || undefined,
        };
        const res = await submitPublicBooking(slug, booking);
        const meetLink = (res as { meet_link?: string | null }).meet_link;
        setConfirmed({
          title: isEnquiry ? 'Enquiry sent' : svc?.booking_mode === 'consultation' ? 'Consultation requested' : 'Appointment confirmed',
          detail: isEnquiry
            ? `Your enquiry for ${res.appointment.service_name} has been received`
            : `${res.appointment.service_name} on ${new Date(res.appointment.scheduled_at).toLocaleString()}`,
          meetLink,
          // The online payment link charges the shilling price, so it is not offered on a dollar quote.
          payUrl: inDollars ? null : res.pay_url,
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
          detail: `${quantity} × ${prod?.name || 'Product'}${totalTxt}${res.invoice_sent ? ' — Invoice & payment details sent to your email.' : ''}`,
          payUrl: res.pay_url,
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
  // Service prices are in shillings; a product carries its own currency.
  const baseCurrency = services.length > 0 ? 'KES' : (products[0]?.currency || 'KES');
  const currencyOptions = [...new Set<string>([baseCurrency, ...DISPLAY_CURRENCIES])];
  const money = (amount: number, from?: string | null) => showPrice(amount, from || 'KES', currency, rates);
  const serviceMoney = (s: { name: string; price_amount: number | null }, qty = 1) => {
    const q = quote(s);
    return money(q.amount * qty, q.from);
  };
  const anyConverted = services.some((s) => s.price_amount != null && canConvert(quote(s).from, currency, rates))
    || products.some((p) => p.price != null && canConvert(p.currency || 'KES', currency, rates));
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
          {confirmed.meetLink && (
            <p style={{ margin: '16px 0', wordBreak: 'break-all' }}>
              Join on Google Meet: <a href={confirmed.meetLink}>{confirmed.meetLink}</a>
            </p>
          )}
          {confirmed.payUrl && (
            <p style={{ margin: '16px 0' }}>
              <a href={confirmed.payUrl} style={{ display: 'inline-block', background: '#111827', color: '#fff', padding: '12px 22px', borderRadius: 8, fontWeight: 600, textDecoration: 'none' }}>
                Pay now with M-Pesa or card
              </a>
            </p>
          )}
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
      <style>{`
        .bw-card { transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease; }
        .bw-card:hover { transform: translateY(-4px); box-shadow: 0 18px 40px rgba(0,0,0,0.14); }
        .bw-card img { transition: transform .4s ease; }
        .bw-card:hover img { transform: scale(1.04); }
        .bw-search { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0; align-items: stretch; }
        .bw-search > label { padding: 12px 18px; text-align: left; display: grid; gap: 2px; border-right: 1px solid rgba(128,128,128,0.25); }
        .bw-search > label:last-of-type { border-right: 0; }
        @media (max-width: 640px) { .bw-search > label { border-right: 0; border-bottom: 1px solid rgba(128,128,128,0.25); } .bw-search > button { grid-column: 1 / -1; } }
        .bw-search > label:nth-last-of-type(1) { border-right: 0; }
        .bw-nav-desktop { display: flex; align-items: center; gap: 22px; }
        .bw-nav-mobile { display: none; position: relative; }
        @media (max-width: 768px) {
          .bw-nav-desktop { display: none; }
          .bw-nav-mobile { display: block; }
        }
      `}</style>
      {/* Sticky Navbar */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 40,
        background: isDark ? 'rgba(9,10,15,0.85)' : 'rgba(255,255,255,0.85)',
        backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
        borderBottom: `1px solid ${border}`,
      }}>
        <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 20px', height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700, fontSize: 16 }}>
            {site.logo_url ? (
              <img src={site.logo_url} alt={business.name} style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 8, objectFit: 'cover' }} />
            ) : (
              <div style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 8, background: site.accent_color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Sparkles size={16} />
              </div>
            )}
            <span>{business.name}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Desktop inline nav */}
          <div className="bw-nav-desktop" style={{ fontSize: 13.5, fontWeight: 500 }}>
            {(['home', 'services', 'products', 'gallery'] as PageTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPage(tab)}
                style={{
                  background: 'none', border: 0, cursor: 'pointer', textTransform: 'capitalize',
                  color: page === tab ? site.accent_color : text2,
                  fontWeight: page === tab ? 700 : 500,
                }}
              >
                {tab}
              </button>
            ))}
            <button
              type="button"
              onClick={() => { setMode('book'); setPage('checkout'); }}
              style={{
                padding: '8px 16px', borderRadius: 8, border: 0, cursor: 'pointer',
                background: site.accent_color, color: '#fff', fontWeight: 600, fontSize: 13,
              }}
            >
              Book now
            </button>
          </div>

          {rates && (
            <select
              aria-label="Show prices in"
              value={currency ?? baseCurrency}
              onChange={(e) => choose(e.target.value)}
              style={{
                padding: '8px 10px', borderRadius: 10, border: `1px solid ${border}`, flexShrink: 0,
                background: cardBg, color: text1, fontFamily: 'inherit', fontSize: 13.5, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {currencyOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}

          {/* Mobile dropdown nav */}
          <div className="bw-nav-mobile">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Navigation menu"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 8,
                padding: '8px 14px', borderRadius: 10, border: `1px solid ${border}`,
                background: cardBg, color: text1, fontSize: 13.5, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {menuOpen ? <X size={16} /> : <Menu size={16} />}
              <span style={{ textTransform: 'capitalize' }}>{page}</span>
            </button>
            {menuOpen && (
              <div style={{
                position: 'absolute', right: 0, top: 'calc(100% + 8px)', minWidth: 190,
                background: cardBg, border: `1px solid ${border}`, borderRadius: 12,
                boxShadow: '0 16px 40px rgba(0,0,0,0.18)', padding: 6, display: 'grid', gap: 2, zIndex: 50,
              }}>
                {(['home', 'services', 'products', 'gallery'] as PageTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => { setPage(tab); setMenuOpen(false); }}
                    style={{
                      textAlign: 'left', padding: '9px 12px', borderRadius: 8, border: 0, cursor: 'pointer',
                      background: page === tab ? site.accent_color : 'transparent',
                      color: page === tab ? '#fff' : text1, fontSize: 13.5, fontWeight: 600,
                      textTransform: 'capitalize',
                    }}
                  >
                    {tab}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => { setMode('book'); setPage('checkout'); setMenuOpen(false); }}
                  style={{
                    textAlign: 'left', padding: '9px 12px', borderRadius: 8, border: 0, cursor: 'pointer',
                    background: 'transparent', color: site.accent_color, fontSize: 13.5, fontWeight: 700,
                  }}
                >
                  Book now →
                </button>
              </div>
            )}
          </div>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      {page === 'home' && (
      <section style={{
        position: 'relative',
        width: '100%',
        minHeight: site.hero_image_url ? 440 : 'auto',
        display: 'flex',
        alignItems: 'center',
        background: site.hero_image_url
          ? `linear-gradient(to bottom, rgba(9,10,15,0.55), rgba(9,10,15,0.82)), url("${site.hero_image_url}") center/cover no-repeat`
          : undefined,
        color: site.hero_image_url ? '#ffffff' : text1,
      }}>
        <div style={{ maxWidth: 1120, width: '100%', margin: '0 auto', padding: '64px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: site.hero_image_url ? '#e2e8f0' : site.accent_color, marginBottom: 12 }}>
            {business.name}
          </div>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 52px)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.1, margin: '0 auto 16px', maxWidth: 760 }}>
            {site.headline}
          </h1>
          <p style={{ fontSize: 17, color: site.hero_image_url ? 'rgba(255,255,255,0.86)' : text2, lineHeight: 1.65, margin: '0 auto 28px', maxWidth: 580 }}>
            {site.tagline}
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => { setMode('book'); setPage('checkout'); }}
              style={{
                padding: '13px 26px', borderRadius: 10, border: 0, cursor: 'pointer',
                background: site.accent_color, color: '#fff', fontSize: 15, fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', gap: 8,
              }}
            >
              {heroCta} <ArrowRight size={16} />
            </button>
            {products.length > 0 && (
              <button
                type="button"
                onClick={() => scrollTo('products-sec')}
                style={{
                  padding: '13px 24px', borderRadius: 10,
                  border: `1px solid ${site.hero_image_url ? 'rgba(255,255,255,0.35)' : border}`,
                  cursor: 'pointer',
                  background: site.hero_image_url ? 'rgba(255,255,255,0.12)' : cardBg,
                  color: site.hero_image_url ? '#ffffff' : text1,
                  fontSize: 15, fontWeight: 600,
                }}
              >
                Browse products
              </button>
            )}
          </div>
          {services.length > 0 && unit !== 'flexible' && (
            <div
              className="bw-search"
              style={{
                margin: '34px auto 0', maxWidth: 820, borderRadius: 18, overflow: 'hidden',
                background: cardBg, color: text1, border: `1px solid ${border}`, boxShadow: '0 24px 60px rgba(0,0,0,0.25)',
              }}
            >
              <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: text2 }}>
                {unit === 'days' ? 'Check-in' : unit === 'hours' ? 'Pickup' : 'When'}
                <input
                  type={unit === 'days' ? 'date' : 'datetime-local'}
                  value={appointmentDate}
                  onChange={(e) => setAppointmentDate(e.target.value)}
                  style={{ border: 0, background: 'transparent', color: text1, fontSize: 14, fontWeight: 500, padding: 0, outline: 'none' }}
                />
              </label>
              {isRange && (
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: text2 }}>
                  {unit === 'days' ? 'Check-out' : 'Return'}
                  <input
                    type={unit === 'days' ? 'date' : 'datetime-local'}
                    min={appointmentDate || undefined}
                    value={checkoutDate}
                    onChange={(e) => setCheckoutDate(e.target.value)}
                    style={{ border: 0, background: 'transparent', color: text1, fontSize: 14, fontWeight: 500, padding: 0, outline: 'none' }}
                  />
                </label>
              )}
              {site.ask_guests && (
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: text2 }}>
                  {site.guests_label || 'Guests'}
                  <input
                    type="number" min={1} max={site.max_guests || 10} value={guests}
                    onChange={(e) => setGuests(Math.min(site.max_guests || 10, Math.max(1, parseInt(e.target.value || '1', 10))))}
                    style={{ border: 0, background: 'transparent', color: text1, fontSize: 14, fontWeight: 500, padding: 0, outline: 'none', width: '100%' }}
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => { setMode('book'); setPage('checkout'); }}
                style={{ border: 0, cursor: 'pointer', background: site.accent_color, color: '#fff', fontSize: 14, fontWeight: 700, padding: '14px 22px' }}
              >
                {unit === 'days' || unit === 'hours' ? 'Check availability' : 'Continue'}
              </button>
            </div>
          )}
        </div>
      </section>
      )}

      {/* Services Visual Grid */}
      {(page === 'home' || page === 'services') && services.length > 0 && (
        <section id="services-sec" style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 20px' }}>
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: site.accent_color }}>Services</div>
            <h2 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', margin: '4px 0 0' }}>{unit === 'days' ? 'Choose your stay' : unit === 'hours' ? 'Choose your ride' : unit === 'flexible' ? 'What we can do for you' : 'What we offer'}</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 18 }}>
            {services.map((s) => {
              const active = mode === 'book' && selectedService === s.id;
              const hasMedia = !!(s.image_url || s.video_url || (s.gallery && s.gallery.length));
              return (
                <div
                  key={s.id}
                  className="bw-card"
                  onClick={() => { setDetailItem({ kind: 'service', id: s.id }); setPage('detail'); }}
                  style={{
                    background: cardBg, border: `1.5px solid ${active ? site.accent_color : border}`,
                    borderRadius: 20, overflow: 'hidden', display: 'flex', flexDirection: 'column', cursor: 'pointer',
                  }}
                >
                  <div style={{ position: 'relative', overflow: 'hidden' }}>
                    <ItemMedia imageUrl={s.image_url} videoUrl={s.video_url} gallery={s.gallery} alt={s.name} border={border} />
                    {s.price_amount != null && hasMedia && (
                      <span style={{ position: 'absolute', left: 12, bottom: 12, padding: '6px 12px', borderRadius: 999, background: 'rgba(9,10,15,0.78)', color: '#fff', fontSize: 13, fontWeight: 700, backdropFilter: 'blur(6px)', pointerEvents: 'none' }}>
                        {serviceMoney(s)}{isRange ? ` / ${unitWord}` : ''}
                      </span>
                    )}
                  </div>
                  <div style={{ padding: 18, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{s.name}</h3>
                        {(s.price_amount == null || !hasMedia) && (
                          <span style={{ fontSize: 13, fontWeight: 700, color: site.accent_color, whiteSpace: 'nowrap' }}>
                            {s.price_amount != null ? `${serviceMoney(s)}${isRange ? ` / ${unitWord}` : ''}` : (s.price_note || 'Enquire')}
                          </span>
                        )}
                      </div>
                      {s.description && <p style={{ fontSize: 13.5, color: text2, margin: '8px 0 0', lineHeight: 1.5 }}>{s.description}</p>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTop: `1px solid ${border}` }}>
                      <span style={{ fontSize: 12.5, color: text2, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Clock size={13} /> {isRange ? (site.min_units && site.min_units > 1 ? `Min ${site.min_units} ${unitWord}s` : 'Flexible dates') : s.duration_minutes ? `${s.duration_minutes} min` : 'Flexible'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setMode('book'); setSelectedService(s.id); setPage('checkout'); }}
                        style={{
                          padding: '8px 16px', borderRadius: 8, border: 0, cursor: 'pointer',
                          background: site.accent_color, color: '#fff', fontSize: 12.5, fontWeight: 600,
                        }}
                      >
                        {site.cta_label || (unit === 'days' ? 'Reserve' : unit === 'flexible' ? 'Enquire' : 'Book this')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Products Visual Grid */}
      {(page === 'home' || page === 'products') && products.length > 0 && (
        <section id="products-sec" style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 20px' }}>
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: site.accent_color }}>Catalogue</div>
            <h2 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', margin: '4px 0 0' }}>Products</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 18 }}>
            {products.map((p) => {
              const active = mode === 'order' && selectedProduct === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => { setDetailItem({ kind: 'product', id: p.id }); setPage('detail'); }}
                  style={{
                    background: cardBg, border: `2px solid ${active ? site.accent_color : border}`,
                    borderRadius: 16, overflow: 'hidden', display: 'flex', flexDirection: 'column', cursor: 'pointer',
                  }}
                >
                  <ItemMedia imageUrl={p.image_url} videoUrl={p.video_url} gallery={p.gallery} alt={p.name} border={border} />
                  <div style={{ padding: 16, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>{p.name}</h3>
                      {p.description && <p style={{ fontSize: 13, color: text2, margin: '6px 0 0', lineHeight: 1.45 }}>{p.description}</p>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTop: `1px solid ${border}` }}>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: site.accent_color }}>
                        {p.price != null ? money(p.price, p.currency) : 'Enquire'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setMode('order'); setSelectedProduct(p.id); setPage('checkout'); }}
                        style={{
                          padding: '8px 16px', borderRadius: 8, border: 0, cursor: 'pointer',
                          background: site.accent_color, color: '#fff', fontSize: 12.5, fontWeight: 600,
                        }}
                      >
                        Order
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Gallery Section */}
      {(page === 'home' || page === 'gallery') && (() => {
        const galleryItems: Array<{ url: string; kind: 'image' | 'video'; label: string }> = [];
        for (const s of services) {
          if (s.image_url) galleryItems.push({ url: s.image_url, kind: 'image', label: s.name });
          if (s.video_url) galleryItems.push({ url: s.video_url, kind: 'video', label: s.name });
          if (Array.isArray(s.gallery)) {
            for (const g of s.gallery) if (g?.url) galleryItems.push({ ...g, label: s.name });
          }
        }
        for (const p of products) {
          if (p.image_url) galleryItems.push({ url: p.image_url, kind: 'image', label: p.name });
          if (p.video_url) galleryItems.push({ url: p.video_url, kind: 'video', label: p.name });
          if (Array.isArray(p.gallery)) {
            for (const g of p.gallery) if (g?.url) galleryItems.push({ ...g, label: p.name });
          }
        }
        return (
          <section id="gallery-sec" style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 20px' }}>
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: site.accent_color }}>Showcase</div>
              <h2 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', margin: '4px 0 0' }}>Gallery</h2>
            </div>
            {galleryItems.length === 0 ? (
              <div style={{ padding: 28, borderRadius: 14, background: cardBg, border: `1px solid ${border}`, color: text2, fontSize: 14, textAlign: 'center' }}>
                Photos and videos of our products and services will appear here.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14 }}>
                {galleryItems.map((item, i) => (
                  <div key={i} style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 14, overflow: 'hidden' }}>
                    {item.kind === 'video' ? (
                      <video src={item.url} controls muted playsInline style={{ width: '100%', height: 200, objectFit: 'cover', background: '#000', display: 'block' }} />
                    ) : (
                      <img src={item.url} alt={item.label} style={{ width: '100%', height: 200, objectFit: 'cover', display: 'block' }} />
                    )}
                    <div style={{ padding: '10px 12px', fontSize: 13, fontWeight: 600 }}>{item.label}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Item Detail Page */}
      {page === 'detail' && detailItem && (() => {
        const svc = detailItem.kind === 'service' ? services.find((s) => s.id === detailItem.id) : null;
        const prod = detailItem.kind === 'product' ? products.find((p) => p.id === detailItem.id) : null;
        const item = svc || prod;
        if (!item) return null;
        return (
          <section style={{ maxWidth: 880, margin: '0 auto', padding: '32px 20px 64px' }}>
            <button
              type="button"
              onClick={() => setPage(detailItem.kind === 'service' ? 'services' : 'products')}
              style={{ background: 'none', border: 0, color: text2, cursor: 'pointer', fontSize: 13.5, fontWeight: 600, marginBottom: 16 }}
            >
              ← Back to {detailItem.kind === 'service' ? 'Services' : 'Products'}
            </button>
            <div style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 20, overflow: 'hidden' }}>
              <ItemMedia imageUrl={item.image_url} videoUrl={item.video_url} gallery={item.gallery} alt={item.name} border={border} fullGallery />
              <div style={{ padding: 28, display: 'grid', gap: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: 26, fontWeight: 800, margin: 0 }}>{item.name}</h2>
                  <span style={{ fontSize: 20, fontWeight: 700, color: site.accent_color }}>
                    {svc
                      ? (svc.price_amount != null ? serviceMoney(svc) : (svc.price_note || 'Enquire'))
                      : (prod?.price != null ? money(prod.price, prod.currency) : 'Enquire')}
                  </span>
                </div>
                {item.description && <p style={{ fontSize: 15, color: text2, lineHeight: 1.65, margin: 0 }}>{item.description}</p>}
                {svc?.duration_minutes && (
                  <div style={{ fontSize: 13.5, color: text2, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Clock size={14} /> Duration: {svc.duration_minutes} minutes
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (svc) { setMode('book'); setSelectedService(svc.id); }
                    else if (prod) { setMode('order'); setSelectedProduct(prod.id); }
                    setPage('checkout');
                  }}
                  style={{
                    padding: '13px 24px', borderRadius: 10, border: 0, cursor: 'pointer',
                    background: site.accent_color, color: '#fff', fontSize: 15, fontWeight: 600,
                    justifySelf: 'start',
                  }}
                >
                  {svc ? 'Book this service' : 'Order this product'}
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Booking / Order Form Section (Dedicated Checkout Page) */}
      {page === 'checkout' && (
      <section id="action-sec" style={{ maxWidth: 640, margin: '24px auto 0', padding: '24px 20px 64px' }}>
        <form onSubmit={handleSubmit} style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 20, padding: 28, display: 'grid', gap: 16, boxShadow: '0 16px 40px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18, fontWeight: 700 }}>
              {mode === 'book' ? <Calendar size={20} color={site.accent_color} /> : <ShoppingBag size={20} color={site.accent_color} />}
              {mode === 'book' ? 'Complete your booking' : 'Complete your order'}
            </div>
            {services.length > 0 && products.length > 0 && (
              <div style={{ display: 'inline-flex', padding: 3, borderRadius: 10, background: inputBg, border: `1px solid ${border}` }}>
                <button
                  type="button"
                  onClick={() => setMode('book')}
                  style={{
                    padding: '5px 12px', borderRadius: 7, border: 0, cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                    background: mode === 'book' ? site.accent_color : 'transparent',
                    color: mode === 'book' ? '#fff' : text2,
                  }}
                >
                  Service
                </button>
                <button
                  type="button"
                  onClick={() => setMode('order')}
                  style={{
                    padding: '5px 12px', borderRadius: 7, border: 0, cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                    background: mode === 'order' ? site.accent_color : 'transparent',
                    color: mode === 'order' ? '#fff' : text2,
                  }}
                >
                  Product
                </button>
              </div>
            )}
          </div>

          {submitError && (
            <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 13 }}>
              {submitError}
            </div>
          )}

          {mode === 'book' ? (
            <>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                <span>Service *</span>
                <select
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                  style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.price_amount != null ? `— ${serviceMoney(s)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {(() => {
                const svc = services.find((s) => s.id === selectedService);
                const isEnquiry = svc?.booking_mode === 'enquiry' || site.booking_unit === 'flexible';
                const isDays = isRange;
                const isConsult = svc?.booking_mode === 'consultation';
                if (isDays) {
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                        <span>{unit === 'hours' ? 'Pickup *' : 'Check-in *'}</span>
                        <input
                          type={unit === 'hours' ? 'datetime-local' : 'date'}
                          required
                          value={appointmentDate}
                          onChange={(e) => setAppointmentDate(e.target.value)}
                          style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                        />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                        <span>{unit === 'hours' ? 'Return *' : 'Check-out *'}</span>
                        <input
                          type={unit === 'hours' ? 'datetime-local' : 'date'}
                          min={appointmentDate || undefined}
                          required
                          value={checkoutDate}
                          onChange={(e) => setCheckoutDate(e.target.value)}
                          style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                        />
                      </label>
                    </div>
                  );
                }
                return (
                  <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                    <span>
                      {isEnquiry ? 'Preferred date & time (optional)' : isConsult ? 'Preferred consultation date & time *' : 'Preferred date & time *'}
                    </span>
                    <input
                      type="datetime-local"
                      required={!isEnquiry}
                      value={appointmentDate}
                      onChange={(e) => setAppointmentDate(e.target.value)}
                      style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                    />
                  </label>
                );
              })()}
            </>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                <span>Product *</span>
                <select
                  value={selectedProduct}
                  onChange={(e) => setSelectedProduct(e.target.value)}
                  style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.price != null ? `— ${money(p.price, p.currency)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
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
            </div>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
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
          </div>

          {mode === 'book' && (site.ask_guests || site.ask_location) && (
            <div style={{ display: 'grid', gridTemplateColumns: site.ask_guests && site.ask_location ? '1fr 2fr' : '1fr', gap: 12 }}>
              {site.ask_guests && (
                <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                  <span>{site.guests_label || 'Guests'}</span>
                  <input
                    type="number"
                    min={1}
                    max={site.max_guests || 10}
                    value={guests}
                    onChange={(e) => setGuests(Math.min(site.max_guests || 10, Math.max(1, parseInt(e.target.value || '1', 10))))}
                    style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                  />
                </label>
              )}
              {site.ask_location && (
                <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 500 }}>
                  <span>{site.location_label || 'Location'}</span>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${border}`, background: inputBg, color: text1, fontSize: 14 }}
                  />
                </label>
              )}
            </div>
          )}

          {(() => {
            if (mode !== 'book' || site.show_price_estimate === false) return null;
            const svc = services.find((s) => s.id === selectedService);
            if (!svc || svc.price_amount == null) return null;
            const qty = isRange ? units : 1;
            if (isRange && qty === 0) return null;
            return (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderRadius: 12, background: inputBg, border: `1px solid ${border}`, fontSize: 13.5 }}>
                <span style={{ color: text2 }}>
                  {isRange ? `${serviceMoney(svc)} × ${qty} ${unitWord}${qty > 1 ? 's' : ''}` : 'Estimated price'}
                </span>
                <strong style={{ fontSize: 16, color: site.accent_color }}>{serviceMoney(svc, qty)}</strong>
              </div>
            );
          })()}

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

          {(() => {
            const svc = mode === 'book' ? services.find((s) => s.id === selectedService) : null;
            const prod = mode === 'order' ? products.find((p) => p.id === selectedProduct) : null;
            const q = svc && svc.price_amount != null ? quote(svc) : null;
            const price = q?.amount ?? prod?.price;
            const own = q?.from ?? (prod?.currency || 'KES');
            if (!price || !canConvert(own, currency, rates)) return null;
            const qty = prod ? quantity : isRange ? units : 1;
            const exact = qty > 0 && (prod || site.show_price_estimate !== false) ? ` ${own} ${(price * qty).toLocaleString()}` : ` in ${own}`;
            return (
              <p style={{ fontSize: 13, color: text2, margin: 0, lineHeight: 1.5 }}>
                You pay{exact}. The {currency} price is a guide.
              </p>
            );
          })()}

          <button
            type="submit"
            disabled={submitting || (mode === 'book' ? services.length === 0 : products.length === 0)}
            style={{
              padding: '13px 18px',
              borderRadius: 10,
              border: 0,
              background: site.accent_color,
              color: '#ffffff',
              fontSize: 15,
              fontWeight: 600,
              cursor: submitting ? 'wait' : 'pointer',
              opacity: submitting ? 0.65 : 1,
            }}
          >
            {submitting ? 'Submitting…' : mode === 'book' && site.cta_label ? site.cta_label : mode === 'book'
              ? (services.find((s) => s.id === selectedService)?.booking_mode === 'enquiry'
                ? 'Send enquiry'
                : services.find((s) => s.id === selectedService)?.booking_mode === 'consultation'
                  ? 'Request consultation'
                  : 'Confirm booking')
              : 'Place order'}
          </button>
        </form>
      </section>
      )}

      {/* Footer */}
      <footer style={{ borderTop: `1px solid ${border}`, padding: '28px 20px', textAlign: 'center', fontSize: 13, color: text2 }}>
        {anyConverted && (
          <p style={{ maxWidth: 1120, margin: '0 auto 14px', textAlign: 'left' }}>
            Prices marked ≈ are a guide. The booking form shows the currency you pay in.{' '}
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>Rates By Exchange Rate API</a>
          </p>
        )}
        <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <span>© {new Date().getFullYear()} {business.name}</span>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {site.contact_phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Phone size={13} /> {site.contact_phone}</span>}
            {site.contact_email && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Mail size={13} /> {site.contact_email}</span>}
          </div>
        </div>
      </footer>
    </div>
  );
};
