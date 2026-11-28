import Foundation
import AuthenticationServices
import CryptoKit
import Security
import UIKit

/// Login con Spotify (OAuth 2.0 + PKCE) para la PRUEBA de reproducción dentro de ONE.
/// Igual que GoogleAuth: usa ASWebAuthenticationSession y guarda el refresh token en el Keychain.
final class SpotifyAuth: NSObject, ASWebAuthenticationPresentationContextProviding {

    static let shared = SpotifyAuth()

    // ⚠️ PEGÁ ACÁ tu Client ID de https://developer.spotify.com/dashboard
    // y en el dashboard registrá este Redirect URI EXACTO:  one-spotify://callback
    private let clientID = "a2e70d622aad413480a2e7b7d1525acc"

    private let scheme = "one-spotify"
    private var redirectURI: String { scheme + "://callback" }
    private let scopes = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state"

    private var session: ASWebAuthenticationSession?
    private var accessToken: String?
    private var accessExpiry = Date.distantPast

    private let keychainService = "com.proyect.one.spotify"
    private let keychainAccount = "refresh_token"
    private let profileKey = "one_spotify_profile"

    private var configured: Bool { !clientID.hasPrefix("PEGA_AQUI") && !clientID.isEmpty }

    private func fail(_ m: String) -> NSError {
        NSError(domain: "ONESpotify", code: 1, userInfo: [NSLocalizedDescriptionKey: m])
    }

    // MARK: - Estado

    func status() -> [String: Any] {
        var out: [String: Any] = [
            "configured": configured,
            "signedIn": loadRefreshToken() != nil,
            "redirectURI": redirectURI
        ]
        if let p = UserDefaults.standard.dictionary(forKey: profileKey) {
            for (k, v) in p { out[k] = v }
        }
        return out
    }

    func signOut() {
        deleteRefreshToken()
        accessToken = nil
        accessExpiry = .distantPast
        UserDefaults.standard.removeObject(forKey: profileKey)
    }

    // MARK: - Login

    func signIn(completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard configured else {
            completion(.failure(fail("Falta el Client ID de Spotify en SpotifyAuth.swift"))); return
        }
        let verifier = SpotifyAuth.randomString(48)
        let challenge = SpotifyAuth.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        let state = SpotifyAuth.randomString(16)

        var comps = URLComponents(string: "https://accounts.spotify.com/authorize")!
        comps.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "scope", value: scopes),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "state", value: state)
        ]
        guard let url = comps.url else { completion(.failure(fail("URL inválida"))); return }

        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] cb, err in
            guard let self = self else { return }
            self.session = nil
            if let err = err { completion(.failure(err)); return }
            guard let cb = cb,
                  let items = URLComponents(url: cb, resolvingAgainstBaseURL: false)?.queryItems else {
                completion(.failure(self.fail("Respuesta vacía de Spotify"))); return
            }
            if let e = items.first(where: { $0.name == "error" })?.value {
                completion(.failure(self.fail(e))); return
            }
            guard items.first(where: { $0.name == "state" })?.value == state,
                  let code = items.first(where: { $0.name == "code" })?.value else {
                completion(.failure(self.fail("Respuesta inválida de Spotify"))); return
            }
            self.exchange(code: code, verifier: verifier, completion: completion)
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        session = s
        DispatchQueue.main.async {
            if !s.start() { completion(.failure(self.fail("No se pudo abrir el login de Spotify"))) }
        }
    }

    private func exchange(code: String, verifier: String,
                          completion: @escaping (Result<[String: Any], Error>) -> Void) {
        postToken([
            "client_id": clientID,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirectURI,
            "code_verifier": verifier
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

    // MARK: - Token de acceso (lo usa el SDK de reproducción)

    func getToken(completion: @escaping (Result<String, Error>) -> Void) {
        if let t = accessToken, accessExpiry > Date().addingTimeInterval(60) {
            completion(.success(t)); return
        }
        guard let refresh = loadRefreshToken() else {
            completion(.failure(fail("No hay sesión de Spotify"))); return
        }
        postToken([
            "client_id": clientID,
            "grant_type": "refresh_token",
            "refresh_token": refresh
        ]) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .failure(let e): completion(.failure(e))
            case .success(let json):
                self.store(json)
                if let t = self.accessToken { completion(.success(t)) }
                else { completion(.failure(self.fail("Spotify no devolvió token"))) }
            }
        }
    }

    private func store(_ json: [String: Any]) {
        if let t = json["access_token"] as? String {
            accessToken = t
            let secs = (json["expires_in"] as? Double) ?? 3600
            accessExpiry = Date().addingTimeInterval(secs)
        }
        if let r = json["refresh_token"] as? String { saveRefreshToken(r) }
    }

    /// Lee /v1/me: nombre y si es Premium. Si Spotify responde 403, el usuario
    /// no está autorizado en el dashboard (modo desarrollo: máx. 5 usuarios).
    private func fetchProfile(done: @escaping () -> Void) {
        guard let t = accessToken else { done(); return }
        var req = URLRequest(url: URL(string: "https://api.spotify.com/v1/me")!)
        req.setValue("Bearer " + t, forHTTPHeaderField: "Authorization")
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self = self else { done(); return }
            var p: [String: Any] = [:]
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if let data = data,
               let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                if code == 200 {
                    p["name"] = (j["display_name"] as? String) ?? (j["id"] as? String) ?? ""
                    if let v = j["email"] as? String { p["email"] = v }
                    if let v = j["product"] as? String { p["product"] = v }   // "premium" / "free"
                } else if let e = j["error"] as? [String: Any], let m = e["message"] as? String {
                    p["profileError"] = "HTTP \(code): \(m)"
                } else {
                    p["profileError"] = "HTTP \(code)"
                }
            }
            // Spotify a veces responde 403 con texto plano (no JSON) si el usuario no está autorizado
            if p.isEmpty {
                let raw = String(data: data ?? Data(), encoding: .utf8) ?? ""
                p["profileError"] = "HTTP \(code): " + String(raw.prefix(160))
            }
            UserDefaults.standard.set(p, forKey: self.profileKey)
            done()
        }.resume()
    }

    private func postToken(_ params: [String: String],
                           completion: @escaping (Result<[String: Any], Error>) -> Void) {
        var req = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!)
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
