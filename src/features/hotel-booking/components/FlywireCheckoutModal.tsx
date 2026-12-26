import Feather from '@expo/vector-icons/Feather';
import { useMemo } from 'react';
import { Modal, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

/** Preserved for legacy/future Flywire checkout support (active hotel checkout uses Godwit card form). */
export interface FlywireSessionResponse {
  amountCents: number | string;
  frontendConfig: {
    sdkUrl: string;
    clientId: string;
    portalCode: string;
  };
  session: {
    id: string;
    runId: string;
    runToken: string;
  };
}

type FlywireCheckoutModalProps = {
  visible: boolean;
  sessionData: FlywireSessionResponse | null;
  onCheckoutEnd: (reason: string) => void;
  onCheckoutError: (message: string) => void;
  onClose: () => void;
};

export function FlywireCheckoutModal({
  visible,
  sessionData,
  onCheckoutEnd,
  onCheckoutError,
  onClose,
}: FlywireCheckoutModalProps) {
  const html = useMemo(() => {
    if (!sessionData) return '';
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <script src="${sessionData.frontendConfig.sdkUrl}"></script>
        </head>
        <body style="margin:0;padding:0;background:#fff;">
          <script>
            window.addEventListener("load", function () {
              if (!window.cpx_core) {
                window.ReactNativeWebView.postMessage(
                  JSON.stringify({ type: "ERROR", message: "Flywire SDK failed to load." })
                );
                return;
              }
              window.cpx_core.start({
                recipient: {
                  client_id: ${JSON.stringify(sessionData.frontendConfig.clientId)},
                  code: ${JSON.stringify(sessionData.frontendConfig.portalCode)}
                },
                transaction: {
                  type: "payment",
                  details: {
                    amount: ${Number(sessionData.amountCents)}
                  }
                },
                session: {
                  id: ${JSON.stringify(sessionData.session.id)},
                  run_id: ${JSON.stringify(sessionData.session.runId)},
                  run_token: ${JSON.stringify(sessionData.session.runToken)}
                },
                response: {
                  on_end: function (reason) {
                    window.ReactNativeWebView.postMessage(
                      JSON.stringify({ type: "END", reason: reason || "completed" })
                    );
                  },
                  on_error: function (type) {
                    window.ReactNativeWebView.postMessage(
                      JSON.stringify({ type: "ERROR", message: String(type || "Payment error") })
                    );
                  }
                }
              });
            });
          </script>
        </body>
      </html>
    `;
  }, [sessionData]);

  if (!visible || !sessionData) return null;

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        reason?: string;
        message?: string;
      };
      if (msg.type === 'END') {
        onCheckoutEnd(msg.reason ?? 'completed');
      } else if (msg.type === 'ERROR') {
        onCheckoutError(msg.message ?? 'Payment error');
      }
    } catch {
      onCheckoutError('Unexpected response from payment checkout.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Feather name="lock" size={14} color={colors.forest} />
            <Text style={styles.headerTitle}>Flywire Secure Checkout</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close payment checkout"
            onPress={onClose}
            style={styles.closeButton}
          >
            <Feather name="x" size={20} color={colors.forest} />
          </Pressable>
        </View>

        <WebView
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://checkout.demo.flywire.com' }}
          javaScriptEnabled
          domStorageEnabled
          onMessage={handleMessage}
          style={styles.webView}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  closeButton: {
    padding: 4,
  },
  webView: {
    flex: 1,
  },
});
