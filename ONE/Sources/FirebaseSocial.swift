import Foundation
import FirebaseCore
import FirebaseAuth
import FirebaseFirestore
import FirebaseDatabase

final class FirebaseSocial {

    static let shared = FirebaseSocial()

    var onEvent: ((_ event: String, _ payload: Any) -> Void)?

    private var messagesListener: ListenerRegistration?
    private var activeChatId: String?
    private var roomHandle: DatabaseHandle?
    private var membersHandle: DatabaseHandle?
    private var activeRoomId: String?
    // Diferencia entre el reloj del iPhone y el del servidor (para sincronizar bien el video)
    private var serverOffsetMs: Double = 0
    private var offsetHandle: DatabaseHandle?
    private var roomChatQuery: DatabaseQuery?
    private var roomChatHandle: DatabaseHandle?
    private var inboxListener: ListenerRegistration?
    private var inboxFirstSnapshot = true
    private var userCache: [String: [String: Any]] = [:]

    private var isConfigured: Bool {
        FirebaseApp.app() != nil
    }

    private var db: Firestore { Firestore.firestore() }
    private var rtdb: DatabaseReference { Database.database().reference() }

    private func fail(_ m: String) -> NSError {
        NSError(domain: "ONEFirebase", code: 1, userInfo: [NSLocalizedDescriptionKey: m])
    }

    // MARK: - 1. Autenticación y Perfil Buscable

    func signInWithGoogleTokens(idToken: String,
                                accessToken: String,
                                completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard isConfigured else {
            completion(.failure(fail("Falta GoogleService-Info.plist")))
            return
        }
        let credential = GoogleAuthProvider.credential(withIDToken: idToken, accessToken: accessToken)
        Auth.auth().signIn(with: credential) { [weak self] result, error in
            if let error = error {
                completion(.failure(error))
                return
            }
            guard let self = self, let user = result?.user else {
                completion(.failure(NSError(domain: "ONEFirebase", code: 2, userInfo: nil)))
                return
            }
            self.upsertUserProfile(user: user, completion: completion)
        }
    }

