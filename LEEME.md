# ONE para iPhone

1. Copiá index.html, app.css, app.js y one-engine.js dentro de ONE/Web/
2. Subí TODO el contenido de esta carpeta a un repositorio de GitHub (incluida la carpeta oculta .github)
3. Pestaña Actions > "Build IPA" > Run workflow
4. Cuando termine (unos 5 min), descargá el artifact "ONE-ipa" (un zip con ONE.ipa)
5. Instalalo con Sideloadly / AltStore / SideStore

Cambios respecto a Android: sin OTA del motor, sin botón atrás, avisos con notificaciones locales.

Firebase (mensajes y salas): ver FIREBASE.md (pasos de consola + reglas). El proyecto ahora usa Firebase por Swift Package Manager; el primer build tarda más.
