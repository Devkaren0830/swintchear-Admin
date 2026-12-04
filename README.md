# Switchear Admin

Panel administrativo independiente de la app de chat y del backend. Puede
probarse en el navegador del teléfono o instalarse como una app Android nativa.

## Probar en el teléfono por Wi-Fi

1. Conecta el teléfono y la computadora a la misma red.
2. Desde `Switchear Back/`, inicia el backend. Desde esta carpeta, inicia Admin:

   ```bash
   npm install
   npm run dev
   ```

3. Abre `http://<IP-LAN-DE-LA-COMPUTADORA>:5174` en el navegador del teléfono.
   Vite sirve la web por LAN y reenvía `/api` y Socket.IO al backend local.
4. Para probar login y datos reales, el backend debe estar ejecutándose y tener
   la base de datos local disponible. Por HTTP LAN puedes depurar la interfaz;
   la instalación PWA requiere abrir el sitio publicado con HTTPS. Las
   instalaciones PWA de desarrollo y producción usan identificadores/nombres
   diferentes.

## Apps Android separadas

Desarrollo y producción tienen identificadores Android distintos, así que
pueden coexistir en el mismo teléfono:

- Desarrollo: `com.switchear.admin.dev` (paquete `Switchear Admin Dev`)
- Producción: `com.switchear.admin` (paquete `Switchear Admin`)

Requisitos: Node.js, Android Studio/SDK, JDK compatible con Gradle y un teléfono
con depuración USB habilitada para instalar desde la computadora.

```bash
# Copia .env.development.example a .env.development.
# Configura VITE_API_URL con una IP/URL que el teléfono pueda alcanzar.
npm run android:dev
npm run android:install:dev # compila e instala en un teléfono conectado por ADB

# Usa VITE_API_URL público HTTPS para producción.
npm run android:prod
```

El APK de desarrollo queda en
`android/app/build/outputs/apk/development/debug/`. El build de producción usa
`assembleProductionRelease`; antes de distribuirlo, configura la firma de
producción y el keystore fuera del repositorio. Para solo probar la variante
de producción en un teléfono se puede ejecutar
`cd android && ./gradlew assembleProductionDebug`.

Para depuración web iterativa en el teléfono, usa `npm run dev`; para inspección
de WebView nativa, instala la variante `developmentDebug` y depura su WebView
desde Chrome DevTools en la computadora.

## API por entorno

- En navegador durante `npm run dev`, si no defines `VITE_API_URL`, la API usa
  el proxy de Vite hacia `http://localhost:4000`, incluso si
  `.env.development` tiene la URL LAN que usa el build Android.
- En un build Android de desarrollo, configura `VITE_API_URL` en
  `.env.development` con la dirección del backend accesible desde el teléfono,
  por ejemplo `http://192.168.1.80:4000/api`. Desarrollo permite HTTP; no uses
  esa configuración al publicar. La app nativa de desarrollo usa el esquema
  Android HTTP para poder llamar al backend local sin contenido mixto; este
  cambio no se aplica a producción.
- Producción requiere `VITE_API_URL` con la URL HTTPS del backend, incluyendo
  `/api`. Render debe definirla como variable de entorno del build. Admin usa
  `ADMIN_FRONTEND_URL` del backend para CORS al publicar la versión web; la app
  Android usa el origen Capacitor que el backend ya permite.

## Notificaciones Firebase de Admin

La app Admin registra sus tokens en `AdminPushTokens`, separados de los tokens
de las cuentas de usuario. Firebase envía una notificación al administrador
cuando un usuario crea una solicitud de soporte o envía un nuevo mensaje.

1. En Firebase, registra aplicaciones Android con los identificadores
   `com.switchear.admin.dev` y `com.switchear.admin`.
2. Guarda cada archivo de configuración descargado con el nombre exacto
   `google-services.json` en `android/app/src/development/` y
   `android/app/src/production/`, respectivamente.
3. Configura en el backend las credenciales de envío FCM HTTP v1 usando
   `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY`, o
   `FIREBASE_SERVICE_ACCOUNT`. La cuenta de servicio y su clave privada van
   únicamente en el backend; nunca en Android ni en Vite.
4. Compila e instala otra vez la variante deseada. Inicia sesión en Admin y
   abre **Soporte → Activar notificaciones** para conceder el permiso.

El backend crea automáticamente la tabla de tokens de Admin al iniciar.
Sin los `google-services.json` correspondientes y las credenciales de envío
del backend, FCM no podrá entregar notificaciones. Los archivos de configuración
Firebase y las claves privadas no deben añadirse al repositorio.

## Despliegue web

Configura `VITE_API_URL` con la URL HTTPS del backend, incluyendo `/api`.
Agrega el origen publicado de Admin a `ADMIN_FRONTEND_URL` en el backend para
autorizarlo en CORS. La URL de la app de usuario se configura por separado con
`FRONTEND_URL`.