    /// Arranque: inicia sesión en Firebase, guarda el perfil y empieza a escuchar chats nuevos
    func start(completion: @escaping (Result<[String: Any], Error>) -> Void) {
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let user):
                self.upsertUserProfile(user: user) { r in
                    if case .success = r { self.startInbox(myUid: user.uid) }
                    completion(r)
                }
            }
        }
    }

    private func startInbox(myUid: String) {
        inboxListener?.remove()
        inboxFirstSnapshot = true
        inboxListener = db.collection("chats")
            .whereField("participants", arrayContains: myUid)
            .addSnapshotListener { [weak self] snap, _ in
                guard let self = self, let snap = snap else { return }
                let initial = self.inboxFirstSnapshot
                self.inboxFirstSnapshot = false
                for change in snap.documentChanges where change.type != .removed {
                    let d = change.document.data()
                    let participants = (d["participants"] as? [String]) ?? []
                    let otherUid = participants.first(where: { $0 != myUid }) ?? myUid
                    let ts = (d["updatedAt"] as? Timestamp)?.dateValue().timeIntervalSince1970
                        ?? Date().timeIntervalSince1970
                    var item: [String: Any] = [
                        "chatId": change.document.documentID,
                        "lastMessage": (d["lastMessage"] as? String) ?? "",
                        "lastSenderId": (d["lastSenderId"] as? String) ?? "",
                        "updatedAt": ts * 1000.0,
                        "initial": initial,
                        "myUid": myUid
                    ]
                    if let r = d["lastRoomId"] as? String, !r.isEmpty { item["lastRoomId"] = r }
                    self.loadUser(otherUid) { user in
                        item["otherUser"] = user
                        self.onEvent?("chatUpdate", item)
                    }
                }
            }
    }

    private func stopInbox() {
        inboxListener?.remove()
        inboxListener = nil
        userCache = [:]
    }

    private func loadUser(_ uid: String, completion: @escaping ([String: Any]) -> Void) {
        if let c = userCache[uid] { completion(c); return }
        db.collection("users").document(uid).getDocument { [weak self] snap, _ in
            guard let self = self else { return }
            let u = self.serializeUser(uid: uid, data: snap?.data() ?? [:])
            if snap?.exists == true { self.userCache[uid] = u }
            completion(u)
        }
    }

    func ensureAuthenticated(completion: @escaping (Result<FirebaseAuth.User, Error>) -> Void) {
        guard isConfigured else {
            completion(.failure(fail("Falta GoogleService-Info.plist")))
            return
        }
        if let user = Auth.auth().currentUser {
            completion(.success(user))
            return
        }
        GoogleAuth.shared.getAuthTokens { [weak self] result in
            switch result {
            case .failure(let err):
                completion(.failure(err))
            case .success(let tokens):
                self?.signInWithGoogleTokens(idToken: tokens.idToken, accessToken: tokens.accessToken) { res in
                    switch res {
                    case .failure(let e): completion(.failure(e))
                    case .success:
                        if let u = Auth.auth().currentUser {
                            completion(.success(u))
                        } else {
                            completion(.failure(NSError(domain: "ONEFirebase", code: 3, userInfo: nil)))
                        }
                    }
                }
            }
        }
    }

    func signOut() {
        stopInbox()
        closeChat()
        leaveRoom(completion: nil)
        guard isConfigured else { return }
        try? Auth.auth().signOut()
    }

    private func upsertUserProfile(user: FirebaseAuth.User,
                                   completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let docRef = db.collection("users").document(user.uid)
        docRef.getDocument { snapshot, _ in
            let existing = snapshot?.data() ?? [:]
            let displayName = user.displayName ?? (existing["name"] as? String) ?? "Usuario ONE"
            let email = user.email ?? (existing["email"] as? String) ?? ""
            let picture = user.photoURL?.absoluteString ?? (existing["picture"] as? String) ?? ""
            let defaultHandle = email.components(separatedBy: "@").first ?? displayName
            let username = (existing["username"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? defaultHandle

            let data: [String: Any] = [
                "uid": user.uid,
                "name": displayName,
                "nameLower": displayName.lowercased(),
                "username": username,
                "usernameLower": username.lowercased(),
                "email": email,
                "picture": picture,
                "lastSeen": FieldValue.serverTimestamp()
            ]

            docRef.setData(data, merge: true) { err in
                if let err = err {
                    completion(.failure(err))
                } else {
                    completion(.success([
                        "uid": user.uid,
                        "name": displayName,
                        "username": username,
                        "email": email,
                        "picture": picture
                    ]))
                }
            }
        }
    }

    func updateUsername(_ newUsername: String, completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let clean = newUsername.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "@", with: "")
        guard clean.count >= 3 else {
            completion(.failure(fail("El usuario debe tener al menos 3 caracteres")))
            return
        }
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let user):
                self.db.collection("users").document(user.uid).setData([
                    "username": clean,
                    "usernameLower": clean.lowercased()
                ], merge: true) { err in
                    if let err = err { completion(.failure(err)) }
                    else { completion(.success(["uid": user.uid, "username": clean])) }
                }
            }
        }
    }

    // MARK: - 2. Buscar Usuarios entre sí

    func searchUsers(query: String, completion: @escaping (Result<[[String: Any]], Error>) -> Void) {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "@", with: "")
            .lowercased()
        guard !q.isEmpty else {
            completion(.success([]))
            return
        }

        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                let group = DispatchGroup()
                var byUid: [String: [String: Any]] = [:]
                var lastError: Error?

                group.enter()
                self.db.collection("users")
                    .whereField("usernameLower", isGreaterThanOrEqualTo: q)
                    .whereField("usernameLower", isLessThanOrEqualTo: q + "\u{f8ff}")
                    .limit(to: 15)
                    .getDocuments { snap, err in
                        if let err = err { lastError = err }
                        for doc in snap?.documents ?? [] {
                            let d = doc.data()
                            let uid = (d["uid"] as? String) ?? doc.documentID
                            if uid != me.uid { byUid[uid] = self.serializeUser(uid: uid, data: d) }
                        }
                        group.leave()
                    }

                group.enter()
                self.db.collection("users")
                    .whereField("nameLower", isGreaterThanOrEqualTo: q)
                    .whereField("nameLower", isLessThanOrEqualTo: q + "\u{f8ff}")
                    .limit(to: 15)
                    .getDocuments { snap, err in
                        if let err = err { lastError = err }
                        for doc in snap?.documents ?? [] {
                            let d = doc.data()
                            let uid = (d["uid"] as? String) ?? doc.documentID
                            if uid != me.uid { byUid[uid] = self.serializeUser(uid: uid, data: d) }
                        }
                        group.leave()
                    }

                group.notify(queue: .main) {
                    if byUid.isEmpty, let err = lastError {
                        completion(.failure(err))
                    } else {
                        completion(.success(Array(byUid.values)))
                    }
                }
            }
        }
    }

    private func serializeUser(uid: String, data: [String: Any]) -> [String: Any] {
        [
            "uid": uid,
            "name": (data["name"] as? String) ?? "",
            "username": (data["username"] as? String) ?? "",
            "picture": (data["picture"] as? String) ?? ""
        ]
    }

    // MARK: - 3. Mensajes en Tiempo Real (1 a 1 + Invitaciones a Sala)

    private func makeChatId(_ uidA: String, _ uidB: String) -> String {
        [uidA, uidB].sorted().joined(separator: "_")
    }

    func sendMessage(toUid: String,
                     text: String,
                     roomId: String?,
                     completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let cleanText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanText.isEmpty || (roomId != nil && !roomId!.isEmpty) else {
            completion(.failure(fail("Mensaje vacío")))
            return
        }

        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                let chatId = self.makeChatId(me.uid, toUid)
                let chatRef = self.db.collection("chats").document(chatId)
                let msgRef = chatRef.collection("messages").document()

                var msgData: [String: Any] = [
                    "senderId": me.uid,
                    "senderName": me.displayName ?? "",
                    "text": cleanText,
                    "createdAt": FieldValue.serverTimestamp()
                ]
                if let roomId = roomId, !roomId.isEmpty {
                    msgData["roomId"] = roomId
                }

                let hasRoom = !(roomId ?? "").isEmpty
                var chatData: [String: Any] = [
                    "chatId": chatId,
                    "participants": [me.uid, toUid].sorted(),
                    "lastMessage": cleanText.isEmpty ? "Te invitó a escuchar juntos" : cleanText,
                    "lastSenderId": me.uid,
                    "updatedAt": FieldValue.serverTimestamp()
                ]
                if hasRoom { chatData["lastRoomId"] = roomId ?? "" }
                else { chatData["lastRoomId"] = FieldValue.delete() }

                let batch = self.db.batch()
                batch.setData(msgData, forDocument: msgRef)
                batch.setData(chatData, forDocument: chatRef, merge: true)

                batch.commit { err in
                    if let err = err { completion(.failure(err)) }
                    else { completion(.success(["id": msgRef.documentID, "chatId": chatId])) }
                }
            }
        }
    }

    func getChats(completion: @escaping (Result<[[String: Any]], Error>) -> Void) {
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                self.db.collection("chats")
                    .whereField("participants", arrayContains: me.uid)
                    .getDocuments { snap, err in
                        if let err = err {
                            completion(.failure(err))
                            return
                        }
                        let rawDocs = snap?.documents ?? []
                        var rows: [(ts: Double, item: [String: Any])] = []
                        let group = DispatchGroup()
                        let lock = NSLock()

                        for doc in rawDocs {
                            let d = doc.data()
                            let participants = (d["participants"] as? [String]) ?? []
                            let otherUid = participants.first(where: { $0 != me.uid }) ?? me.uid
                            let ts = (d["updatedAt"] as? Timestamp)?.dateValue().timeIntervalSince1970 ?? 0

                            group.enter()
                            self.db.collection("users").document(otherUid).getDocument { userSnap, _ in
                                let uData = userSnap?.data() ?? [:]
                                let item: [String: Any] = [
                                    "chatId": doc.documentID,
                                    "otherUser": self.serializeUser(uid: otherUid, data: uData),
                                    "lastMessage": (d["lastMessage"] as? String) ?? "",
                                    "updatedAt": ts * 1000.0
                                ]
                                lock.lock()
                                rows.append((ts, item))
                                lock.unlock()
                                group.leave()
                            }
                        }

                        group.notify(queue: .main) {
                            let sorted = rows.sorted { $0.ts > $1.ts }.map { $0.item }
                            completion(.success(sorted))
                        }
                    }
            }
        }
    }

    func openChat(otherUid: String, completion: @escaping (Result<[String: Any], Error>) -> Void) {
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                self.closeChat()
                let chatId = self.makeChatId(me.uid, otherUid)
                self.activeChatId = chatId

                self.messagesListener = self.db.collection("chats").document(chatId)
                    .collection("messages")
                    .order(by: "createdAt", descending: false)
                    .limit(toLast: 80)
                    .addSnapshotListener { [weak self] snap, _ in
                        guard let self = self, let docs = snap?.documents else { return }
                        let list: [[String: Any]] = docs.map { doc in
                            let d = doc.data()
                            let ts = (d["createdAt"] as? Timestamp)?.dateValue().timeIntervalSince1970 ?? Date().timeIntervalSince1970
                            var m: [String: Any] = [
                                "id": doc.documentID,
                                "senderId": (d["senderId"] as? String) ?? "",
                                "isMine": ((d["senderId"] as? String) == me.uid),
                                "text": (d["text"] as? String) ?? "",
                                "createdAt": ts * 1000.0
                            ]
                            if let r = d["roomId"] as? String { m["roomId"] = r }
                            return m
                        }
                        self.onEvent?("messages", [
                            "chatId": chatId,
                            "otherUid": otherUid,
                            "messages": list
                        ])
                    }

                completion(.success(["chatId": chatId, "myUid": me.uid]))
            }
        }
    }

    func closeChat() {
        messagesListener?.remove()
        messagesListener = nil
        activeChatId = nil
    }

    // MARK: - 4. Salas Sincronizadas en Tiempo Real (Play / Pause / Seek / Video)

    func createRoom(videoId: String, title: String, completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let code = String(UUID().uuidString.prefix(6)).uppercased()
        joinRoom(roomId: code, initialVideoId: videoId, initialTitle: title, completion: completion)
    }

    func joinRoom(roomId: String,
                  initialVideoId: String? = nil,
                  initialTitle: String? = nil,
                  completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let cleanRoom = roomId.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !cleanRoom.isEmpty else {
            completion(.failure(fail("Código de sala inválido")))
            return
        }

        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                self.leaveRoom(completion: nil)
                self.activeRoomId = cleanRoom
                if self.offsetHandle == nil {
                    self.offsetHandle = self.rtdb.database.reference(withPath: ".info/serverTimeOffset")
                        .observe(.value) { [weak self] snap in
                            self?.serverOffsetMs = (snap.value as? NSNumber)?.doubleValue ?? 0
                        }
                }
                let roomRef = self.rtdb.child("rooms").child(cleanRoom)

                if let vid = initialVideoId, !vid.isEmpty {
                    roomRef.child("playback").setValue([
                        "videoId": vid,
                        "title": initialTitle ?? "",
                        "isPlaying": true,
                        "currentTime": 0.0,
                        "updatedAt": ServerValue.timestamp(),
                        "updatedBy": me.uid
                    ])
                }

                let memberRef = roomRef.child("members").child(me.uid)
                memberRef.setValue([
                    "uid": me.uid,
                    "name": me.displayName ?? "Usuario",
                    "picture": me.photoURL?.absoluteString ?? ""
                ])
                memberRef.onDisconnectRemoveValue()

                self.membersHandle = roomRef.child("members").observe(.value) { [weak self] snap in
                    guard let dict = snap.value as? [String: [String: Any]] else {
                        self?.onEvent?("roomMembers", ["roomId": cleanRoom, "members": []])
                        return
                    }
                    self?.onEvent?("roomMembers", [
                        "roomId": cleanRoom,
                        "members": Array(dict.values)
                    ])
                }

                let chatQuery = roomRef.child("chat").queryLimited(toLast: 50)
                self.roomChatQuery = chatQuery
                self.roomChatHandle = chatQuery.observe(.childAdded) { [weak self] snap in
                    guard let d = snap.value as? [String: Any] else { return }
                    let sender = (d["senderId"] as? String) ?? ""
                    self?.onEvent?("roomChat", [
                        "roomId": cleanRoom,
                        "id": snap.key,
                        "senderId": sender,
                        "isMine": sender == me.uid,
                        "name": (d["name"] as? String) ?? "Usuario",
                        "text": (d["text"] as? String) ?? "",
                        "createdAt": (d["createdAt"] as? NSNumber)?.doubleValue ?? 0
                    ])
                }

                self.roomHandle = roomRef.child("playback").observe(.value) { [weak self] snap in
                    guard let self = self,
                          let d = snap.value as? [String: Any],
                          let videoId = d["videoId"] as? String,
                          let isPlaying = d["isPlaying"] as? Bool,
                          let updatedBy = d["updatedBy"] as? String else { return }

                    guard updatedBy != me.uid else { return }

                    var targetTime = (d["currentTime"] as? NSNumber)?.doubleValue ?? 0.0
                    if isPlaying, let updatedAtMs = (d["updatedAt"] as? NSNumber)?.doubleValue {
                        let nowMs = Date().timeIntervalSince1970 * 1000.0 + self.serverOffsetMs
                        let lagSeconds = max(0.0, (nowMs - updatedAtMs) / 1000.0)
                        targetTime += lagSeconds
                    }

                    self.onEvent?("roomSync", [
                        "roomId": cleanRoom,
                        "videoId": videoId,
                        "title": (d["title"] as? String) ?? "",
                        "isPlaying": isPlaying,
                        "targetTime": targetTime,
                        "updatedBy": updatedBy
                    ])
                }

                completion(.success(["roomId": cleanRoom, "myUid": me.uid]))
            }
        }
    }

    func syncPlayer(videoId: String,
                    isPlaying: Bool,
                    currentTime: Double,
                    title: String,
                    completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard let roomId = activeRoomId else {
            completion(.failure(fail("No estás en ninguna sala")))
            return
        }
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                let payload: [String: Any] = [
                    "videoId": videoId,
                    "title": title,
                    "isPlaying": isPlaying,
                    "currentTime": currentTime,
                    "updatedAt": ServerValue.timestamp(),
                    "updatedBy": me.uid
                ]
                self.rtdb.child("rooms").child(roomId).child("playback").setValue(payload) { err, _ in
                    if let err = err { completion(.failure(err)) }
                    else { completion(.success(["ok": true])) }
                }
            }
        }
    }

    func sendRoomChat(text: String, completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let roomId = activeRoomId else {
            completion(.failure(fail("No estás en ninguna sala"))); return
        }
        guard !clean.isEmpty else {
            completion(.failure(fail("Mensaje vacío"))); return
        }
        ensureAuthenticated { [weak self] res in
            guard let self = self else { return }
            switch res {
            case .failure(let e): completion(.failure(e))
            case .success(let me):
                let ref = self.rtdb.child("rooms").child(roomId).child("chat").childByAutoId()
                ref.setValue([
                    "senderId": me.uid,
                    "name": me.displayName ?? "Usuario",
                    "text": clean,
                    "createdAt": ServerValue.timestamp()
                ]) { err, _ in
                    if let err = err { completion(.failure(err)) }
                    else { completion(.success(["ok": true])) }
                }
            }
        }
    }

    func leaveRoom(completion: ((Result<[String: Any], Error>) -> Void)?) {
        guard let roomId = activeRoomId else {
            completion?(.success(["ok": true]))
            return
        }
        let roomRef = rtdb.child("rooms").child(roomId)
        if let h = roomHandle { roomRef.child("playback").removeObserver(withHandle: h) }
        if let h = membersHandle { roomRef.child("members").removeObserver(withHandle: h) }
        if let h = roomChatHandle { roomChatQuery?.removeObserver(withHandle: h) }
        roomChatHandle = nil
        roomChatQuery = nil
        roomHandle = nil
        membersHandle = nil
        activeRoomId = nil

        if let uid = Auth.auth().currentUser?.uid {
            roomRef.child("members").child(uid).removeValue()
        }
        completion?(.success(["ok": true]))
    }
}

