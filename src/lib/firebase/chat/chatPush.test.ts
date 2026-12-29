import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { registerVerifiedChatSession, revokeChatSession } from '@/lib/firebase/chat/chatPaths';
import {
  clearChatPush,
  listenChatPushTaps,
  parseChatPush,
  startChatPush,
} from '@/lib/firebase/chat/chatPush';

type Msg = { messageId?: string; data?: Record<string, string> };
const mockClient: { fcmToken?: string | null } = {};
const mockPush = {
  granted: false,
  deleted: 0,
  tap: (_m: Msg) => undefined as void,
  message: (_m: Msg) => undefined as void,
  refresh: (_t: string) => undefined as void,
  initial: { messageId: 'f1', data: { type: 'client_message', adminId: 'a1', clientId: 'c1' } },
};

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  TurboModuleRegistry: { get: () => ({}) },
}));
jest.mock('@react-native-firebase/app', () => ({
  getApps: () => [{}],
  getApp: () => ({ options: { projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID } }),
}));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => ({}),
  getToken: async () => 't1',
  deleteToken: async () => {
    mockPush.deleted += 1;
  },
  getInitialNotification: async () => mockPush.initial,
  onNotificationOpenedApp: (_m: unknown, cb: (m: Msg) => void) => {
    mockPush.tap = cb;
    return () => undefined;
  },
  onMessage: (_m: unknown, cb: (m: Msg) => void) => {
    mockPush.message = cb;
    return () => undefined;
  },
  onTokenRefresh: (_m: unknown, cb: (t: string) => void) => {
    mockPush.refresh = cb;
    return () => undefined;
  },
}));
jest.mock('expo-notifications', () => ({
  IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
  getPermissionsAsync: async () => ({ granted: mockPush.granted, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ granted: (mockPush.granted = true) }),
  setNotificationHandler: () => undefined,
  dismissAllNotificationsAsync: async () => undefined,
}));
jest.mock('@/lib/firebase/chat/chatRepository', () => ({ logChatError: () => undefined }));
jest.mock('@/lib/firebase/firestore', () => ({ db: {} }));
jest.mock('@/lib/firebase/firebaseAuth', () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: 'u1' } }),
}));
jest.mock('@/lib/session/activeClientProfile', () => ({
  getActiveClientProfileSync: () => ({ adminId: 'a1', clientId: 'c1' }),
}));
jest.mock('firebase/firestore', () => ({
  doc: () => ({}),
  runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
    fn({
      get: async () => ({ exists: () => true, data: () => mockClient }),
      update: (_r: unknown, d: object) => Object.assign(mockClient, d),
    }),
}));

const ids = { uid: 'u1', adminId: 'a1', clientId: 'c1' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockClient.fcmToken = null;
  mockPush.granted = false;
  mockPush.deleted = 0;
});

describe('chat push', () => {
  it('accepts only client messages and reports each tap once', async () => {
    expect(parseChatPush({ data: { ...mockPush.initial.data, type: 'other' } })).toBeNull();
    const onTap = jest.fn();
    const stop = listenChatPushTaps(onTap);
    await settle();
    mockPush.tap(mockPush.initial);
    expect(onTap).toHaveBeenCalledTimes(1);
    stop();
  });

  it('explains first, saves and refreshes the token, and clears it on logout', async () => {
    const session = registerVerifiedChatSession(ids);
    const explain = jest.fn(async () => true);
    const onForeground = jest.fn();
    const push = startChatPush(session, { explain, onForeground });
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);
    expect(mockClient.fcmToken).toBe('t1');

    mockPush.refresh('t2');
    await settle();
    expect(mockClient.fcmToken).toBe('t2');

    mockPush.message({ data: { ...mockPush.initial.data, clientId: 'c2' } });
    mockPush.message(mockPush.initial);
    expect(onForeground).toHaveBeenCalledTimes(1);

    await clearChatPush(session);
    expect(mockClient.fcmToken).toBe('t2');

    push.stop();
    revokeChatSession(session);
    await clearChatPush();
    expect(mockClient.fcmToken).toBeNull();
    expect(mockPush.deleted).toBe(1);
  });

  it('leaves another device’s token alone', async () => {
    mockPush.granted = true;
    startChatPush(registerVerifiedChatSession(ids), {
      explain: async () => true,
      onForeground: () => undefined,
    });
    await settle();
    mockClient.fcmToken = 'other';
    await clearChatPush();
    expect(mockClient.fcmToken).toBe('other');
  });
});
