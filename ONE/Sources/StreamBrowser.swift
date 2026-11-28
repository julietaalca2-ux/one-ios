import UIKit
import WebKit

/// Navegador dentro de ONE para servicios con cuenta propia (por ahora Crunchyroll).
/// Cada persona inicia sesión con SU suscripción; el login queda guardado entre usos.
/// ONE no toca el video ni su protección: es solo una ventana del sitio dentro de la app.
final class StreamBrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {

    private let startURL: URL
    private let pageTitle: String
    private let onPick: ((String, String) -> Void)?
    private var picked = false
    private var webView: WKWebView!
    private let spinner = UIActivityIndicatorView(style: .large)

    /// Se inyecta en Crunchyroll: al tocar un episodio (/watch/ID) avisa a la app y no abre la página
    private static let hookJS = #"""
    (function () {
      if (window.__oneCrHook) return;
      window.__oneCrHook = true;
      var RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/[A-Za-z0-9]+/;
      function isWatch(u) {
        try { var x = new URL(u, location.href);
          return /(^|\.)crunchyroll\.com$/.test(x.hostname) && RE.test(x.pathname) ? x.href : null; }
        catch (e) { return null; }
      }
      function send(href, title) {
        try { window.webkit.messageHandlers.oneCrPick.postMessage({ url: href, title: title || document.title || '' }); return true; }
        catch (e) { return false; }
      }
      document.addEventListener('click', function (ev) {
        var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if (!a) return;
        var href = isWatch(a.href);
        if (!href) return;
        ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
        var t = a.getAttribute('aria-label') || a.title || a.textContent || '';
        send(href, String(t).trim().split('\n')[0].slice(0, 140));
      }, true);
      ['pushState', 'replaceState'].forEach(function (k) {
        var orig = history[k];
        history[k] = function (st, t, u) {
          var href = u ? isWatch(u) : null;
          if (href && send(href, document.title)) return;
          return orig.apply(history, arguments);
        };
      });
    })();
    """#

    private static let userAgent =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"

    init(url: URL, title: String, onPick: ((String, String) -> Void)? = nil) {
        self.startURL = url
        self.pageTitle = title
        self.onPick = onPick
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 5/255, green: 5/255, blue: 8/255, alpha: 1)
        title = pageTitle
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "Cerrar", style: .done, target: self, action: #selector(closeTapped))
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(barButtonSystemItem: .refresh, target: self, action: #selector(reloadTapped)),
            UIBarButtonItem(image: UIImage(systemName: "chevron.backward"),
                            style: .plain, target: self, action: #selector(backTapped))
        ]

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = true
        if #available(iOS 15.4, *) { config.preferences.isElementFullscreenEnabled = true }
        // Almacén por defecto: la sesión iniciada se conserva
        if onPick != nil {
            config.userContentController.addUserScript(
                WKUserScript(source: Self.hookJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            config.userContentController.add(StageScriptProxy(self), name: "oneCrPick")
        }

        webView = WKWebView(frame: .zero, configuration: config)
        webView.customUserAgent = Self.userAgent
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        spinner.color = .white
        spinner.hidesWhenStopped = true
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])

        webView.load(URLRequest(url: startURL))
    }

    @objc private func closeTapped() {
        // Cortar el audio/video antes de cerrar
        webView.loadHTMLString("", baseURL: nil)
        dismiss(animated: true)
    }

    // Se tocó un episodio: cerrar la ventana y que ONE lo cargue en la pantalla de la sala
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == "oneCrPick", !picked,
              let d = message.body as? [String: Any],
              let u = d["url"] as? String,
              let url = URL(string: u), url.scheme == "https",
              (url.host ?? "").lowercased().hasSuffix("crunchyroll.com") else { return }
        picked = true
        let title = (d["title"] as? String) ?? ""
        webView.loadHTMLString("", baseURL: nil)
        dismiss(animated: true) { [onPick] in onPick?(u, title) }
    }

    @objc private func reloadTapped() { webView.reload() }

    @objc private func backTapped() {
        if webView.canGoBack { webView.goBack() }
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        spinner.startAnimating()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        spinner.stopAnimating()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        spinner.stopAnimating()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        spinner.stopAnimating()
    }

    // MARK: - WKUIDelegate: los enlaces que quieren abrir ventana nueva se abren acá mismo

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }
}


/// Evita el ciclo de referencias entre el WebView y su controlador
private final class StageScriptProxy: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Pantalla de Crunchyroll dentro de la sala: un WebView que se coloca justo encima del recuadro
/// del reproductor. Carga la página de Crunchyroll tal cual (con la cuenta de cada persona);
/// ONE solo decide dónde mostrarla.
final class StageBrowser: NSObject, WKNavigationDelegate, WKUIDelegate {

    private var web: WKWebView?
    private var currentURL: String?

    private static let userAgent =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"

    func show(url: URL?, in host: UIView, frame: CGRect, hidden: Bool) {
        if web == nil {
            let config = WKWebViewConfiguration()
            config.allowsInlineMediaPlayback = true
            config.mediaTypesRequiringUserActionForPlayback = []
            config.allowsPictureInPictureMediaPlayback = true
            if #available(iOS 15.4, *) { config.preferences.isElementFullscreenEnabled = true }
            let w = WKWebView(frame: frame, configuration: config)
            w.customUserAgent = Self.userAgent
            w.navigationDelegate = self
            w.uiDelegate = self
            w.isOpaque = false
            w.backgroundColor = UIColor(red: 9/255, green: 10/255, blue: 18/255, alpha: 1)
            w.scrollView.backgroundColor = w.backgroundColor
            w.scrollView.contentInsetAdjustmentBehavior = .never
            w.layer.cornerRadius = 16
            w.clipsToBounds = true
            host.addSubview(w)
            web = w
        }
        guard let w = web else { return }
        if w.superview !== host { host.addSubview(w) }
        w.frame = frame
        w.isHidden = hidden
        if let url = url, currentURL != url.absoluteString {
            currentURL = url.absoluteString
            w.load(URLRequest(url: url))
        }
    }

    func update(frame: CGRect, hidden: Bool) {
        guard let w = web else { return }
        w.frame = frame
        w.isHidden = hidden
    }

    func close() {
        guard let w = web else { return }
        w.loadHTMLString("", baseURL: nil)   // corta el audio/video
        w.removeFromSuperview()
        web = nil
        currentURL = nil
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }
}
