import axios from "axios";

function getApiBaseUrl() {
  const configuredUrl =
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV ? "" : "http://localhost:4000/api");
  const normalizedUrl = configuredUrl.replace(/\/+$/, "");
  return normalizedUrl.endsWith("/api")
    ? normalizedUrl
    : `${normalizedUrl}/api`;
}

const adminApi = axios.create({
  baseURL: getApiBaseUrl(),
  withCredentials: true,
  timeout: 10000,
});

export default adminApi;
