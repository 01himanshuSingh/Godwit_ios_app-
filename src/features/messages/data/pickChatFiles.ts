import { requireOptionalNativeModule } from 'expo';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import {
  CHAT_MAX_ATTACHMENTS,
  CHAT_MAX_IMAGE_BYTES,
  ChatError,
  isChatUploadMimeType,
  type ChatPickedFile,
} from '@/lib/firebase/chat/chatTypes';
import { getLocalFileSize, validateChatFile } from '@/lib/firebase/chat/chatUpload';
import { GodwitAlert, showToast } from '@/ui/feedback/feedbackStore';

type Manipulator = typeof import('expo-image-manipulator');
type Source = 'camera' | 'library' | 'files';
type Candidate = { uri: string; name: string; mimeType: string; sizeBytes: number };

const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  heic: 'image/heic',
  heif: 'image/heif',
};

function typeFromName(name: string): string {
  const extension = /\.([a-z0-9]+)$/i.exec(name.split('?')[0])?.[1]?.toLowerCase();
  return (extension && BY_EXTENSION[extension]) || '';
}

/** iOS may keep a .HEIC display name on a file it already converted, so check the real file first. */
export function detectChatFileType(mimeType: string | null | undefined, uri: string, name: string) {
  const actual = typeFromName(uri);
  const reported = (mimeType ?? '').trim().toLowerCase().replace('image/jpg', 'image/jpeg');
  if (actual && (!reported || reported.startsWith('image/hei'))) return actual;
  if (reported && reported !== 'application/octet-stream') return reported;
  return actual || typeFromName(name);
}

function withJpegName(name: string): string {
  return `${name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'photo'}.jpg`;
}

async function toJpeg(file: Candidate, shrink: boolean): Promise<Candidate> {
  const unsupported = new ChatError(
    'invalid-file',
    'This photo couldn’t be converted. Please choose a JPEG or PNG.',
  );
  // Older development builds do not include this native module.
  if (!requireOptionalNativeModule('ExpoImageManipulator')) throw unsupported;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ImageManipulator, SaveFormat } = require('expo-image-manipulator') as Manipulator;
    const context = ImageManipulator.manipulate(file.uri);
    let image = await context.renderAsync();
    if (shrink && Math.max(image.width, image.height) > 2560) {
      context.resize(image.width >= image.height ? { width: 2560 } : { height: 2560 });
      image.release();
      image = await context.renderAsync();
    }
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    image.release();
    context.release();
    return {
      uri: saved.uri,
      name: withJpegName(file.name),
      mimeType: 'image/jpeg',
      sizeBytes: await getLocalFileSize(saved.uri),
    };
  } catch {
    throw unsupported;
  }
}

async function prepare(candidate: Candidate): Promise<ChatPickedFile> {
  let file = {
    ...candidate,
    sizeBytes: (await getLocalFileSize(candidate.uri)) || candidate.sizeBytes,
  };
  if (file.mimeType === 'image/heic' || file.mimeType === 'image/heif') {
    file = await toJpeg(file, false);
  }
  if (file.mimeType.startsWith('image/') && isChatUploadMimeType(file.mimeType)) {
    if (file.sizeBytes > CHAT_MAX_IMAGE_BYTES) {
      file = await toJpeg(file, true).catch(() => file);
    }
  }
  validateChatFile(file);
  const { mimeType } = file;
  if (!isChatUploadMimeType(mimeType)) {
    throw new ChatError('invalid-file', 'Please choose a JPEG, PNG, WebP, or PDF file.');
  }
  const name =
    mimeType === 'image/jpeg' && typeFromName(file.name).startsWith('image/hei')
      ? withJpegName(file.name)
      : file.name;
  return { uri: file.uri, name, mimeType, sizeBytes: file.sizeBytes };
}

function fromImage(asset: ImagePicker.ImagePickerAsset, index: number): Candidate {
  const name = asset.fileName?.trim() || `photo-${Date.now()}-${index + 1}.jpg`;
  return {
    uri: asset.uri,
    name,
    mimeType: detectChatFileType(asset.mimeType, asset.uri, name) || 'image/jpeg',
    sizeBytes: asset.fileSize ?? 0,
  };
}

async function choose(source: Source, limit: number): Promise<Candidate[]> {
  if (source === 'files') {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ],
      copyToCacheDirectory: true,
      multiple: limit > 1,
    });
    if (result.canceled) return [];
    return result.assets.map((asset) => ({
      uri: asset.uri,
      name: asset.name,
      mimeType: detectChatFileType(asset.mimeType, asset.uri, asset.name),
      sizeBytes: asset.size ?? 0,
    }));
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.85,
    exif: false,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };

  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showToast({
        title: 'Camera access needed',
        message: 'Allow camera access in Settings to take a photo.',
        tone: 'warning',
      });
      return [];
    }
    const result = await ImagePicker.launchCameraAsync(options);
    return result.canceled ? [] : result.assets.map(fromImage);
  }

  // The system photo picker needs no library permission.
  const result = await ImagePicker.launchImageLibraryAsync({
    ...options,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
  });
  return result.canceled ? [] : result.assets.map(fromImage);
}

function askSource(): Promise<Source | null> {
  return new Promise((resolve) => {
    GodwitAlert.alert(
      'Attach Files',
      `Up to ${CHAT_MAX_ATTACHMENTS} files. Photos up to 10 MB, PDFs up to 20 MB.`,
      [
        { text: 'Photo Library', onPress: () => resolve('library') },
        { text: 'Camera', onPress: () => resolve('camera') },
        { text: 'Files', onPress: () => resolve('files') },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/** Let the client choose files. Problems are reported here; only valid files are returned. */
export async function pickChatFiles(
  alreadyPicked: number,
  onPreparing?: () => void,
): Promise<ChatPickedFile[]> {
  const limit = CHAT_MAX_ATTACHMENTS - alreadyPicked;
  const limitMessage = `You can attach up to ${CHAT_MAX_ATTACHMENTS} files per message.`;
  if (limit <= 0) {
    showToast({ title: 'File limit reached', message: limitMessage, tone: 'warning' });
    return [];
  }

  const source = await askSource();
  if (!source) return [];

  try {
    const candidates = await choose(source, limit);
    if (!candidates.length) return [];
    onPreparing?.();

    const picked: ChatPickedFile[] = [];
    let problem = candidates.length > limit ? limitMessage : '';
    for (const candidate of candidates.slice(0, limit)) {
      try {
        picked.push(await prepare(candidate));
      } catch (error) {
        problem ||= error instanceof ChatError ? error.message : 'This file couldn’t be read.';
      }
    }
    if (problem)
      showToast({ title: 'Some files weren’t added', message: problem, tone: 'warning' });
    return picked;
  } catch {
    showToast({ title: 'Couldn’t open files', message: 'Please try again.', tone: 'error' });
    return [];
  }
}
