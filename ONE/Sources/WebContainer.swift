import SwiftUI
import WebKit
import UserNotifications

// Origen https virtual: YouTube exige un Referer/origin válido (evita errores 152/153)
private let appOrigin = URL(string: "https://app.proyect.one")!

struct WebContainer: UIViewRepresentable {

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = true

        // Reemplazo del puente Android "OneNativeNotif"
        let shim = """
        window.OneNativeNotif = {
          showSystemNotification: function(title, body, icon) {
            try { window.webkit.messageHandlers.oneNotif.postMessage({title: title || '', body: body || ''}); } catch (e) {}
          }
        };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "oneNotif")

        let wv = WKWebView(frame: .zero, configuration: config)
        let bg = UIColor(red: 5/255, green: 5/255, blue: 8/255, alpha: 1)
        wv.isOpaque = false
        wv.backgroundColor = bg
        wv.scrollView.backgroundColor = bg
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.scrollView.bounces = false
        wv.scrollView.minimumZoomScale = 1
        wv.scrollView.maximumZoomScale = 1
        wv.navigationDelegate = context.coordinator
        wv.uiDelegate = context.coordinator
        if #available(iOS 16.4, *) { wv.isInspectable = true }

        if let html = Self.buildHTML() {
            wv.loadHTMLString(html, baseURL: appOrigin)
        } else {
            wv.loadHTMLString("""
            <body style="background:#050508;color:#fff;font-family:sans-serif;padding:48px 24px">
            <h3 style="color:#00E5FF">Faltan archivos en ONE/Web</h3>
            <p>Copiá index.html, app.css, app.js y one-engine.js en esa carpeta.</p></body>
            """, baseURL: nil)
        }
        return wv
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    // Une index.html + app.css + one-engine.js + app.js (+ ios-extras.js) en un solo documento
    static func buildHTML() -> String? {
        guard let base = Bundle.main.url(forResource: "Web", withExtension: nil) else { return nil }
        func read(_ name: String) -> String? {
            try? String(contentsOf: base.appendingPathComponent(name), encoding: .utf8)
        }
        guard var html = read("index.html"),
              let css = read("app.css"),
              let engine = read("one-engine.js"),
              let app = read("app.js") else { return nil }
        let extras = read("ios-extras.js") ?? ""

        func safeJS(_ s: String) -> String { s.replacingOccurrences(of: "</script", with: "<\\/script") }

        // viewport-fit=cover para que env(safe-area-inset-*) funcione (notch / barra inferior)
        html = html.replacingOccurrences(of: "user-scalable=no", with: "user-scalable=no, viewport-fit=cover")

        // Ajuste de zona segura para la sala (notch arriba, barra inferior abajo)
        let safeAreaFix = """
        <style>
        html body #roomOverlay.active {
          padding-top: calc(env(safe-area-inset-top, 0px) + 6px) !important;
          padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 12px) !important;
        }
        html body #roomSearchPopover {
          top: calc(env(safe-area-inset-top, 0px) + 56px) !important;
        }
        </style>
        """
        html = html.replacingOccurrences(of: "</head>", with: safeAreaFix + "</head>")

        html = html.replacingOccurrences(of: "<link rel=\"stylesheet\" href=\"app.css\">", with: "<style>\n\(css)\n</style>")
        html = html.replacingOccurrences(of: "<script src=\"one-engine.js\"></script>", with: "<script>\n\(safeJS(engine))\n</script>")
        html = html.replacingOccurrences(of: "<script src=\"app.js\"></script>",
                                         with: "<script>\n\(safeJS(app))\n</script>\n<script>\n\(safeJS(extras))\n</script>")
        return html
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {

        // Avisos del sistema con sonido
        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage) {
            guard message.name == "oneNotif", let d = message.body as? [String: Any] else { return }
            let content = UNMutableNotificationContent()
            let title = (d["title"] as? String) ?? ""
            content.title = title.isEmpty ? "ONE" : title
            content.body = (d["body"] as? String) ?? ""
            content.sound = .default
            UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }

        // Links tocados (Discord, Instagram...) se abren en Safari
        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if navigationAction.navigationType == .linkActivated,
               let url = navigationAction.request.url,
               let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        // window.open(...) -> Safari
        func webView(_ webView: WKWebView,
                     createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction,
                     windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = navigationAction.request.url { UIApplication.shared.open(url) }
            return nil
        }

        // Permiso de micrófono/cámara dentro de la web
        @available(iOS 15.0, *)
        func webView(_ webView: WKWebView,
                     requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo,
                     type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(.grant)
        }
    }
}
