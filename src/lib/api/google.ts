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

export type DriveStatus = Omit<GoogleStatus, 'waiting'>;

export const getDriveStatus = () => request<DriveStatus>('/drive/status');

export const startDriveConnect = () =>
  request<{ authorize_url: string }>('/drive/connect', { method: 'POST', body: {} });

export const completeDriveConnect = (code: string, state: string) =>
  request<{ connected: boolean; email: string }>('/drive/complete', { method: 'POST', body: { code, state } });

export const disconnectDrive = () =>
  request<{ connected: boolean }>('/drive/disconnect', { method: 'POST', body: {} });
