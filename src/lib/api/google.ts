import { request } from './index';

export interface GoogleStatus {
  /** False until the platform has its Google keys. */
  available: boolean;
  connected: boolean;
  /** Google stopped accepting the connection; the owner has to reconnect. */
  broken: boolean;
  email: string | null;
  /** Upcoming bookings not yet copied to the calendar. */
  waiting: number;
}

export const getGoogleStatus = () => request<GoogleStatus>('/google/status');

export const startGoogleConnect = () =>
  request<{ authorize_url: string }>('/google/connect', { method: 'POST', body: {} });

export const completeGoogleConnect = (code: string, state: string) =>
  request<{ connected: boolean; email: string }>('/google/complete', { method: 'POST', body: { code, state } });

export const disconnectGoogle = () =>
  request<{ connected: boolean }>('/google/disconnect', { method: 'POST', body: {} });
