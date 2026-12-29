import * as FileSystem from 'expo-file-system/legacy';
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  type FirebaseStorage,
  type StorageReference,
  type UploadTask,
} from 'firebase/storage';

import { getFirebaseApp } from '@/lib/firebase/app';
import {
  assertChatSession,
  assertLocalChatSession,
  isChatSessionActive,
} from '@/lib/firebase/chat/chatPaths';
import {
  CHAT_MAX_ATTACHMENTS,
  CHAT_UPLOAD_TYPES,
  ChatError,
  chatUploadFolder,
  isChatUploadMimeType,
  type ChatAttachment,
  type ChatPickedFile,
  type ChatSession,
  type ChatUploadFile,
  type ChatUploadMimeType,
} from '@/lib/firebase/chat/chatTypes';

/** Hand control back to the outbox backoff instead of retrying silently for ten minutes. */
const STORAGE_RETRY_MS = 30_000;
const STALL_MS = 60_000;
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

const activeUploads = new Set<UploadTask>();

function storage(): FirebaseStorage {
  const instance = getStorage(getFirebaseApp());
  instance.maxUploadRetryTime = STORAGE_RETRY_MS;
  instance.maxOperationRetryTime = STORAGE_RETRY_MS;
  return instance;
}

function rootDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) {
    throw new ChatError('outbox-storage', 'Files can’t be stored on this device.');
  }
  return `${base.endsWith('/') ? base : `${base}/`}chat-uploads/`;
}

function safeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_');
}

function messageDir(messageId: string): string {
  return `${rootDir()}${safeSegment(messageId)}/`;
}

/** Absolute location of a queued file on this device. */
export function localChatFileUri(
  messageId: string,
  file: Pick<ChatUploadFile, 'localName'>,
): string {
  return `${messageDir(messageId)}${file.localName}`;
}

/** ASCII-only file name whose extension always matches the real type. */
export function safeChatFileName(name: string, mimeType: ChatUploadMimeType): string {
  const stem = name
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 60);
  return `${stem || 'file'}.${CHAT_UPLOAD_TYPES[mimeType].extension}`;
}

export function validateChatFile(file: { mimeType: string; sizeBytes: number }): void {
  if (!isChatUploadMimeType(file.mimeType)) {
    throw new ChatError('invalid-file', 'Please choose a JPEG, PNG, WebP, or PDF file.');
  }
  if (!Number.isFinite(file.sizeBytes) || file.sizeBytes <= 0) {
    throw new ChatError('invalid-file', 'This file is empty or couldn’t be read.');
  }
  const { maxBytes } = CHAT_UPLOAD_TYPES[file.mimeType];
  if (file.sizeBytes > maxBytes) {
    const kind = file.mimeType === 'application/pdf' ? 'PDF files' : 'Images';
    throw new ChatError('invalid-file', `${kind} can be up to ${maxBytes / (1024 * 1024)} MB.`);
  }
}

export async function getLocalFileSize(uri: string): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && !info.isDirectory ? info.size : 0;
  } catch {
    return 0;
  }
}

async function removePath(uri: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Leftovers are swept the next time chat starts.
  }
}

/** Copy picked files into app storage and fix their Storage paths. */
export async function stageChatFiles(
  s: ChatSession,
  messageId: string,
  files: readonly ChatPickedFile[],
): Promise<ChatUploadFile[]> {
  assertLocalChatSession(s);
  if (!files.length || files.length > CHAT_MAX_ATTACHMENTS) {
    throw new ChatError('invalid-file', `Choose between 1 and ${CHAT_MAX_ATTACHMENTS} files.`);
  }
  files.forEach(validateChatFile);

  const dir = messageDir(messageId);
  const staged: ChatUploadFile[] = [];
  try {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    for (const [index, file] of files.entries()) {
      const safeName = safeChatFileName(file.name, file.mimeType);
      const localName = `${index}_${safeName}`;
      const target = `${dir}${localName}`;
      await FileSystem.copyAsync({ from: file.uri, to: target });
      // Trust the copied bytes over the size the picker reported.
      const sizeBytes = await getLocalFileSize(target);
      validateChatFile({ mimeType: file.mimeType, sizeBytes });
      staged.push({
        id: `${messageId}_${index}`,
        name: file.name.trim().slice(0, 120) || safeName,
        mimeType: file.mimeType,
        sizeBytes,
        localName,
        storagePath: `${chatUploadFolder(s)}/${messageId}_${index}_${safeName}`,
      });
    }
    assertLocalChatSession(s);
    return staged;
  } catch (error) {
    await removePath(dir);
    if (error instanceof ChatError) throw error;
    throw new ChatError('outbox-storage', 'Couldn’t save your files on this device.');
  }
}

export function isChatUploadFile(value: unknown): value is ChatUploadFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<ChatUploadFile>;
  return (
    typeof file.id === 'string' &&
    typeof file.name === 'string' &&
    isChatUploadMimeType(file.mimeType) &&
    typeof file.sizeBytes === 'number' &&
    typeof file.localName === 'string' &&
    SAFE_NAME.test(file.localName) &&
    !file.localName.startsWith('.') &&
    typeof file.storagePath === 'string' &&
    (file.url === undefined || typeof file.url === 'string')
  );
}

