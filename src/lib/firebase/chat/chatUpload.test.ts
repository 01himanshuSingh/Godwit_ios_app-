import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { registerVerifiedChatSession } from '@/lib/firebase/chat/chatPaths';
import {
  pruneStagedChatFiles,
  safeChatFileName,
  stageChatFiles,
  uploadChatFiles,
  validateChatFile,
} from '@/lib/firebase/chat/chatUpload';

const mockDisk = new Map<string, number>();
const mockRemote = new Map<string, string>();
const mockUploads: string[] = [];

jest.mock('firebase/firestore', () => ({}));
jest.mock('@/lib/firebase/app', () => ({ getFirebaseApp: () => ({}) }));
jest.mock('@/lib/firebase/firestore', () => ({ db: {} }));
jest.mock('@/lib/firebase/firebaseAuth', () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: 'u1' } }),
}));
jest.mock('@/lib/session/activeClientProfile', () => ({
  getActiveClientProfileSync: () => ({ adminId: 'a1', clientId: 'c1' }),
}));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  getInfoAsync: async (uri: string) =>
    mockDisk.has(uri)
      ? { exists: true, size: mockDisk.get(uri), isDirectory: false }
      : { exists: [...mockDisk.keys()].some((k) => k.startsWith(uri)), isDirectory: true },
  makeDirectoryAsync: async () => undefined,
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    mockDisk.set(to, mockDisk.get(from) ?? 0);
  },
  readDirectoryAsync: async (dir: string) =>
    [...mockDisk.keys()]
      .filter((k) => k.startsWith(dir))
      .map((k) => k.slice(dir.length).split('/')[0]),
  deleteAsync: async (uri: string) => {
    for (const k of [...mockDisk.keys()]) if (k.startsWith(uri)) mockDisk.delete(k);
  },
}));
jest.mock('firebase/storage', () => ({
  getStorage: () => ({}),
  ref: (_s: unknown, path: string) => path,
  getDownloadURL: async (path: string) => {
    const url = mockRemote.get(path);
    if (!url) throw Object.assign(new Error('missing'), { code: 'storage/object-not-found' });
    return url;
  },
  uploadBytesResumable: (path: string) => ({
    cancel: () => true,
    on: (_e: string, _p: unknown, _err: unknown, done: () => void) => {
      mockUploads.push(path);
      mockRemote.set(path, `https://cdn/${path}`);
      done();
    },
  }),
}));

class FakeXhr {
  response = { size: 500 };
  onload = () => undefined as void;
  open() {}
  send() {
    this.onload();
  }
}

const session = registerVerifiedChatSession({ uid: 'u1', adminId: 'a1', clientId: 'c1' });
const picked = {
  uri: 'file:///cache/x',
  name: 'My Pass port.JPG',
  mimeType: 'image/jpeg' as const,
  sizeBytes: 400,
};

beforeEach(() => {
  mockDisk.clear();
  mockRemote.clear();
  mockUploads.length = 0;
  mockDisk.set(picked.uri, 500);
  (globalThis as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXhr;
});

describe('chat uploads', () => {
  it('enforces types and sizes', () => {
    const mb = 1024 * 1024;
    expect(() => validateChatFile({ mimeType: 'image/gif', sizeBytes: 1 })).toThrow();
    expect(() => validateChatFile({ mimeType: 'image/png', sizeBytes: 11 * mb })).toThrow();
    expect(() =>
      validateChatFile({ mimeType: 'application/pdf', sizeBytes: 20 * mb }),
    ).not.toThrow();
    expect(safeChatFileName('../../é', 'application/pdf')).toBe('file.pdf');
  });

  it('fixes the path and reuses an earlier upload', async () => {
    const files = await stageChatFiles(session, 'm1', [picked]);
    expect(files[0]).toMatchObject({
      sizeBytes: 500,
      storagePath: 'chat-media/a1/c1/general/client-uploads/m1_0_My-Pass-port.jpg',
    });
    const first = await uploadChatFiles(session, 'm1', files);
    const second = await uploadChatFiles(session, 'm1', files);
    expect(second).toEqual(first);
    expect(mockUploads).toHaveLength(1);
  });

  it('prunes only unreferenced files', async () => {
    await stageChatFiles(session, 'm1', [picked]);
    const [gone] = await stageChatFiles(session, 'm2', [picked]);
    await pruneStagedChatFiles(['m1']);
    expect([...mockDisk.keys()].some((k) => k.includes('/m1/'))).toBe(true);
    await expect(uploadChatFiles(session, 'm2', [gone])).rejects.toMatchObject({
      code: 'missing-file',
    });
  });
});
