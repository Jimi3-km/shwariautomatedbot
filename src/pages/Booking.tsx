import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getServices } from '../lib/api';
import { serviceClient } from '../server/supabase';

// ---------------------------------------------------------------------------
// Booking page – public view where a visitor can pick a service, upload a
// logo, and place a booking (order).  The form posts to the existing /orders
// endpoint; the back‑end can later move the order into the booking pipeline.
// ---------------------------------------------------------------------------

export const Booking: React.FC = () => {
  const [services, setServices] = useState<Array<{ id: string; name: string; price?: number }>>([]);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [selectedService, setSelectedService] = useState<string>('');
  const [appointmentDate, setAppointmentDate] = useState<string>(''); // ISO string
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  // -----------------------------------------------------------------------
  // Load the service catalogue once
  // -----------------------------------------------------------------------
  useEffect(() => {
    getServices({ active: 'true' }).then(({ data }) => {
      setServices(data.services ?? []);
    }).catch(err => {
      setError('Failed to load services: ' + (err instanceof Error ? err.message : err));
    });
  }, []);

  // -----------------------------------------------------------------------
  // Handle logo file selection – we simply store the file and later expose a
  // placeholder URL.  In a production setup you would upload to Supabase Storage
  // and set `logoUrl` to the public URL.
  // -----------------------------------------------------------------------
  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    // placeholder: create a temporary URL (works in browser)
    const url = URL.createObjectURL(file);
    setLogoUrl(url);
  };

  // -----------------------------------------------------------------------
  // Submit the booking – creates an order row in the database.
  // -----------------------------------------------------------------------
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService || !appointmentDate || !name || !email || !phone) {
      setError('Please fill in all required fields.');
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const body = {
        // Minimal order payload – extend as needed for your RLS policies.
        // The back‑end can later read `service_id`, `logo_url`, etc.
        service_id: selectedService,
        logo_url: logoUrl,
        customer_name: name,
        customer_email: email,
        customer_phone: phone,
        appointment_date: appointmentDate,
        status: 'pending' as const,
        notes: notes || null,
      };
      const { data, error } = await serviceClient.from('orders').insert(body).select().single();
      if (error) throw error;
      // Success – reset form and show a quick feedback (you could navigate
      // to a thank‑you page or redirect).
      setSubmitting(false);
      // Example: redirect to a thank‑you route (you may create one later)
      navigate('/booking/thank-you');
    } catch (e: any) {
      setError('Could not create booking: ' + (e.message || String(e)));
      setSubmitting(false);
    }
  };

  // -----------------------------------------------------------------------
  // If the page was navigated to after a successful booking, show a simple
  // confirmation rather than the form.
  // -----------------------------------------------------------------------
  const { hash } = window.location;
  if (hash === '#success') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
        <div className="bg-white rounded-xl shadow-xl p-10 max-w-md w-full text-center">
          <svg className="mx-auto mb-4 text-green-500 w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path className="stroke-width-2" d="M5 13l4 4L19 7"/>
          </svg>
          <h2 className="mt-4 text-2xl font-bold">Booking submitted!</h2>
          <p className="mt-2 text-gray-600">
            Your request has been received. We'll confirm shortly via {email ? email : 'email'}.
          </p>
          <button onClick={() => window.history.back()} className="mt-4 inline-block px-4 py-2 bg-primary text-white rounded">
            Go back
          </button>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // Render UI
  // -----------------------------------------------------------------------
  if (!services?.length) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <p className="text-gray-600">Loading services…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <header className="bg-white shadow border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6 flex items-center justify-between">
          <h1 className="text-3xl font-extrabold text-gray-900">Book a Service</h1>
          <p className="text-sm text-gray-500">Choose a service, upload your logo and submit the request.</p>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-6">
        {error && (
          <div className="mb-4 p-3 rounded bg-red-100 text-red-800">{error}</div>
        )}

        {!submitting && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Service selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Service
              </label>
              <select
                value={selectedService || ''}
                onChange={(e) => setSelectedService(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="" disabled>— Select a service —</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.price !== undefined ? `— $${s.price}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Logo upload */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Upload Logo (image)
              </label>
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

            {/* Customer details */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Full name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                type="text"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  type="email"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  type="tel"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                  required
                />
              </div>
            </div>

            {/* Appointment date */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Date & Time</label>
              <input
                value={appointmentDate}
                onChange={(e) => setAppointmentDate(e.target.value)}
                type="datetime-local"
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            {/* Notes (optional) */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes (optional)</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-primary text-white rounded-md font-medium hover:bg-primary/90 transition">
              {submitting ? 'Submitting…' : 'Submit Booking'}
            </button>
          </form>
        )}

        {submitting && (
          <div className="mt-8 text-center">
            <span className="text-gray-500">Saving your booking…</span>
          </div>
        )}
      </main>
    </div>
  );
};