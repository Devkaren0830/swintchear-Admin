import axios from "axios";
import { Capacitor } from "@capacitor/core";

function getApiBaseUrl() {
  const isNative = Capacitor.isNativePlatform();
  const configuredUrl =
    isNative || !import.meta.env.DEV
      ? import.meta.env.VITE_API_URL
      : "";
  if (!configuredUrl && isNative) {
    throw new Error(
      "Define VITE_API_URL con la dirección del backend accesible desde el teléfono.",
    );
  }
  if (!configuredUrl && !import.meta.env.DEV) {
    throw new Error(
      "Define VITE_API_URL para compilar Switchear Admin en producción.",
    );
  }
  const apiUrl = configuredUrl || "";
  const normalizedUrl = apiUrl.replace(/\/+$/, "");
  return normalizedUrl.endsWith("/api")
    ? normalizedUrl
    : `${normalizedUrl}/api`;
}

const adminApi = axios.create({
  baseURL: getApiBaseUrl(),
  withCredentials: true,
  timeout: 10000,
});

// Si el token de admin vence (401), limpia la sesión y avisa al panel.
adminApi.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error?.config?.url || "";
    if (
      error?.response?.status === 401 &&
      !url.includes("/admin/login") &&
      localStorage.getItem("sw_admin_token")
    ) {
      localStorage.removeItem("sw_admin_token");
      localStorage.removeItem("sw_admin_username");
      window.dispatchEvent(new Event("admin-session-expired"));
    }
    return Promise.reject(error);
  },
);

export default adminApi;
