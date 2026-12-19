import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';

import AssetWebView from './modules/asset-webview/src/AssetWebView';
import type { AssetWebViewCommand, WebErrorEvent } from './modules/asset-webview/src/AssetWebView';

/**
 * Spike A shell. The game itself is the unmodified web build, served from
 * APK assets under a stable https origin by the local `asset-webview`
 * module (WebViewAssetLoader). This component only owns native concerns:
 * loading/error chrome, Android back, and app lifecycle pause/resume.
 * The in-game HUD reports the render backend (WebGPU vs WebGL2).
 */
const GAME_URL = 'https://appassets.androidplatform.net/assets/web/index.html';

type CommandVerb = 'back' | 'reload' | 'pause' | 'resume';

export default function App() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<WebErrorEvent | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [command, setCommand] = useState<AssetWebViewCommand | undefined>(undefined);
  // Remounting the native view is the reliable retry after a failed first
  // load (reload() on a page that never loaded is a no-op).
  const [mountKey, setMountKey] = useState(0);
  const nonceRef = useRef(0);
  const canGoBackRef = useRef(false);

  const sendCommand = useCallback((verb: CommandVerb) => {
    nonceRef.current += 1;
    setCommand(`${verb}:${nonceRef.current}` as AssetWebViewCommand);
  }, []);

  useEffect(() => {
    canGoBackRef.current = canGoBack;
  }, [canGoBack]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBackRef.current) {
        sendCommand('back');
        return true;
      }
      Alert.alert('Exit spike?', 'Close Voxel Spike WebView? Your saved worlds stay on the device.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Exit', style: 'destructive', onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    });
    return () => subscription.remove();
  }, [sendCommand]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      sendCommand(state === 'active' ? 'resume' : 'pause');
    });
    return () => subscription.remove();
  }, [sendCommand]);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setCanGoBack(false);
    setMountKey((key) => key + 1);
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <AssetWebView
        key={mountKey}
        style={styles.webView}
        sourceUri={GAME_URL}
        {...(command === undefined ? {} : { command })}
        onNavigationStateChange={(event) => {
          setCanGoBack(event.nativeEvent.canGoBack);
          if (event.nativeEvent.loading) {
            setLoading(true);
          }
        }}
        onLoadEnd={(event) => {
          setLoading(false);
          setCanGoBack(event.nativeEvent.canGoBack);
        }}
        onError={(event) => {
          setLoading(false);
          setError(event.nativeEvent);
        }}
      />
      {loading && error === null ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#7dd3fc" />
          <Text style={styles.title}>Voxel Spike WebView</Text>
          <Text style={styles.subtitle}>Loading bundled game (offline spike build)…</Text>
        </View>
      ) : null}
      {error !== null ? (
        <View style={styles.overlay}>
          <Text style={styles.title}>Could not load the game</Text>
          <Text style={styles.subtitle}>
            {error.description} (code {error.code}){'\n'}
            {error.url}
          </Text>
          <Pressable style={styles.button} onPress={retry} accessibilityRole="button">
            <Text style={styles.buttonText}>Retry</Text>
          </Pressable>
          <Text style={styles.subtitle}>Spike A build — if this persists, note it in the spike checklist.</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  webView: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
  },
  title: {
    color: '#f8fafc',
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  subtitle: {
    color: '#cbd5e1',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  button: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#0369a1',
  },
  buttonText: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '600',
  },
});
