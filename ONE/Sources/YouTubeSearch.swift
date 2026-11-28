import UIKit
import WebKit

/// Ventana con YouTube (versión celular) para buscar música y videos.
/// Al tocar un video NO se abre la página del video: se cierra la ventana
/// y ONE lo reproduce en su propio reproductor de la sala.
final class YouTubeSearchController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {

    private let onPick: (String, String) -> Void
    private var webView: WKWebView!
    private let spinner = UIActivityIndicatorView(style: .large)
    private var picked = false

    private static let userAgent =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

    // Se inyecta en la página de YouTube: detecta el toque en un video y avisa a la app
    private static let hookJS = #"""
    (function () {
      if (window.__oneYtHook) return;
      window.__oneYtHook = true;
      function idFrom(u) {
        try {
          var x = new URL(u, location.href);
          var h = x.hostname;
          if (h === 'youtu.be') return x.pathname.slice(1).split('/')[0];
          if (h.indexOf('youtube.com') < 0) return null;
          if (x.pathname === '/watch') return x.searchParams.get('v');
          var m = x.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/);
          return m ? m[2] : null;
        } catch (e) { return null; }
      }
      function send(id, title) {
        if (!/^[\w-]{11}$/.test(id || '')) return false;
        try { window.webkit.messageHandlers.oneYtPick.postMessage({ id: id, title: title || '' }); } catch (e) { return false; }
        return true;
      }
      document.addEventListener('click', function (ev) {
        var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if (!a) return;
        var id = idFrom(a.href);
        if (!id) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        var t = a.getAttribute('aria-label') || a.title || a.textContent || '';
        send(id, String(t).trim().split('\n')[0].slice(0, 140));
      }, true);
      ['pushState', 'replaceState'].forEach(function (k) {
        var orig = history[k];
        history[k] = function (s, t, u) {
          var id = u ? idFrom(u) : null;
          if (id && send(id, document.title)) return;
          return orig.apply(history, arguments);
        };
      });
    })();
    """#

    private let query: String

    init(query: String = "", onPick: @escaping (String, String) -> Void) {
        self.query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        self.onPick = onPick
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        let bg = UIColor(red: 5/255, green: 5/255, blue: 8/255, alpha: 1)
        view.backgroundColor = bg
        title = "Buscar en YouTube"
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "Cerrar", style: .done, target: self, action: #selector(closeTapped))

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = .all
        config.userContentController.addUserScript(
            WKUserScript(source: Self.hookJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(WeakScriptHandler(self), name: "oneYtPick")

        let wv = WKWebView(frame: .zero, configuration: config)
        wv.customUserAgent = Self.userAgent
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.isOpaque = false
        wv.backgroundColor = bg
        wv.scrollView.backgroundColor = bg
        wv.allowsBackForwardNavigationGestures = true
        wv.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(wv)
        NSLayoutConstraint.activate([
            wv.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            wv.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            wv.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        webView = wv

        spinner.color = .white
        spinner.hidesWhenStopped = true
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])

        var start = "https://m.youtube.com/"
        if !query.isEmpty,
           let enc = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) {
            start = "https://m.youtube.com/results?search_query=" + enc
        }
        if let url = URL(string: start) {
            wv.load(URLRequest(url: url))
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
            // corta cualquier audio o video que haya quedado en la ventana
            webView?.loadHTMLString("", baseURL: nil)
        }
    }

    @objc private func closeTapped() {
        dismiss(animated: true)
    }

    // MARK: - Video elegido

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == "oneYtPick",
              let d = message.body as? [String: Any],
              let id = d["id"] as? String else { return }
        pick(id: id, fallbackTitle: (d["title"] as? String) ?? "")
    }

    private static func validID(_ id: String) -> Bool {
        guard id.count == 11 else { return false }
        return id.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
    }

    private static func videoID(from url: URL) -> String? {
        guard let host = url.host?.lowercased() else { return nil }
        if host == "youtu.be" {
            let id = url.pathComponents.dropFirst().first ?? ""
            return validID(id) ? id : nil
        }
        guard host.hasSuffix("youtube.com") else { return nil }
        if url.path == "/watch",
           let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
           let v = items.first(where: { $0.name == "v" })?.value, validID(v) {
            return v
        }
        let parts = url.pathComponents
        if parts.count >= 3, ["shorts", "live", "embed"].contains(parts[1]), validID(parts[2]) {
            return parts[2]
        }
        return nil
    }

    private func pick(id: String, fallbackTitle: String) {
        guard !picked, Self.validID(id) else { return }
        picked = true
        webView.stopLoading()
        spinner.startAnimating()

        // Pregunta a YouTube (oEmbed, sin clave) el título y si el video se puede incrustar
        var comps = URLComponents(string: "https://www.youtube.com/oembed")!
        comps.queryItems = [
            URLQueryItem(name: "url", value: "https://www.youtube.com/watch?v=\(id)"),
            URLQueryItem(name: "format", value: "json")
        ]
        guard let url = comps.url else { finish(id: id, title: fallbackTitle); return }
        let req = URLRequest(url: url, timeoutInterval: 2.5)
        URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            var title: String?
            var blocked = false
            if let http = response as? HTTPURLResponse, [401, 403, 404].contains(http.statusCode) {
                blocked = true
            } else if let data = data,
                      let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let t = j["title"] as? String, !t.isEmpty {
                title = t
            }
            DispatchQueue.main.async {
                guard let self = self else { return }
                if blocked { self.notEmbeddable(); return }
                self.finish(id: id, title: title ?? fallbackTitle)
            }
        }.resume()
    }

    private func finish(id: String, title: String) {
        let t = title.isEmpty ? "YouTube" : title
        let callback = onPick
        dismiss(animated: true) { callback(id, t) }
    }

    private func notEmbeddable() {
        spinner.stopAnimating()
        picked = false
        let a = UIAlertController(
            title: "No se puede reproducir acá",
            message: "Este video no permite reproducirse fuera de YouTube. Probá con otro.",
            preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        present(a, animated: true)
    }

    // MARK: - Navegación

    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.allow); return }

        // Respaldo: si YouTube navega a un video sin pasar por el toque detectado
        if navigationAction.targetFrame?.isMainFrame ?? true, let id = Self.videoID(from: url) {
            decisionHandler(.cancel)
            pick(id: id, fallbackTitle: "")
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if !["http", "https", "about", "data", "blob"].contains(scheme) {
            decisionHandler(.cancel)   // nada de abrir la app de YouTube ni otros esquemas
            return
        }
        // Google bloquea el inicio de sesión en ventanas como esta: ni lo intentamos
        if (url.host ?? "").lowercased() == "accounts.google.com" {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    // Ventanas emergentes: se ignoran
    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        return nil
    }
}

/// Evita que el WebView retenga al controlador (ciclo de memoria)
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}
