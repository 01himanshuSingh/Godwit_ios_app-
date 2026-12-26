import 'react-native-gesture-handler';

import { Stack, useRouter, useSegments, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthGate } from '@/auth/components/AuthGate';
import { AppChromeHeader } from '@/features/home/components/AppChromeHeader';
import { HomeTabBar } from '@/features/home/components/HomeTabBar';
import { HomeTabBarVisibilityProvider } from '@/features/home/tabBar/HomeTabBarVisibility';
import {
  getActiveMainTab,
  isMainTabKey,
  requestMainTab,
  subscribeMainTabRequest,
  type MainTabKey,
} from '@/features/home/tabBar/mainTabSelection';
import { AppProviders } from '@/providers/AppProviders';
import { GodwitBootGate } from '@/ui/boot/GodwitBootGate';
import { colors } from '@/ui/tokens/colors';

function resolveActiveFooterTab(segments: string[], mainTab: MainTabKey): MainTabKey {
  const first = segments[0];
  if (!first || first === 'index') return mainTab;
  if (first === 'trips') return 'trips';
  if (first === 'profile') return 'profile';
  if (first === 'requests') return 'requests';
  if (first === 'messages') return 'messages';
  if (first === 'book-hotel' || first.startsWith('hotel-')) return 'home';
  return mainTab;
}

/**
 * Root shell: GODWIT chrome header + persistent bottom HomeTabBar on every authenticated surface.
 * Auth routes ((auth)/*) and full-screen document-viewer stay without app chrome.
 * Cold start: GodwitBootGate overlays bird splash until fonts + session hydrate.
 */
function RootNavigation() {
  const router = useRouter();
  const segments = useSegments();
  const [mainTab, setMainTab] = useState<MainTabKey>(getActiveMainTab);

  useEffect(() => {
    return subscribeMainTabRequest((next) => {
      setMainTab(next);
    });
  }, []);

  const hideChrome = segments[0] === '(auth)' || segments[0] === 'document-viewer';
  const activeFooterTab = resolveActiveFooterTab(segments, mainTab);

  const handleFooterTabPress = useCallback(
    (tabKey: string) => {
      if (!isMainTabKey(tabKey)) return;
      requestMainTab(tabKey);
      const firstSegment = (segments as string[])[0];
      const onRootIndex = !firstSegment || firstSegment === 'index';
      if (!onRootIndex) {
        router.replace('/');
      }
    },
    [router, segments],
  );

  return (
    <AuthGate>
      <HomeTabBarVisibilityProvider>
        <View style={styles.root}>
          {hideChrome ? null : <AppChromeHeader />}
          <View style={styles.stack}>
            <Stack screenOptions={{ headerShown: false, contentStyle: styles.stackContent }}>
              <Stack.Screen
                name="document-viewer"
                options={{
                  presentation: 'card',
                  animation: 'slide_from_right',
                  gestureEnabled: true,
                }}
              />
            </Stack>
          </View>
          {hideChrome ? null : (
            <HomeTabBar activeTab={activeFooterTab} onTabPress={handleFooterTabPress} />
          )}
        </View>
      </HomeTabBarVisibilityProvider>
    </AuthGate>
  );
}

export default function RootLayout() {
  return (
    <AppProviders>
      <StatusBar style="dark" />
      <GodwitBootGate>
        <RootNavigation />
      </GodwitBootGate>
    </AppProviders>
  );
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={styles.errorRoot}>
      <Text style={styles.errorTitle}>Something went wrong</Text>
      <Pressable onPress={retry} style={styles.pressable}>
        <View style={styles.errorButton}>
          <Text style={styles.errorButtonText}>Retry</Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  stack: {
    flex: 1,
  },
  stackContent: {
    backgroundColor: colors.background,
  },
  errorRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: colors.background,
  },
  errorTitle: {
    fontSize: 18,
    marginBottom: 12,
    color: colors.forest,
  },
  pressable: {},
  errorButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.forest,
  },
  errorButtonText: {
    color: colors.primaryForeground,
  },
});
