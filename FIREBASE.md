# Firebase en ONE (mensajes + salas)

## Qué hace
- **Mensajes directos** (Firestore): buscar personas por @usuario o nombre, chat en tiempo real, avisos de mensajes nuevos e invitaciones a sala.
- **Salas** (Realtime Database): código de sala de 6 caracteres, miembros en vivo, chat de la sala y reproductor sincronizado (video, play/pausa, adelantar).
- Requiere haber iniciado sesión con Google en la app.

## Pasos en la consola de Firebase (proyecto one-c37da)
1. **Authentication → Sign-in method → Google**: activarlo. En "Safelist client IDs from external projects" agregar:
   `135043424057-24ues503e9ikpb7i6kerkjemfadm70gr.apps.googleusercontent.com`
   (es el cliente que usa GoogleAuth.swift; sin esto Firebase rechaza el login).
2. **Firestore Database**: crearla y pegar las reglas de abajo.
3. **Realtime Database**: crearla (la URL ya está en GoogleService-Info.plist) y pegar las reglas de abajo.
4. Comprobar que la app iOS esté registrada con el bundle `com.proyect.one`.

## Reglas de Firestore
```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.uid == uid;
    }
    match /chats/{chatId} {
      allow read, update: if request.auth != null
        && request.auth.uid in resource.data.participants;
      allow create: if request.auth != null
        && request.auth.uid in request.resource.data.participants;
      match /messages/{msgId} {
        allow read: if request.auth != null
          && request.auth.uid in chatId.split('_');
        allow create: if request.auth != null
          && request.auth.uid in chatId.split('_')
          && request.resource.data.senderId == request.auth.uid;
      }
    }
  }
}
```

## Reglas de Realtime Database
```
{
  "rules": {
    "rooms": {
      "$room": {
        ".read": "auth != null",
        ".write": "auth != null"
      }
    }
  }
}
```

## Límites actuales
- Los avisos de mensajes/invitaciones llegan con la app abierta (no hay notificaciones push con la app cerrada).
- Las reacciones (🔥💖⚡) de la sala todavía no se comparten.
