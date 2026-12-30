import { request } from './index';

export interface TikTokStatus {
  /** False until the platform has its TikTok keys and table. */
  available: boolean;
  connected: boolean;
  /** The connection ran out; the owner has to reconnect. */
  expired: boolean;
  nickname: string | null;
}

export const getTikTokStatus = () => request<TikTokStatus>('/tiktok/status');

export const startTikTokConnect = () =>
  request<{ authorize_url: string }>('/tiktok/connect', { method: 'POST', body: {} });

export const completeTikTokConnect = (code: string, state: string) =>
  request<{ connected: boolean; nickname: string | null }>('/tiktok/complete', { method: 'POST', body: { code, state } });

export interface TikTokChoices {
  privacy: 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY';
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  ownBrand: boolean;
  paidPartnership: boolean;
}

export interface TikTokCreator {
  nickname: string | null;
  username: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
}

export const getTikTokCreator = () => request<TikTokCreator>('/tiktok/creator');

export const disconnectTikTok = () =>
  request<{ connected: boolean }>('/tiktok/disconnect', { method: 'POST', body: {} });
