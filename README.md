# Switchear Admin

Interfaz web de administración independiente del frontend de chat. Usa las
rutas administrativas del mismo backend de Switchear.

## Desarrollo local

Desde esta carpeta:

```bash
npm install
npm run dev
```

Vite abre el panel en `http://localhost:5174`. Por defecto, la API apunta a
`http://localhost:4000/api`.

## Despliegue

Configura `VITE_API_URL` con la URL del backend, incluyendo `/api`, por ejemplo:
`https://tu-backend.example.com/api`.

Agrega el origen publicado del panel a `ADMIN_FRONTEND_URL` en el backend para
autorizarlo en CORS. La URL normal del cliente se configura por separado en
`FRONTEND_URL`.
