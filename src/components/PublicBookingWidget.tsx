import React, { useEffect, useMemo, useState } from 'react';
import apiClient from '../lib/api';

interface AppointmentType {
  id: string;
  name: string;
  duration: number;
  price: number;
}

interface BusinessInfo {
  name: string;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  timezone: string;
}

const appointmentTypes: AppointmentType[] = [
  { id: 'consultation', name: 'Consultation', duration: 30, price: 0 },
  { id: 'service', name: 'Service Appointment', duration: 60, price: 500 },
];

const getInitialDateTime = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() + 30);
  date.setSeconds(0, 0);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
};

const PublicBookingWidget: React.FC = () => {
  const businessId = new URLSearchParams(window.location.search).get('businessId') || '';
  const [business, setBusiness] = useState<BusinessInfo | null>(null);
  const [selectedType, setSelectedType] = useState(appointmentTypes[0].id);
  const [form, setForm] = useState({ name: '', phone: '', email: '', startTime: getInitialDateTime() });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const selectedAppointmentType = useMemo(
    () => appointmentTypes.find((type) => type.id === selectedType) || appointmentTypes[0],
    [selectedType],
  );

  useEffect(() => {
    if (!businessId) {
      setError('This booking widget is not configured for a business.');
      setLoading(false);
      return;
    }

    apiClient.get(`/public-booking/${encodeURIComponent(businessId)}`)
      .then((response) => setBusiness(response.data?.data))
      .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load booking details.'))
      .finally(() => setLoading(false));
  }, [businessId]);

  const submitBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (!form.name.trim() || !form.phone.trim() || !form.startTime) {
      setError('Name, phone, and preferred time are required.');
      return;
    }

    const start = new Date(form.startTime);
    const end = new Date(start.getTime() + selectedAppointmentType.duration * 60_000);
    if (Number.isNaN(start.getTime()) || start <= new Date()) {
      setError('Please choose a future time.');
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.post(`/public-booking/${encodeURIComponent(businessId)}`, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        service: selectedAppointmentType.name,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      });
      setSubmitted(true);
    } catch (requestError: any) {
      setError(requestError.response?.data?.error || 'Unable to request this appointment. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="min-h-[420px] flex items-center justify-center bg-white p-6 text-gray-500">Loading booking details…</div>;
  }

  if (submitted) {
    return (
      <div className="min-h-[420px] flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-md rounded-2xl border border-green-200 bg-green-50 p-8 text-center">
          <h1 className="text-2xl font-bold text-green-900">Booking request received</h1>
          <p className="mt-3 text-green-800">{business?.name || 'The business'} will contact you to confirm the appointment.</p>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[420px] bg-gray-50 p-4 sm:p-6">
      <div className="mx-auto max-w-xl rounded-2xl bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Book an appointment</h1>
          <p className="mt-1 text-sm text-gray-600">{business?.name || 'Appointment booking'}</p>
          {business?.city && <p className="text-xs text-gray-500">{business.city}</p>}
        </div>

        {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        <form onSubmit={submitBooking} className="space-y-4">
          <div>
            <label htmlFor="booking-service" className="mb-1 block text-sm font-medium text-gray-700">Appointment type</label>
            <select id="booking-service" value={selectedType} onChange={(event) => setSelectedType(event.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2.5">
              {appointmentTypes.map((type) => <option key={type.id} value={type.id}>{type.name} · {type.duration} min{type.price ? ` · ₹${type.price}` : ' · Free'}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="booking-name" className="mb-1 block text-sm font-medium text-gray-700">Full name *</label>
            <input id="booking-name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="w-full rounded-lg border border-gray-300 px-3 py-2.5" />
          </div>
          <div>
            <label htmlFor="booking-phone" className="mb-1 block text-sm font-medium text-gray-700">Phone *</label>
            <input id="booking-phone" type="tel" required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="w-full rounded-lg border border-gray-300 px-3 py-2.5" />
          </div>
          <div>
            <label htmlFor="booking-email" className="mb-1 block text-sm font-medium text-gray-700">Email</label>
            <input id="booking-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="w-full rounded-lg border border-gray-300 px-3 py-2.5" />
          </div>
          <div>
            <label htmlFor="booking-time" className="mb-1 block text-sm font-medium text-gray-700">Preferred date and time *</label>
            <input id="booking-time" type="datetime-local" required min={getInitialDateTime()} value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} className="w-full rounded-lg border border-gray-300 px-3 py-2.5" />
          </div>
          <button type="submit" disabled={submitting} className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
            {submitting ? 'Submitting…' : 'Request appointment'}
          </button>
        </form>
      </div>
    </main>
  );
};

export default PublicBookingWidget;
