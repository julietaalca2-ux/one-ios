import SwiftUI
import WebKit
import UserNotifications

// Origen https virtual: YouTube exige un Referer/origin v谩lido (evita errores 152/153)
private let appOrigin = URL(string: "https://app.proyect.one")!

// Interruptor del segundo plano de YouTube: pon茅 false y volv茅 a compilar para desactivarlo.
// OJO: la pol铆tica de YouTube API lo proh铆be; el riesgo es la suspensi贸n de tu clave de API.
private let ytBackgroundEnabled = true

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

        // Versi贸n real de la app (para Configuraci贸n)
        let info = Bundle.main.infoDictionary ?? [:]
        let appVersion = (info["CFBundleShortVersionString"] as? String) ?? "1.0"
        let appBuild = (info["CFBundleVersion"] as? String) ?? ""
        let appInfoShim = "window.OneAppInfo = { version: \"\(appVersion)\", build: \"\(appBuild)\" };"
        config.userContentController.addUserScript(
            WKUserScript(source: appInfoShim, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        // Puente para iniciar sesi贸n con Google (lo hace el c贸digo nativo)
        let googleShim = """
        window.OneGoogle = {
          _cb: {}, _n: 0,
          _call: function (action) {
            var self = window.OneGoogle;
            return new Promise(function (res, rej) {
              var id = ++self._n;
              self._cb[id] = { res: res, rej: rej };
              try { window.webkit.messageHandlers.oneGoogle.postMessage({ id: id, action: action }); }
              catch (e) { delete self._cb[id]; rej(e); }
            });
          },
          _done: function (id, ok, payload) {
            var c = window.OneGoogle._cb[id];
            if (!c) return;
            delete window.OneGoogle._cb[id];
            if (ok) { c.res(payload); } else { c.rej(new Error(payload)); }
          },
          signIn: function () { return window.OneGoogle._call('signIn'); },
          signOut: function () { return window.OneGoogle._call('signOut'); },
          status: function () { return window.OneGoogle._call('status'); },
          getToken: function () { return window.OneGoogle._call('getToken'); }
        };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: googleShim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "oneGoogle")

        // Puente de Spotify (prueba de reproducci贸n dentro de ONE)
        let spotifyShim = """
        window.OneSpotify = {
          _cb: {}, _n: 0,
          _call: function (action) {
            var self = window.OneSpotify;
            return new Promise(function (res, rej) {
              var id = ++self._n;
              self._cb[id] = { res: res, rej: rej };
              try { window.webkit.messageHandlers.oneSpotify.postMessage({ id: id, action: action }); }
              catch (e) { delete self._cb[id]; rej(e); }
            });
          },
          _done: function (id, ok, payload) {
            var c = window.OneSpotify._cb[id];
            if (!c) return;
            delete window.OneSpotify._cb[id];
            if (ok) { c.res(payload); } else { c.rej(new Error(payload)); }
          },
          signIn: function () { return window.OneSpotify._call('signIn'); },
          signOut: function () { return window.OneSpotify._call('signOut'); },
          status: function () { return window.OneSpotify._call('status'); },
          getToken: function () { return window.OneSpotify._call('getToken'); }
        };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: spotifyShim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "oneSpotify")

        // Puente de mensajes y salas (Firebase): window.OneSocial
        let socialShim = """
        window.OneSocial = {
          _cb: {}, _n: 0, _ls: {},
          call: function (action, args) {
            var self = window.OneSocial;
            return new Promise(function (res, rej) {
              var id = ++self._n;
              self._cb[id] = { res: res, rej: rej };
              try { window.webkit.messageHandlers.oneSocial.postMessage({ id: id, action: action, args: args || {} }); }
              catch (e) { delete self._cb[id]; rej(e); }
            });
          },
          _done: function (id, ok, payload) {
            var c = window.OneSocial._cb[id];
            if (!c) return;
            delete window.OneSocial._cb[id];
            if (ok) { c.res(payload); } else { c.rej(new Error(payload)); }
          },
          on: function (ev, fn) {
            var l = window.OneSocial._ls;
            (l[ev] = l[ev] || []).push(fn);
          },
          _emit: function (ev, payload) {
            ((window.OneSocial._ls[ev]) || []).forEach(function (fn) { try { fn(payload); } catch (e) {} });
          }
        };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: socialShim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "oneSocial")

        // Puente de la lupa de la sala: abre la b煤squeda de YouTube dentro de la app
        config.userContentController.add(context.coordinator, name: "oneYtSearch")
        config.userContentController.add(context.coordinator, name: "oneBrowser")
        // Vibración al ritmo (Taptic Engine)
        config.userContentController.add(context.coordinator, name: "oneHaptic")

        if ytBackgroundEnabled {
            // Dentro del iframe de YouTube, la p谩gina siempre "se ve" como visible
            let ytVisible = """
            (function () {
              try {
                var h = location.hostname || '';
                if (h.indexOf('youtube.com') < 0 && h.indexOf('youtube-nocookie.com') < 0) return;
                Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } });
                Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
                document.addEventListener('visibilitychange', function (e) { e.stopImmediatePropagation(); }, true);
              } catch (e) {}
            })();
            """
            config.userContentController.addUserScript(
                WKUserScript(source: ytVisible, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        }

        let wv = WKWebView(frame: .zero, configuration: config)
        context.coordinator.webView = wv
        FirebaseSocial.shared.onEvent = { [weak wv] event, payload in
            DispatchQueue.main.async {
                wv?.evaluateJavaScript(
                    "window.OneSocial && window.OneSocial._emit(\(Coordinator.json(event)), \(Coordinator.json(payload)));",
                    completionHandler: nil)
            }
        }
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
            <p>Copi谩 index.html, app.css, app.js y one-engine.js en esa carpeta.</p></body>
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
        let social = read("firebase-bridge.js") ?? ""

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
                                         with: "<script>\n\(safeJS(app))\n</script>\n<script>\n\(safeJS(extras))\n</script>\n<script>\n\(safeJS(social))\n</script>")
        return html
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {

        weak var webView: WKWebView?

        override init() {
            super.init()
            guard ytBackgroundEnabled else { return }
            let nc = NotificationCenter.default
            nc.addObserver(self, selector: #selector(appLeftForeground),
                           name: UIApplication.willResignActiveNotification, object: nil)
            nc.addObserver(self, selector: #selector(appLeftForeground),
                           name: UIApplication.didEnterBackgroundNotification, object: nil)
            nc.addObserver(self, selector: #selector(appBecameActive),
                           name: UIApplication.didBecomeActiveNotification, object: nil)
        }

        deinit { NotificationCenter.default.removeObserver(self) }

        // Al bloquear o salir de la app: pide al reproductor que siga (con unos reintentos)
        @objc private func appLeftForeground() {
            var task = UIBackgroundTaskIdentifier.invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "oneKeepYT") {
                UIApplication.shared.endBackgroundTask(task)
                task = .invalid
            }
            let delays: [Double] = [0.0, 0.4, 1.2, 2.5, 4.0]
            for (i, delay) in delays.enumerated() {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    self?.webView?.evaluateJavaScript(
                        "window.__oneKeepYtAlive && window.__oneKeepYtAlive(\(i == 0));",
                        completionHandler: nil)
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 5.0) {
                if task != .invalid {
                    UIApplication.shared.endBackgroundTask(task)
                    task = .invalid
                }
            }
        }

        @objc private func appBecameActive() {
            webView?.evaluateJavaScript("window.__oneWantPlay = false;", completionHandler: nil)
        }

        // Avisos del sistema con sonido
        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage) {
            if message.name == "oneSocial" { handleSocial(message); return }
            if message.name == "oneGoogle" { handleGoogle(message); return }
            if message.name == "oneSpotify" { handleSpotify(message); return }
            if message.name == "oneYtSearch" {
                let q = ((message.body as? [String: Any])?["q"] as? String) ?? ""
                presentYouTubeSearch(query: q); return
            }
            if message.name == "oneBrowser" { presentBrowser(message.body); return }
            if message.name == "oneHaptic" { handleHaptic(message); return }
            guard message.name == "oneNotif", let d = message.body as? [String: Any] else { return }
            let content = UNMutableNotificationContent()
            let title = (d["title"] as? String) ?? ""
            content.title = title.isEmpty ? "ONE" : title
            content.body = (d["body"] as? String) ?? ""
            content.sound = .default
            UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }

        // Mensajes y salas: responde a window.OneSocial.call(...)
        private func handleSocial(_ message: WKScriptMessage) {
            guard let d = message.body as? [String: Any],
                  let id = d["id"] as? Int,
                  let action = d["action"] as? String else { return }
            let args = (d["args"] as? [String: Any]) ?? [:]
            let wv = message.webView

            func reply(_ r: Result<Any, Error>) {
                var ok = true
                var payload = "null"
                switch r {
                case .success(let v): payload = Coordinator.json(v)
                case .failure(let e): ok = false; payload = Coordinator.json(e.localizedDescription)
                }
                DispatchQueue.main.async {
                    wv?.evaluateJavaScript("window.OneSocial._done(\(id), \(ok), \(payload));", completionHandler: nil)
                }
            }

            let fb = FirebaseSocial.shared
            switch action {
            case "start":
                fb.start { reply($0.map { $0 as Any }) }
            case "stop":
                fb.signOut()
                reply(.success(["ok": true]))
            case "updateUsername":
                fb.updateUsername((args["username"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "searchUsers":
                fb.searchUsers(query: (args["q"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "getChats":
                fb.getChats { reply($0.map { $0 as Any }) }
            case "openChat":
                fb.openChat(otherUid: (args["otherUid"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "closeChat":
                fb.closeChat()
                reply(.success(["ok": true]))
            case "sendMessage":
                fb.sendMessage(toUid: (args["toUid"] as? String) ?? "",
                               text: (args["text"] as? String) ?? "",
                               roomId: args["roomId"] as? String) { reply($0.map { $0 as Any }) }
            case "createRoom":
                fb.createRoom(videoId: (args["videoId"] as? String) ?? "",
                              title: (args["title"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "joinRoom":
                fb.joinRoom(roomId: (args["roomId"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "syncPlayer":
                fb.syncPlayer(videoId: (args["videoId"] as? String) ?? "",
                              isPlaying: (args["isPlaying"] as? Bool) ?? false,
                              currentTime: (args["currentTime"] as? NSNumber)?.doubleValue ?? 0,
                              title: (args["title"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "sendRoomChat":
                fb.sendRoomChat(text: (args["text"] as? String) ?? "") { reply($0.map { $0 as Any }) }
            case "leaveRoom":
                fb.leaveRoom { reply($0.map { $0 as Any }) }
            default:
                reply(.failure(NSError(domain: "ONESocial", code: 2,
                                       userInfo: [NSLocalizedDescriptionKey: "Acci贸n desconocida"])))
            }
        }

        // Login con Google: responde a window.OneGoogle.*
        private func handleGoogle(_ message: WKScriptMessage) {
            guard let d = message.body as? [String: Any],
                  let id = d["id"] as? Int,
                  let action = d["action"] as? String else { return }
            let wv = message.webView

            func reply(_ r: Result<Any, Error>) {
                var ok = true
                var payload = "null"
                switch r {
                case .success(let v): payload = Coordinator.json(v)
                case .failure(let e): ok = false; payload = Coordinator.json(e.localizedDescription)
                }
                DispatchQueue.main.async {
                    wv?.evaluateJavaScript("window.OneGoogle._done(\(id), \(ok), \(payload));", completionHandler: nil)
                }
            }

            switch action {
            case "signIn":
                GoogleAuth.shared.signIn { reply($0.map { $0 as Any }) }
            case "signOut":
                GoogleAuth.shared.signOut()
                reply(.success(GoogleAuth.shared.status()))
            case "status":
                reply(.success(GoogleAuth.shared.status()))
            case "getToken":
                GoogleAuth.shared.getToken { reply($0.map { ["accessToken": $0] as Any }) }
            default:
                reply(.failure(NSError(domain: "ONEGoogle", code: 2,
                                       userInfo: [NSLocalizedDescriptionKey: "Acci贸n desconocida"])))
            }
        }

        // Login con Spotify: responde a window.OneSpotify.*
        private func handleSpotify(_ message: WKScriptMessage) {
            guard let d = message.body as? [String: Any],
                  let id = d["id"] as? Int,
                  let action = d["action"] as? String else { return }
            let wv = message.webView

            func reply(_ r: Result<Any, Error>) {
                var ok = true
                var payload = "null"
                switch r {
                case .success(let v): payload = Coordinator.json(v)
                case .failure(let e): ok = false; payload = Coordinator.json(e.localizedDescription)
                }
                DispatchQueue.main.async {
                    wv?.evaluateJavaScript("window.OneSpotify._done(\(id), \(ok), \(payload));", completionHandler: nil)
                }
            }

            switch action {
            case "signIn":
                SpotifyAuth.shared.signIn { reply($0.map { $0 as Any }) }
            case "signOut":
                SpotifyAuth.shared.signOut()
                reply(.success(SpotifyAuth.shared.status()))
            case "status":
                reply(.success(SpotifyAuth.shared.status()))
            case "getToken":
                SpotifyAuth.shared.getToken { reply($0.map { ["accessToken": $0] as Any }) }
            default:
                reply(.failure(NSError(domain: "ONESpotify", code: 2,
                                       userInfo: [NSLocalizedDescriptionKey: "Acci贸n desconocida"])))
            }
        }

        // Navegador interno (Crunchyroll): solo abre sitios de la lista permitida
        private static let browserAllowedHosts = ["crunchyroll.com"]
        private let stage = StageBrowser()

        private static func allowedURL(_ s: String?) -> URL? {
            guard let s = s, let url = URL(string: s), url.scheme == "https",
                  let host = url.host?.lowercased(),
                  browserAllowedHosts.contains(where: { host == $0 || host.hasSuffix("." + $0) })
            else { return nil }
            return url
        }

        // Vibración al ritmo: l = 1 suave, l = 2 media (golpe fuerte del compás)
        private let hapticLight = UIImpactFeedbackGenerator(style: .light)
        private let hapticMedium = UIImpactFeedbackGenerator(style: .medium)

        private func handleHaptic(_ message: WKScriptMessage) {
            let level = ((message.body as? [String: Any])?["l"] as? Int) ?? 1
            if level >= 2 {
                hapticMedium.impactOccurred()
                hapticMedium.prepare()
            } else {
                hapticLight.impactOccurred()
                hapticLight.prepare()
            }
        }

        private func presentBrowser(_ body: Any) {
            guard let d = body as? [String: Any] else { return }
            let action = (d["action"] as? String) ?? "open"

            switch action {
            case "stage":
                // Pantalla de Crunchyroll dentro de la sala (coordenadas en px CSS = puntos)
                guard let host = webView,
                      let x = (d["x"] as? NSNumber)?.doubleValue, let y = (d["y"] as? NSNumber)?.doubleValue,
                      let wd = (d["w"] as? NSNumber)?.doubleValue, let ht = (d["h"] as? NSNumber)?.doubleValue,
                      wd > 1, ht > 1 else { return }
                let hidden = (d["hidden"] as? Bool) ?? false
                let frame = CGRect(x: x, y: y, width: wd, height: ht)
                stage.show(url: Coordinator.allowedURL(d["url"] as? String), in: host, frame: frame, hidden: hidden)
                return
            case "stageHide":
                stage.update(frame: .zero, hidden: true)
                return
            case "stageClose":
                stage.close()
                return
            default:
                break
            }

            guard let url = Coordinator.allowedURL(d["url"] as? String) else { return }
            guard let top = Coordinator.topViewController() else { return }
            if let nav = top as? UINavigationController, nav.viewControllers.first is StreamBrowserController {
                return   // ya est谩 abierto
            }
            let title = (d["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Navegador"

            let vc: StreamBrowserController
            if action == "pick" {
                // Elegir un anime/episodio: al tocar un episodio la ventana se cierra y vuelve a la sala
                vc = StreamBrowserController(url: url, title: title) { [weak self] u, t in
                    let js = "window.__oneCrPicked && window.__oneCrPicked(\(Coordinator.json(u)), \(Coordinator.json(t)));"
                    self?.webView?.evaluateJavaScript(js, completionHandler: nil)
                }
            } else {
                vc = StreamBrowserController(url: url, title: title)
            }
            let nav = UINavigationController(rootViewController: vc)
            nav.overrideUserInterfaceStyle = .dark
            nav.modalPresentationStyle = .fullScreen
            top.present(nav, animated: true)
        }

        // B煤squeda de YouTube dentro de la app (ventana que sube desde abajo)
        private func presentYouTubeSearch(query: String = "") {
            guard let top = Coordinator.topViewController() else { return }
            if let nav = top as? UINavigationController, nav.viewControllers.first is YouTubeSearchController {
                return   // ya est谩 abierta
            }
            let vc = YouTubeSearchController(query: query) { [weak self] id, title in
                let js = "window.__oneYtPicked && window.__oneYtPicked(\(Coordinator.json(id)), \(Coordinator.json(title)));"
                self?.webView?.evaluateJavaScript(js, completionHandler: nil)
            }
            let nav = UINavigationController(rootViewController: vc)
            nav.overrideUserInterfaceStyle = .dark
            top.present(nav, animated: true)
        }

        static func topViewController() -> UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first
            var vc = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
                ?? scene?.windows.first?.rootViewController
            while let p = vc?.presentedViewController { vc = p }
            return vc
        }

        static func json(_ v: Any) -> String {
            if JSONSerialization.isValidJSONObject(v),
               let d = try? JSONSerialization.data(withJSONObject: v),
               let s = String(data: d, encoding: .utf8) { return s }
            if let s = v as? String,
               let d = try? JSONSerialization.data(withJSONObject: [s]),
               let arr = String(data: d, encoding: .utf8) { return String(arr.dropFirst().dropLast()) }
            return "null"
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

        // Permiso de micr贸fono/c谩mara dentro de la web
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
