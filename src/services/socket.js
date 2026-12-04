// src/services/socket.js
import { io } from "socket.io-client";

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV
    ? window.location.origin
    : import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, ""));

// Obtenemos el token del localStorage
const getToken = () => localStorage.getItem("sw_token");

// El socket se conecta después de autenticar al usuario desde Header.
export const socket = io(SOCKET_URL, {
  transports: ["websocket"],
  autoConnect: false,
  upgrade: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  auth: {
    get token() {
      return getToken();
    },
  },
});

// Eventos de conexión para debug
socket.on("connect", () => {
  console.log("🔌 Socket conectado:", socket.id);
});

socket.on("disconnect", (reason) => {
  console.log("🔌 Socket desconectado:", reason);
});

socket.on("reconnect", (attempt) => {
  console.log("🔌 Socket reconectado después de", attempt, "intentos");
});

socket.on("connect_error", (err) => {
  console.error("❌ Error de conexión socket:", err.message);
});
