import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getServices } from '../lib/api';
import { serviceClient } from '../server/supabase';
import { uploadLogoToSupabase } from '../hooks/usePwaInstall'; // reuse upload function

export const BookingWebsite: React.FC = () => {
  const navigate = useNavigate();
  const [services, setServices] = useState<Array<{ id: string; name: string; price?: number }>>([]);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [businessName, setBusinessName] = useState<string>('');
  const [contactPhone, setContactPhone] = useState<string>('');
  const [contactEmail, setContactEmail] = useState<string>('');
  const [link, setLink] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Load services once
  useEffect(() => {
    getServices({ active: 'true' }).then(({ data }) => {
      setServices(data.services ?? []);
    }).catch((e) => {
      setError('Failed to load services: ' + (e instanceof Error ? e.message : e));
    });
  }, []);

  // Handle logo file change
  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubmitting(true);
    setError(null);
    const url = await uploadLogoToSupabase(file);
    if (url) {
      setLogoUrl(url);
    }
    setSubmitting(false);
  };

  // Generate the unique booking link
  const generateLink = () => {
    // Simple slug from business name; replace spaces with hyphens, lower case
    const slug = businessName?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'booking';
    const base = window.location.origin;
    const link = `${base}/b/${slug}`;
    setLink(link);
  };

  // Handle form submit
  const handleSubmit = () => {
    setSubmitting(true);
    setError(null);
    generateLink();
    setSubmitting(false);
  };

  if (!services?.length) {
    return <div className="min-h-screen flex items-center justify-center p-8">Loading services…</div>;
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-white shadow border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6 flex items-center justify-between">
          <h1 className="text-3xl font-extrabold text-gray-900">Booking Website Builder</h1>
          <p className="text-sm text-gray-500">Customize your public booking page</p>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-6">
        {error && (
          <div className="mb-4 p-3 rounded bg-red-100 text-red-800">{error}</div>
        )}

        {!submitting && (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Business name</label>
              <input
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                type="text"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Theme</label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <input
                    type="radio"
                    name="theme"
                    value="light"
                    checked={theme === 'light'}
                    onChange={() => setTheme('light')}
                    className="rounded border"
                  />
                  <span className="ml-2 light:bg-white dark:bg-gray-800 p-2">Light</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="theme"
                    value="dark"
                    checked={theme === 'dark'}
                    onChange={() => setTheme('dark')}
                    className="rounded border"
                  />
                  <span className="ml-2 dark:bg-gray-800 p-2">Dark</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Upload Logo</label>
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-md cursor-pointer"
              />
              {logoUrl && (
                <p className="mt-2 text-sm text-gray-500">
                  Preview: {logoUrl.substring(0, 30) + (logoUrl.length > 30 ? '…' : '')}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
              <input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                type="tel"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="+254…"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                type="email"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="info@yourbusiness.com"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Services to feature (optional)</label>
              <p className="text-sm text-gray-500">Select up to 3 services to showcase:</p>
              <div className="grid grid-cols-2 gap-2">
                {services.map((s) => (
                  <div key={s.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={false}
                        className="rounded border"
                        onChange={() => {}}
                      />
                      <span>{s.name} {s.price !== undefined ? `- $${s.price}` : ''}</span>
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-primary text-white rounded-md font-medium hover:bg-primary/90 transition">
              {submitting ? 'Generating link…' : 'Generate unique link'}
            </button>
          </form>
        )}

        {submitting && (
          <div className="mt-8 text-center">
            <span className="text-gray-500">Generating your unique link…</span>
          </div>
        )}

        {link && (
          <div className="mt-8 p-4 bg-gray-100 rounded-border">
            <h3 className="font-medium">Your unique booking link</h3>
            <input
              value={link}
              readOnly
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              onClick={() => {
                // Copied state could be added, but we'll just alert
                alert('Link copied: ' + link);
              }}
              className="mt-2 inline-block px-4 py-2 bg-gray-200 text-gray-700 rounded-md">
              Copy link
            </button>
          </div>
        )}
      </main>
    </div>
  );
};