export async function deleteStagedChatFiles(messageId: string): Promise<void> {
  if (!FileSystem.documentDirectory) return;
  await removePath(messageDir(messageId));
}

/** Delete every staged folder except those of the given messages. */
export async function pruneStagedChatFiles(keepMessageIds: readonly string[]): Promise<void> {
  if (!FileSystem.documentDirectory) return;
  const root = rootDir();
  if (!keepMessageIds.length) {
    await removePath(root);
    return;
  }
  const keep = new Set(keepMessageIds.map(safeSegment));
  try {
    const info = await FileSystem.getInfoAsync(root);
    if (!info.exists) return;
    const names = await FileSystem.readDirectoryAsync(root);
    await Promise.all(names.filter((name) => !keep.has(name)).map((n) => removePath(root + n)));
  } catch {
    // Swept again on the next start.
  }
}

/** XMLHttpRequest returns a native Blob, which the Storage SDK accepts on React Native. */
function readBlob(uri: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(new ChatError('missing-file', 'This file is no longer on your device.'));
    const xhr = new XMLHttpRequest();
    xhr.onload = () => (xhr.response ? resolve(xhr.response as Blob) : fail());
    xhr.onerror = fail;
    xhr.responseType = 'blob';
    xhr.open('GET', uri, true);
    xhr.send(null);
  });
}

function codeOf(error: unknown): string {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
}

async function existingUrl(target: StorageReference): Promise<string | null> {
  try {
    return await getDownloadURL(target);
  } catch (error) {
    if (codeOf(error) === 'storage/object-not-found') return null;
    throw error;
  }
}

function runUpload(
  s: ChatSession,
  target: StorageReference,
  blob: Blob,
  contentType: string,
  onProgress: (bytes: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(target, blob, { contentType });
    activeUploads.add(task);
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        stalled = true;
        task.cancel();
      }, STALL_MS);
    };
    const done = () => {
      if (timer) clearTimeout(timer);
      activeUploads.delete(task);
    };
    watch();
    task.on(
      'state_changed',
      (snapshot) => {
        watch();
        if (!isChatSessionActive(s)) {
          task.cancel();
          return;
        }
        onProgress(snapshot.bytesTransferred);
      },
      (error) => {
        done();
        reject(
          stalled
            ? Object.assign(new Error('Upload stalled'), { code: 'deadline-exceeded' })
            : error,
        );
      },
      () => {
        done();
        resolve();
      },
    );
  });
}

export function cancelChatUploads(): void {
  activeUploads.forEach((task) => task.cancel());
}

async function uploadOne(
  s: ChatSession,
  messageId: string,
  file: ChatUploadFile,
  onProgress: (bytes: number) => void,
): Promise<string> {
  assertChatSession(s);
  validateChatFile(file);
  if (!file.storagePath.startsWith(`${chatUploadFolder(s)}/${messageId}_`)) {
    throw new ChatError('invalid-file', 'This attachment could not be sent.');
  }
  if (file.url) return file.url;

  const target = storageRef(storage(), file.storagePath);
  // Storage rules forbid overwriting, so an object left by an interrupted attempt is reused.
  const existing = await existingUrl(target);
  if (existing) return existing;

  const uri = localChatFileUri(messageId, file);
  if (!(await getLocalFileSize(uri))) {
    throw new ChatError('missing-file', 'This file is no longer on your device.');
  }
  const blob = await readBlob(uri);
  try {
    assertChatSession(s);
    validateChatFile({ mimeType: file.mimeType, sizeBytes: blob.size });
    try {
      await runUpload(s, target, blob, file.mimeType, onProgress);
    } catch (error) {
      // The object may have landed even though the attempt reported failure.
      if (codeOf(error) !== 'storage/unauthorized') throw error;
      const landed = await existingUrl(target).catch(() => null);
      if (landed) return landed;
      throw error;
    }
  } finally {
    (blob as Blob & { close?: () => void }).close?.();
  }
  return getDownloadURL(target);
}

/** Upload each file in turn. `onUploaded` lets the caller remember finished files. */
export async function uploadChatFiles(
  s: ChatSession,
  messageId: string,
  files: readonly ChatUploadFile[],
  callbacks: {
    onUploaded?: (fileId: string, url: string) => Promise<void>;
    onProgress?: (fraction: number) => void;
  } = {},
): Promise<ChatAttachment[]> {
  const total = files.reduce((sum, file) => sum + file.sizeBytes, 0) || 1;
  let finished = 0;
  const result: ChatAttachment[] = [];

  for (const file of files) {
    const url = await uploadOne(s, messageId, file, (bytes) =>
      callbacks.onProgress?.(Math.min(1, (finished + bytes) / total)),
    );
    assertChatSession(s);
    if (!file.url) await callbacks.onUploaded?.(file.id, url);
    finished += file.sizeBytes;
    callbacks.onProgress?.(Math.min(1, finished / total));
    result.push({
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      storagePath: file.storagePath,
      url,
    });
  }
  return result;
}
