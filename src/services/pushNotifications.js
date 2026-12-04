import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import adminApi from "../api.js";

const PUSH_TOKEN_KEY = "sw_admin_push_token";
let listenersPromise;

async function registerTokenWithBackend(token) {
  localStorage.setItem(PUSH_TOKEN_KEY, token);
  try {
    await adminApi.post(
      "/admin/push-tokens",
      { token, platform: "android" },
      { headers: { Authorization: localStorage.getItem("sw_admin_token") } },
    );
  } catch (error) {
    console.error(
      "No se pudo registrar este dispositivo Admin para notificaciones:",
      error.response?.data?.message || error.message,
    );
  }
}

async function ensurePushListeners() {
  if (!listenersPromise) {
    await PushNotifications.createChannel({
      id: "admin_support",
      name: "Soporte administrativo",
      description: "Nuevos mensajes de soporte",
      importance: 4,
      vibration: true,
    });
    listenersPromise = Promise.all([
      PushNotifications.addListener("registration", ({ value }) =>
        registerTokenWithBackend(value),
      ),
      PushNotifications.addListener("registrationError", (error) => {
        console.error("No se pudo obtener el token push de Firebase:", error);
      }),
    ]);
  }
  await listenersPromise;
}

export function supportsAdminPushNotifications() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function registerAdminPushNotifications() {
  if (!supportsAdminPushNotifications()) return false;
  await ensurePushListeners();

  const permission = await PushNotifications.checkPermissions();
  if (permission.receive !== "granted") return false;

  const cachedToken = localStorage.getItem(PUSH_TOKEN_KEY);
  if (cachedToken) await registerTokenWithBackend(cachedToken);
  await PushNotifications.register();
  return true;
}

export async function requestAdminPushNotifications() {
  if (!supportsAdminPushNotifications()) return false;
  await ensurePushListeners();
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") return false;
  return registerAdminPushNotifications();
}

export async function addAdminPushReceivedListener(callback) {
  if (!supportsAdminPushNotifications()) return null;
  return PushNotifications.addListener("pushNotificationReceived", callback);
}

export async function addAdminPushActionListener(callback) {
  if (!supportsAdminPushNotifications()) return null;
  return PushNotifications.addListener("pushNotificationActionPerformed", callback);
}

export async function unregisterAdminPushNotifications() {
  const token = localStorage.getItem(PUSH_TOKEN_KEY);
  const authorization = localStorage.getItem("sw_admin_token");
  if (!token || !authorization) return;

  try {
    await adminApi.delete("/admin/push-tokens", {
      data: { token },
      headers: { Authorization: authorization },
    });
    localStorage.removeItem(PUSH_TOKEN_KEY);
  } catch (error) {
    console.error(
      "No se pudo desactivar la notificación de este dispositivo Admin:",
      error.response?.data?.message || error.message,
    );
  }
}
