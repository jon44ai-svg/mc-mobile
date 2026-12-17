package expo.modules.assetwebview

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AssetWebViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AssetWebView")

    View(AssetWebView::class) {
      Events("onNavigationStateChange", "onLoadEnd", "onError", "onConsole")

      Prop("sourceUri") { view: AssetWebView, uri: String ->
        view.loadInitial(uri)
      }

      // "<verb>:<nonce>" — see AssetWebView.types.ts for why commands ride a prop.
      Prop("command") { view: AssetWebView, command: String? ->
        if (command != null) {
          view.handleCommand(command.substringBefore(':'))
        }
      }

      OnViewDestroys { view: AssetWebView ->
        view.destroyWebView()
      }
    }
  }
}
