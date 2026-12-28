/**
 * Camera / Gallery / Files picker for passport & visa uploads.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import { GodwitAlert as Alert } from '@/ui/feedback/feedbackStore';

import type { TravellerDocFile } from '@/lib/firebase/travellerDocs';

const MAX_BYTES = 20 * 1024 * 1024;

const ALLOWED = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);

function normalizeMime(mime: string | null | undefined, name: string): string {
  const m = (mime || '').trim().toLowerCase();
  if (m && ALLOWED.has(m)) return m === 'image/jpg' ? 'image/jpeg' : m;
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return m || 'application/octet-stream';
}

function toDocFile(params: {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
}): TravellerDocFile | null {
  const uri = params.uri?.trim();
  if (!uri) return null;
  const name = (params.name?.trim() || uri.split('/').pop() || 'document.jpg').trim();
  const mimeType = normalizeMime(params.mimeType, name);
  const sizeBytes = typeof params.sizeBytes === 'number' ? params.sizeBytes : 0;

  if (!ALLOWED.has(mimeType)) {
    Alert.alert('Unsupported file', 'Please choose a JPEG, PNG, WebP, or PDF.');
    return null;
  }
  if (sizeBytes > MAX_BYTES) {
    Alert.alert('File too large', 'Please choose a file under 20 MB.');
    return null;
  }

  return { uri, name, mimeType, sizeBytes };
}

async function ensureCameraPermission(): Promise<boolean> {
  const current = await ImagePicker.getCameraPermissionsAsync();
  if (current.granted) return true;
  const next = await ImagePicker.requestCameraPermissionsAsync();
  if (!next.granted) {
    Alert.alert('Camera access needed', 'Allow camera access to photograph your document.');
    return false;
  }
  return true;
}

async function ensureLibraryPermission(): Promise<boolean> {
  const current = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (current.granted) return true;
  const next = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!next.granted) {
    Alert.alert('Photos access needed', 'Allow photo library access to attach a document.');
    return false;
  }
  return true;
}

export async function pickTravellerDocFromCamera(): Promise<TravellerDocFile | null> {
  if (!(await ensureCameraPermission())) return null;
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsEditing: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  return toDocFile({
    uri: asset.uri,
    name: asset.fileName || `passport-${Date.now()}.jpg`,
    mimeType: asset.mimeType || 'image/jpeg',
    sizeBytes: asset.fileSize ?? 0,
  });
}

export async function pickTravellerDocFromLibrary(): Promise<TravellerDocFile | null> {
  if (!(await ensureLibraryPermission())) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsEditing: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  return toDocFile({
    uri: asset.uri,
    name: asset.fileName || `document-${Date.now()}.jpg`,
    mimeType: asset.mimeType || 'image/jpeg',
    sizeBytes: asset.fileSize ?? 0,
  });
}

export async function pickTravellerDocFromFiles(): Promise<TravellerDocFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  return toDocFile({
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType,
    sizeBytes: asset.size ?? 0,
  });
}

export function promptPickTravellerDocFile(onPicked: (file: TravellerDocFile) => void): void {
  Alert.alert('Add document', 'Choose a source', [
    {
      text: 'Camera',
      onPress: () => {
        void pickTravellerDocFromCamera().then((file) => {
          if (file) onPicked(file);
        });
      },
    },
    {
      text: 'Photo library',
      onPress: () => {
        void pickTravellerDocFromLibrary().then((file) => {
          if (file) onPicked(file);
        });
      },
    },
    {
      text: 'Files (PDF / image)',
      onPress: () => {
        void pickTravellerDocFromFiles().then((file) => {
          if (file) onPicked(file);
        });
      },
    },
    { text: 'Cancel', style: 'cancel' },
  ]);
}
