import type { ViewProps } from 'react-native';

export interface NavigationStateEvent {
  url: string;
  canGoBack: boolean;
  loading: boolean;
}

export interface LoadEndEvent {
  url: string;
  canGoBack: boolean;
}

export interface WebErrorEvent {
  url: string;
  code: number;
  description: string;
}

export interface ConsoleEvent {
  level: string;
  message: string;
}

/**
 * Commands are delivered as a prop (`"<verb>:<nonce>"`) rather than view
 * AsyncFunctions: prop delivery is the most battle-tested path in the Expo
 * Modules API, and the nonce makes repeated identical verbs observable.
 */
export type AssetWebViewCommand = `back:${number}` | `reload:${number}` | `pause:${number}` | `resume:${number}`;

export interface AssetWebViewProps extends ViewProps {
  /** Initial URL to load, e.g. https://appassets.androidplatform.net/assets/web/index.html */
  sourceUri: string;
  command?: AssetWebViewCommand;
  onNavigationStateChange?: (event: { nativeEvent: NavigationStateEvent }) => void;
  onLoadEnd?: (event: { nativeEvent: LoadEndEvent }) => void;
  onError?: (event: { nativeEvent: WebErrorEvent }) => void;
  onConsole?: (event: { nativeEvent: ConsoleEvent }) => void;
}
