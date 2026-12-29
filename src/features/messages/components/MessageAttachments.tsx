import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { MessageAttachment } from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type OpenHandler = (url: string, title?: string) => void;

type MessageAttachmentsProps = {
  attachments: readonly MessageAttachment[];
  alignEnd?: boolean;
  onOpenUrl?: OpenHandler;
};

const GAP = 6;

function Attachment({
  file,
  width,
  single,
  onOpenUrl,
}: {
  file: MessageAttachment;
  width: number;
  single: boolean;
  onOpenUrl?: OpenHandler;
}) {
  // Remember which image failed, because list rows are recycled for other messages.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const canOpen = Boolean(onOpenUrl) && !file.pending;
  const open = () => onOpenUrl?.(file.url, file.name);
  const uri = file.previewUri;

  if (uri && failedUri !== uri) {
    return (
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Open image ${file.name}`}
        disabled={!canOpen}
        onPress={open}
        style={({ pressed }) => [
          styles.thumb,
          { width, height: Math.round(single ? width * 0.75 : width) },
          (pressed || file.pending) && styles.dimmed,
        ]}
      >
        <Feather name="image" size={22} color={colors.muted} />
        <Image
          source={{ uri }}
          recyclingKey={uri}
          // Chat images are private, so they are not kept in the disk cache.
          cachePolicy="memory"
          contentFit="cover"
          transition={120}
          onError={() => setFailedUri(uri)}
          style={StyleSheet.absoluteFill}
        />
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open attachment ${file.name}`}
      disabled={!canOpen}
      onPress={open}
      style={({ pressed }) => [styles.file, pressed && styles.dimmed]}
    >
      <Feather name={uri ? 'image' : 'file-text'} size={18} color={colors.forest} />
      <View style={styles.fileCopy}>
        <Text style={styles.fileName} numberOfLines={2}>
          {file.name}
        </Text>
        {file.sizeLabel ? <Text style={styles.fileSize}>{file.sizeLabel}</Text> : null}
      </View>
      {canOpen ? <Feather name="external-link" size={14} color={colors.muted} /> : null}
    </Pressable>
  );
}

/** Image thumbnails with fixed proportions, followed by document rows. */
export function MessageAttachments({ attachments, alignEnd, onOpenUrl }: MessageAttachmentsProps) {
  const { width } = useWindowDimensions();
  // Fits inside the thread canvas, beside the avatar or within the client column.
  const available = Math.max(160, Math.min(260, Math.floor((Math.min(width, 664) - 60) * 0.78)));
  const images = attachments.filter((file) => file.previewUri);
  const files = attachments.filter((file) => !file.previewUri);
  const single = images.length === 1;
  const size = single ? available : Math.floor((available - GAP) / 2);

  const render = (file: MessageAttachment, index: number) => (
    <Attachment
      key={`${file.id}-${index}`}
      file={file}
      width={size}
      single={single}
      onOpenUrl={onOpenUrl}
    />
  );

  return (
    <View style={[styles.group, alignEnd && styles.groupEnd]}>
      {images.length ? (
        <View style={[styles.grid, { width: available }, alignEnd && styles.gridEnd]}>
          {images.map(render)}
        </View>
      ) : null}
      {files.map(render)}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: GAP,
    maxWidth: '100%',
  },
  groupEnd: {
    alignItems: 'flex-end',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
    maxWidth: '100%',
  },
  gridEnd: {
    justifyContent: 'flex-end',
  },
  thumb: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: '100%',
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  fileCopy: {
    flexShrink: 1,
  },
  fileName: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
  },
  fileSize: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  dimmed: {
    opacity: 0.7,
  },
});
