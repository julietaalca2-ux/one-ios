import Foundation
import AuthenticationServices
import CryptoKit
import Security
import UIKit

/// Login con Google (OAuth 2.0 + PKCE) sin librerías externas.
/// Usa ASWebAuthenticationSession, que Google sí permite (el WebView no).
final class GoogleAuth: NSObject, ASWebAuthenticationPresentationContextProviding {

    static let shared = GoogleAuth()

    private let clientID = "135043424057-24ues503e9ikpb7i6kerkjemfadm70gr.apps.googleusercontent.com"
    private let scopes = "openid email profile https://www.googleapis.com/auth/youtube.readonly"

    private var scheme: String {
        "com.googleusercontent.apps." + clientID.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
    }
    private var redirectURI: String { scheme + ":/oauth2redirect" }

    private var session: ASWebAuthenticationSession?
    private var accessToken: String?
    private var idToken: String?
    private var accessExpiry = Date.distantPast

    private let keychainService = "com.proyect.one.google"
    private let keychainAccount = "refresh_token"
    private let profileKey = "one_google_profile"

    private func fail(_ m: String) -> NSError {
        NSError(domain: "ONEGoogle", code: 1, userInfo: [NSLocalizedDescriptionKey: m])
    }

    // MARK: - Estado

    func status() -> [String: Any] {
        var out: [String: Any] = ["signedIn": loadRefreshToken() != nil]
        if let p = UserDefaults.standard.dictionary(forKey: profileKey) {
            for (k, v) in p { out[k] = v }
        }
        return out
    }

    func signOut() {
        deleteRefreshToken()
        accessToken = nil
        idToken = nil
        accessExpiry = .distantPast
        UserDefaults.standard.removeObject(forKey: profileKey)
    }

    // MARK: - Login

    func signIn(completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let verifier = GoogleAuth.randomString(32)
        let challenge = GoogleAuth.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        let state = GoogleAuth.randomString(16)

        var comps = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        comps.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: scopes),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state)
        ]
        guard let url = comps.url else { completion(.failure(fail("URL inválida"))); return }

        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] cb, err in
            guard let self = self else { return }
            self.session = nil
            if let err = err { completion(.failure(err)); return }
            guard let cb = cb,
                  let items = URLComponents(url: cb, resolvingAgainstBaseURL: false)?.queryItems else {
                completion(.failure(self.fail("Respuesta vacía de Google"))); return
            }
            if let e = items.first(where: { $0.name == "error" })?.value {
                completion(.failure(self.fail(e))); return
            }
            guard items.first(where: { $0.name == "state" })?.value == state,
                  let code = items.first(where: { $0.name == "code" })?.value else {
                completion(.failure(self.fail("Respuesta inválida de Google"))); return
            }
            self.exchange(code: code, verifier: verifier, completion: completion)
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        session = s
        DispatchQueue.main.async {
            if !s.start() { completion(.failure(self.fail("No se pudo abrir el login de Google"))) }
        }
    }

    private func exchange(code: String, verifier: String,
                          completion: @escaping (Result<[String: Any], Error>) -> Void) {
        postToken([
            "client_id": clientID,
            "code": code,
            "code_verifier": verifier,
            "redirect_uri": redirectURI,
            "grant_type": "authorization_code"
        ]) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .failure(let e): completion(.failure(e))
            case .success(let json):
                self.store(json)
                self.fetchProfile { completion(.success(self.status())) }
            }
        }
    }

    // MARK: - Token de acceso (para la API de YouTube)

    func getToken(completion: @escaping (Result<String, Error>) -> Void) {
        if let t = accessToken, accessExpiry > Date().addingTimeInterval(60) {
            completion(.success(t)); return
        }
        guard let refresh = loadRefreshToken() else {
            completion(.failure(fail("No hay sesión de Google"))); return
        }
        postToken([
            "client_id": clientID,
            "refresh_token": refresh,
            "grant_type": "refresh_token"
        ]) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .failure(let e): completion(.failure(e))
            case .success(let json):
                self.store(json)
                if let t = self.accessToken { completion(.success(t)) }
                else { completion(.failure(self.fail("Google no devolvió token"))) }
            }
        }
    }

    /// Tokens que Firebase Auth necesita (id_token + access_token de Google)
    func getAuthTokens(completion: @escaping (Result<(idToken: String, accessToken: String), Error>) -> Void) {
        if let t = accessToken, let i = idToken, accessExpiry > Date().addingTimeInterval(60) {
            completion(.success((idToken: i, accessToken: t))); return
        }
        guard let refresh = loadRefreshToken() else {
            completion(.failure(fail("No hay sesión de Google"))); return
        }
        postToken([
            "client_id": clientID,
            "refresh_token": refresh,
            "grant_type": "refresh_token"
        ]) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .failure(let e): completion(.failure(e))
            case .success(let json):
                self.store(json)
                if let t = self.accessToken, let i = self.idToken {
                    completion(.success((idToken: i, accessToken: t)))
                } else {
                    completion(.failure(self.fail("Google no devolvió id_token")))
                }
            }
        }
    }

    private func store(_ json: [String: Any]) {
        if let i = json["id_token"] as? String { idToken = i }
        if let t = json["access_token"] as? String {
            accessToken = t
            let secs = (json["expires_in"] as? Double) ?? 3600
            accessExpiry = Date().addingTimeInterval(secs)
        }
        if let r = json["refresh_token"] as? String { saveRefreshToken(r) }
    }

    private func fetchProfile(done: @escaping () -> Void) {
        guard let t = accessToken else { done(); return }
        var req = URLRequest(url: URL(string: "https://openidconnect.googleapis.com/v1/userinfo")!)
        req.setValue("Bearer " + t, forHTTPHeaderField: "Authorization")
        URLSession.shared.dataTask(with: req) { data, _, _ in
            if let data = data,
               let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                var p: [String: Any] = [:]
                if let v = j["name"] as? String { p["name"] = v }
                if let v = j["email"] as? String { p["email"] = v }
                if let v = j["picture"] as? String { p["picture"] = v }
                UserDefaults.standard.set(p, forKey: self.profileKey)
            }
            done()
        }.resume()
    }

    private func postToken(_ params: [String: String],
                           completion: @escaping (Result<[String: Any], Error>) -> Void) {
        var req = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let body = params.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }
            .joined(separator: "&")
        req.httpBody = body.data(using: .utf8)
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            guard let self = self else { return }
            if let err = err { completion(.failure(err)); return }
            guard let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                completion(.failure(self.fail("Respuesta inválida del servidor"))); return
            }
            if let e = json["error"] as? String {
                let d = (json["error_description"] as? String) ?? e
                completion(.failure(self.fail(d))); return
            }
            completion(.success(json))
        }.resume()
    }

    // MARK: - Keychain

    private func keychainQuery() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: keychainService,
         kSecAttrAccount as String: keychainAccount]
    }

    private func saveRefreshToken(_ t: String) {
        SecItemDelete(keychainQuery() as CFDictionary)
        var add = keychainQuery()
        add[kSecValueData as String] = Data(t.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    private func loadRefreshToken() -> String? {
        var q = keychainQuery()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
              let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    private func deleteRefreshToken() {
        SecItemDelete(keychainQuery() as CFDictionary)
    }

    // MARK: - Utilidades

    private static func randomString(_ n: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: n)
        _ = SecRandomCopyBytes(kSecRandomDefault, n, &bytes)
        return base64url(Data(bytes))
    }

    private static func base64url(_ d: Data) -> String {
        d.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}
