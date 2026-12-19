import { requireNativeView } from 'expo';
import type { ComponentType } from 'react';

import type { AssetWebViewProps } from './AssetWebView.types';

const NativeView: ComponentType<AssetWebViewProps> = requireNativeView('AssetWebView');

export default function AssetWebView(props: AssetWebViewProps) {
  return <NativeView {...props} />;
}

export type {
  AssetWebViewCommand,
  AssetWebViewProps,
  ConsoleEvent,
  LoadEndEvent,
  NavigationStateEvent,
  WebErrorEvent,
} from './AssetWebView.types';
