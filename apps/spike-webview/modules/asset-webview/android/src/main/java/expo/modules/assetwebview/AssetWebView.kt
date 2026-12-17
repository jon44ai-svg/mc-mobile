package expo.modules.assetwebview

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.webkit.WebResourceErrorCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * Spike A native view: a plain Android WebView whose content comes from APK
 * assets via [WebViewAssetLoader], i.e. under the stable https origin
 * `https://appassets.androidplatform.net`. That origin is the whole point:
 * `file://` breaks ES-module workers and IndexedDB, both of which the game
 * needs (mesher worker + world saves). The origin never changes between
 * installs/updates, so IndexedDB saves survive app updates (they are wiped
 * only by uninstall / clear-data — a known spike limitation).
 *
 * Asset mapping: the config plugin copies the web dist to
 * `android/app/src/main/assets/web/`, and the `/assets/` path handler maps
 * `https://appassets.androidplatform.net/assets/web/index.html` to it.
 */
class AssetWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onNavigationStateChange by EventDispatcher()
  private val onLoadEnd by EventDispatcher()
  private val onError by EventDispatcher()
  private val onConsole by EventDispatcher()

  private var initialUri: String? = null
  private var destroyed = false

  private val assetLoader: WebViewAssetLoader = WebViewAssetLoader.Builder()
    .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
    .build()

  private val webView: WebView = WebView(context).apply {
    layoutParams = LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.MATCH_PARENT
    )
    settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      // Procedural WebAudio must unlock on first in-game tap, not be gated
      // again by the WebView media-gesture policy.
      mediaPlaybackRequiresUserGesture = false
      // Content is served over the intercepted https origin; file/content
      // access stays off (also the AndroidX-recommended hardening).
      allowFileAccess = false
      allowContentAccess = false
      @Suppress("DEPRECATION")
      allowFileAccessFromFileURLs = false
      @Suppress("DEPRECATION")
      allowUniversalAccessFromFileURLs = false
      loadsImagesAutomatically = true
      useWideViewPort = true
      loadWithOverviewMode = true
      setSupportZoom(false)
      builtInZoomControls = false
      displayZoomControls = false
      cacheMode = WebSettings.LOAD_DEFAULT
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        safeBrowsingEnabled = true
      }
    }
    // Spike only: lets Jo inspect IndexedDB / workers via chrome://inspect
    // on the test phone. Must be gated off before any production build.
    WebView.setWebContentsDebuggingEnabled(true)
    webChromeClient = object : WebChromeClient() {
      override fun onConsoleMessage(message: ConsoleMessage): Boolean {
        onConsole(
          mapOf(
            "level" to message.messageLevel().name,
            "message" to (message.message() ?: "")
          )
        )
        return true
      }
    }
    webViewClient = object : WebViewClientCompat() {
      override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest
      ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        // The spike is offline and self-contained: never navigate away from
        // the bundled origin (external links are dropped, not opened).
        val url: Uri = request.url
        return !(url.scheme == "https" && url.host == ASSET_HOST) && url.scheme != "about"
      }

      override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        emitNavigationState(view, url, loading = true)
      }

      override fun onPageFinished(view: WebView, url: String?) {
        emitNavigationState(view, url, loading = false)
        onLoadEnd(
          mapOf(
            "url" to (url ?: ""),
            "canGoBack" to view.canGoBack()
          )
        )
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
        super.doUpdateVisitedHistory(view, url, isReload)
        // Hash-route changes land here; keeps canGoBack fresh for the
        // Android back button without a full page load.
        emitNavigationState(view, url, loading = false)
      }

      // WebViewClientCompat: the WebResourceError overload is final; the
      // overridable hook takes WebResourceErrorCompat (CI runs 50182752145/50183678799).
      override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceErrorCompat
      ) {
        if (request.isForMainFrame) {
          onError(
            mapOf(
              "url" to request.url.toString(),
              "code" to error.errorCode,
              "description" to (error.description?.toString() ?: "unknown error")
            )
          )
        }
      }

      override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: WebResourceResponse
      ) {
        if (request.isForMainFrame) {
          onError(
            mapOf(
              "url" to request.url.toString(),
              "code" to errorResponse.statusCode,
              "description" to (errorResponse.reasonPhrase ?: "HTTP error")
            )
          )
        }
      }
    }
  }

  init {
    addView(webView)
  }

  fun loadInitial(uri: String) {
    if (destroyed || uri.isEmpty() || uri == initialUri) {
      return
    }
    initialUri = uri
    webView.loadUrl(uri)
  }

  fun handleCommand(verb: String) {
    if (destroyed) {
      return
    }
    when (verb) {
      "back" -> if (webView.canGoBack()) webView.goBack()
      "reload" -> webView.reload()
      "pause" -> webView.onPause()
      "resume" -> webView.onResume()
    }
  }

  fun destroyWebView() {
    if (destroyed) {
      return
    }
    destroyed = true
    webView.stopLoading()
    webView.webChromeClient = null
    removeView(webView)
    webView.destroy()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!destroyed) {
      webView.onResume()
    }
  }

  override fun onDetachedFromWindow() {
    if (!destroyed) {
      webView.onPause()
    }
    super.onDetachedFromWindow()
  }

  private fun emitNavigationState(view: WebView, url: String?, loading: Boolean) {
    onNavigationStateChange(
      mapOf(
        "url" to (url ?: view.url ?: ""),
        "canGoBack" to view.canGoBack(),
        "loading" to loading
      )
    )
  }

  companion object {
    private const val ASSET_HOST = "appassets.androidplatform.net"
  }
}
