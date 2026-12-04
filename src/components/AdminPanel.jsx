import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Eye, EyeOff } from "lucide-react";
import adminApi from "../api.js";
import {
  addAdminPushActionListener,
  addAdminPushReceivedListener,
  registerAdminPushNotifications,
  requestAdminPushNotifications,
  supportsAdminPushNotifications,
  unregisterAdminPushNotifications,
} from "../services/pushNotifications.js";
import WhatsAppManager from "./WhatsAppManager.jsx";
import "./AdminPanel.css";

let deferredInstallPrompt = null;

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    window.dispatchEvent(new Event("switchear-install-prompt-available"));
  });
}

function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState(() => deferredInstallPrompt);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isInstalled, setIsInstalled] = useState(
    () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
  );

  useEffect(() => {
    const handleInstallAvailable = () => setInstallPrompt(deferredInstallPrompt);
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };
    window.addEventListener("switchear-install-prompt-available", handleInstallAvailable);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("switchear-install-prompt-available", handleInstallAvailable);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) {
      setShowInstallHelp((visible) => !visible);
      return;
    }
    try {
      await installPrompt.prompt();
      setInstallPrompt(null);
    } catch (error) {
      console.error("No se pudo abrir la instalación de Switchear Admin:", error);
    }
  };

  if (Capacitor.isNativePlatform() || isInstalled) return null;

  return (
    <div className="admin-install-actions">
      <button
        type="button"
        className="admin-install-btn"
        onClick={handleInstall}
        aria-expanded={showInstallHelp}
      >
        Instalar app
      </button>
      {showInstallHelp && (
        <div className="admin-install-help" role="status">
          <p>
            Si no se abre la instalación, usa el menú del navegador y elige
            «Instalar aplicación» o «Instalar página como aplicación».
          </p>
          <button
            type="button"
            onClick={() => setShowInstallHelp(false)}
            aria-label="Cerrar instrucciones de instalación"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function AdminPasswordInput(props) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <span className="admin-password-input">
      <input {...props} type={isVisible ? "text" : "password"} />
      <button
        type="button"
        className="admin-password-toggle"
        onClick={() => setIsVisible((visible) => !visible)}
        aria-label={isVisible ? "Ocultar contraseña" : "Mostrar contraseña"}
        title={isVisible ? "Ocultar contraseña" : "Mostrar contraseña"}
      >
        {isVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </span>
  );
}

function AdminPanel({ apiClient = adminApi }) {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(localStorage.getItem("sw_admin_token")),
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [users, setUsers] = useState([]);
  const [moderationAction, setModerationAction] = useState(null);
  const [moderationReason, setModerationReason] = useState("");
  const [moderationError, setModerationError] = useState("");
  const [moderationNotice, setModerationNotice] = useState("");
  const [moderationSaving, setModerationSaving] = useState(false);
  const [supportTickets, setSupportTickets] = useState([]);
  const [selectedSupportTicketId, setSelectedSupportTicketId] = useState(null);
  const [supportConversation, setSupportConversation] = useState(null);
  const [supportReply, setSupportReply] = useState("");
  const [supportSending, setSupportSending] = useState(false);
  const [supportStatusFilter, setSupportStatusFilter] = useState("open");
  const [supportSearch, setSupportSearch] = useState("");
  const [supportNotice, setSupportNotice] = useState(null);
  const supportSnapshotRef = useRef(null);
  const [tabLoading, setTabLoading] = useState(false);
  const [tabError, setTabError] = useState("");
  const [health, setHealth] = useState(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [usernameCurrentPassword, setUsernameCurrentPassword] = useState("");
  const [usernameMessage, setUsernameMessage] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [usernameLoading, setUsernameLoading] = useState(false);

  const adminRequest = useCallback(
    (config = {}) => ({
      ...config,
      headers: {
        ...config.headers,
        Authorization: localStorage.getItem("sw_admin_token"),
      },
    }),
    [],
  );

  const refreshSupportTickets = useCallback(async () => {
    try {
      const { data } = await apiClient.get(
        "/admin/support/tickets",
        adminRequest(),
      );
      const previous = supportSnapshotRef.current;
      const next = new Map();
      let notificationTicket = null;
      for (const ticket of data.tickets) {
        const ticketId = String(ticket.id);
        const unreadCount = Number(ticket.unread_count || 0);
        next.set(ticketId, unreadCount);
        if (
          previous &&
          unreadCount > 0 &&
          (previous.get(ticketId) ?? 0) < unreadCount
        ) {
          notificationTicket = ticket;
        }
      }
      supportSnapshotRef.current = next;
      setSupportTickets(data.tickets);
      if (notificationTicket) {
        const notice = {
          ticketId: notificationTicket.id,
          phone: notificationTicket.user_phone,
          message: notificationTicket.last_message,
        };
        setSupportNotice(notice);
        if ("Notification" in window && Notification.permission === "granted") {
          try {
            new Notification("Nuevo mensaje de soporte", {
              body: `${notice.phone} envió un mensaje nuevo.`,
              tag: `support-${notice.ticketId}`,
            });
          } catch (notificationError) {
            console.warn("No se pudo mostrar el aviso de escritorio:", notificationError);
          }
        }
      }
      return data.tickets;
    } catch (err) {
      console.error("No se pudieron actualizar las solicitudes de soporte:", err);
      if (activeTab === "support") {
        setTabError(
          err.response?.data?.message
            || "No se pudo actualizar la bandeja de soporte.",
        );
      }
      return null;
    }
  }, [activeTab, adminRequest, apiClient]);

  const loadAdminTab = useCallback(async (tab = activeTab) => {
    setTabLoading(true);
    setTabError("");
    try {
      if (tab === "dashboard") {
        const { data } = await apiClient.get(
          "/admin/dashboard-summary",
          adminRequest(),
        );
        setDashboardSummary(data);
      } else if (tab === "users") {
        const { data } = await apiClient.get("/admin/users", adminRequest());
        setUsers(data.users);
      } else if (tab === "support") {
        const tickets = await refreshSupportTickets();
        if (
          selectedSupportTicketId &&
          tickets?.some((ticket) => String(ticket.id) === String(selectedSupportTicketId))
        ) {
          const { data: conversationData } = await apiClient.get(
            `/admin/support/tickets/${selectedSupportTicketId}/messages`,
            adminRequest(),
          );
          setSupportConversation(conversationData);
        } else if (tickets?.length === 0) {
          setSelectedSupportTicketId(null);
          setSupportConversation(null);
        }
      } else if (tab === "settings") {
        const { data } = await apiClient.get("/health");
        setHealth(data);
      }
    } catch (err) {
      console.error(`No se pudo cargar la pestaña ${tab}:`, err);
      if (tab === "settings" && err.response?.data?.services) {
        setHealth(err.response.data);
        return;
      }
      setTabError(
        err.response?.data?.message
          || "No se pudo cargar la información. Intenta de nuevo.",
      );
    } finally {
      setTabLoading(false);
    }
  }, [activeTab, adminRequest, apiClient, refreshSupportTickets, selectedSupportTicketId]);

  useEffect(() => {
    const onExpired = () => {
      setIsLoggedIn(false);
      setActiveTab("dashboard");
      setError("Tu sesión expiró. Inicia sesión de nuevo.");
    };
    window.addEventListener("admin-session-expired", onExpired);
    return () => window.removeEventListener("admin-session-expired", onExpired);
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("sw_admin_token")) {
      setCheckingSession(false);
      return undefined;
    }

    let cancelled = false;
    setCheckingSession(true);
    apiClient
      .get("/admin/dashboard-summary", adminRequest())
      .then(({ data }) => {
        if (cancelled) return;
        setDashboardSummary(data);
        setUsername(localStorage.getItem("sw_admin_username") || "");
        setIsLoggedIn(true);
      })
      .catch((sessionError) => {
        if (cancelled) return;
        console.error("No se pudo restaurar la sesión administrativa:", sessionError);
        if ([401, 403].includes(sessionError.response?.status)) {
          localStorage.removeItem("sw_admin_token");
          localStorage.removeItem("sw_admin_username");
          setError("No se pudo verificar tu acceso. Inicia sesión para continuar.");
        } else {
          setError("No pudimos verificar tu sesión. Intenta iniciar sesión de nuevo.");
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adminRequest, apiClient]);

  useEffect(() => {
    if (!isLoggedIn) return undefined;
    const interval = window.setInterval(() => refreshSupportTickets(), 15000);
    return () => window.clearInterval(interval);
  }, [isLoggedIn, refreshSupportTickets]);

  useEffect(() => {
    if (!isLoggedIn || !supportsAdminPushNotifications()) return undefined;

    let active = true;
    let pushListeners = [];
    registerAdminPushNotifications().catch((pushError) => {
      console.error("No se pudieron activar las notificaciones push de Admin:", pushError);
    });
    const showSupportNotification = (event) => {
      const notification = event.notification || event;
      const data = notification.data || {};
      setSupportNotice({
        ticketId: data.ticketId || null,
        phone: data.phone || "",
        message: data.body || notification.body || "Hay un nuevo mensaje de soporte.",
      });
      setActiveTab("support");
      void refreshSupportTickets();
    };
    Promise.all([
      addAdminPushReceivedListener(showSupportNotification),
      addAdminPushActionListener(showSupportNotification),
    ]).then((listeners) => {
      if (!active) {
        listeners.forEach((listener) => void listener?.remove());
        return;
      }
      pushListeners = listeners;
    }).catch((pushError) => {
      console.error("No se pudo escuchar las notificaciones push de Admin:", pushError);
    });

    return () => {
      active = false;
      pushListeners.forEach((listener) => void listener?.remove());
    };
  }, [isLoggedIn, refreshSupportTickets]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiClient.post("/admin/login", { username, password });
      if (res.data.success) {
        localStorage.setItem("sw_admin_token", res.data.token);
        localStorage.setItem("sw_admin_username", username);
        setIsLoggedIn(true);
        await loadAdminTab("dashboard");
        supportSnapshotRef.current = null;
        await refreshSupportTickets();
      }
    } catch (err) {
      console.error("No se pudo iniciar sesión en administración:", err);
      if (err.response?.status === 401) {
        setError("El usuario o la contraseña no son correctos.");
      } else if (err.response) {
        setError(
          err.response.data?.error
            || err.response.data?.message
            || "El servidor no pudo iniciar sesión. Intenta de nuevo más tarde.",
        );
      } else {
        setError(
          "No se pudo conectar con el servidor. Comprueba el cable USB y que el backend esté encendido.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    void unregisterAdminPushNotifications();
    setIsLoggedIn(false);
    localStorage.removeItem("sw_admin_token");
    localStorage.removeItem("sw_admin_username");
    setUsername("");
    setPassword("");
    setActiveTab("dashboard");
  };

  const handleUserStatusChange = async (user) => {
    if (user.account_status === "active") {
      setModerationAction({ type: "block", user });
      setModerationReason("");
      setModerationError("");
      setModerationNotice("");
      return;
    }

    try {
      await apiClient.patch(
        `/admin/users/${user.id}/status`,
        { status: "active" },
        adminRequest(),
      );
      setUsers((current) =>
        current.map((item) =>
          item.id === user.id
            ? { ...item, account_status: "active", block_reason: null }
            : item,
        ),
      );
      setDashboardSummary((current) =>
        current
          ? {
              ...current,
              users: {
                ...current.users,
                active: Number(current.users.active || 0) + 1,
                blocked: Math.max(0, Number(current.users.blocked || 0) - 1),
              },
            }
          : current,
      );
      setModerationNotice("La cuenta volvió a estar activa.");
    } catch (err) {
      console.error("No se pudo actualizar el usuario:", err);
      setTabError("No se pudo actualizar la cuenta. Intenta de nuevo.");
    }
  };

  const handleModerationSubmit = async (event) => {
    event.preventDefault();
    if (!moderationAction || moderationSaving) return;
    const reason = moderationReason.trim();
    if (reason.length < 3 || reason.length > 500) {
      setModerationError("Escribe un motivo de entre 3 y 500 caracteres.");
      return;
    }

    setModerationSaving(true);
    setModerationError("");
    try {
      const { user, type } = moderationAction;
      if (type === "block") {
        await apiClient.patch(
          `/admin/users/${user.id}/status`,
          { status: "blocked", reason },
          adminRequest(),
        );
        setUsers((current) =>
          current.map((item) =>
            item.id === user.id
              ? { ...item, account_status: "blocked", block_reason: reason }
              : item,
          ),
        );
        setDashboardSummary((current) =>
          current
            ? {
                ...current,
                users: {
                  ...current.users,
                  active: Math.max(0, Number(current.users.active || 0) - 1),
                  blocked: Number(current.users.blocked || 0) + 1,
                },
              }
            : current,
        );
        setModerationNotice("La cuenta fue bloqueada.");
      } else {
        await apiClient.post(
          `/admin/users/${user.id}/reports`,
          { reason },
          adminRequest(),
        );
        setUsers((current) =>
          current.map((item) =>
            item.id === user.id
              ? { ...item, report_count: Number(item.report_count || 0) + 1 }
              : item,
          ),
        );
        setDashboardSummary((current) =>
          current
            ? {
                ...current,
                reports: {
                  accounts:
                    Number(current.reports?.accounts || 0)
                    + (Number(user.report_count || 0) === 0 ? 1 : 0),
                  total: Number(current.reports?.total || 0) + 1,
                },
              }
            : current,
        );
        setModerationNotice("El reporte fue registrado.");
      }
      setModerationAction(null);
      setModerationReason("");
    } catch (err) {
      console.error("No se pudo completar la acción de moderación:", err);
      setModerationError("No se pudo completar la acción. Intenta de nuevo.");
    } finally {
      setModerationSaving(false);
    }
  };

  const handlePasswordChange = async (event) => {
    event.preventDefault();
    setPasswordError("");
    setPasswordMessage("");
    if (newPassword !== confirmPassword) {
      setPasswordError("Las contraseñas nuevas no coinciden.");
      return;
    }
    setPasswordLoading(true);
    try {
      await apiClient.put(
        "/admin/password",
        { currentPassword, newPassword },
        adminRequest(),
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("La contraseña se actualizó correctamente.");
    } catch (err) {
      console.error("No se pudo cambiar la contraseña:", err);
      setPasswordError("No se pudo actualizar la contraseña. Intenta de nuevo.");
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleUsernameChange = async (event) => {
    event.preventDefault();
    setUsernameError("");
    setUsernameMessage("");
    setUsernameLoading(true);
    try {
      const { data } = await apiClient.put(
        "/admin/username",
        { currentPassword: usernameCurrentPassword, newUsername },
        adminRequest(),
      );
      localStorage.setItem("sw_admin_token", data.token);
      localStorage.setItem("sw_admin_username", data.username);
      setUsername(data.username);
      setNewUsername("");
      setUsernameCurrentPassword("");
      setUsernameMessage("El usuario se actualizó correctamente.");
    } catch (err) {
      console.error("No se pudo cambiar el usuario:", err);
      setUsernameError("No se pudo actualizar el usuario. Intenta de nuevo.");
    } finally {
      setUsernameLoading(false);
    }
  };

  const openSupportTicket = async (ticketId) => {
    setSelectedSupportTicketId(ticketId);
    setTabError("");
    try {
      const { data } = await apiClient.get(
        `/admin/support/tickets/${ticketId}/messages`,
        adminRequest(),
      );
      setSupportConversation(data);
    } catch (err) {
      console.error("No se pudo abrir la conversación de soporte:", err);
      setTabError(
        err.response?.data?.message || "No se pudo abrir la conversación.",
      );
    }
  };

  const handleSupportReply = async (event) => {
    event.preventDefault();
    const text = supportReply.trim();
    if (!text || !selectedSupportTicketId || supportSending) return;
    setSupportSending(true);
    setTabError("");
    try {
      await apiClient.post(
        `/admin/support/tickets/${selectedSupportTicketId}/messages`,
        { message: text },
        adminRequest(),
      );
      setSupportReply("");
      await loadAdminTab("support");
    } catch (err) {
      console.error("No se pudo responder al ticket de soporte:", err);
      setTabError(
        err.response?.data?.message || "No se pudo enviar la respuesta.",
      );
    } finally {
      setSupportSending(false);
    }
  };

  const updateSupportTicketStatus = async () => {
    if (!supportConversation?.ticket) return;
    const status =
      supportConversation.ticket.status === "open" ? "closed" : "open";
    try {
      await apiClient.patch(
        `/admin/support/tickets/${supportConversation.ticket.id}/status`,
        { status },
        adminRequest(),
      );
      await loadAdminTab("support");
    } catch (err) {
      console.error("No se pudo actualizar el ticket de soporte:", err);
      setTabError(
        err.response?.data?.message || "No se pudo actualizar la conversación.",
      );
    }
  };

  const selectAdminTab = (tab) => {
    setActiveTab(tab);
    void loadAdminTab(tab);
  };

  const requestDesktopNotifications = async () => {
    if (supportsAdminPushNotifications()) {
      try {
        const enabled = await requestAdminPushNotifications();
        if (enabled) {
          setSupportNotice({
            message: "Las notificaciones push están activadas.",
            phone: "",
            ticketId: null,
          });
        } else {
          setTabError("No se autorizó el permiso de notificaciones.");
        }
      } catch (notificationError) {
        console.error("No se pudieron activar las notificaciones push:", notificationError);
        setTabError("No se pudieron activar las notificaciones push.");
      }
      return;
    }
    if (!("Notification" in window)) {
      setTabError("Este navegador no admite avisos de escritorio.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        setSupportNotice({
          message: "Los avisos de escritorio están activados.",
          phone: "",
          ticketId: null,
        });
      }
    } catch (notificationError) {
      console.error("No se pudo activar los avisos de escritorio:", notificationError);
      setTabError("No se pudieron activar los avisos de escritorio.");
    }
  };

  const filteredSupportTickets = supportTickets.filter((ticket) => {
    const matchesStatus =
      supportStatusFilter === "all" || ticket.status === supportStatusFilter;
    const matchesSearch = ticket.user_phone
      .toLowerCase()
      .includes(supportSearch.trim().toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const unreadSupportCount = supportTickets.reduce(
    (total, ticket) => total + Number(ticket.unread_count || 0),
    0,
  );

  return (
    <main className="sw-admin-app">
      <div className="sw-admin-shell">
        <div className="sw-admin-header">
          <div className="sw-admin-header-brand">
            <span className="sw-admin-header-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </span>
            <span>
              <small>SWITCHEAR</small>
              <h2>Administración</h2>
            </span>
          </div>
          <PwaInstallButton />
        </div>

        <div className="sw-admin-body">
          {checkingSession ? (
            <div className="sw-admin-session-check" role="status">
              <span className="sw-spinner" aria-hidden="true" />
              <p>Verificando sesión…</p>
            </div>
          ) : !isLoggedIn ? (
            <div className="sw-admin-login">
              <div className="sw-admin-brand">
                <span className="sw-admin-brand-kicker">TU ESPACIO DE ADMINISTRACIÓN</span>
                <h1>Conecta todo.<br /><span>Controla más.</span></h1>
                <p>Un solo lugar para gestionar Switchear, tus sesiones de WhatsApp y la experiencia de tus usuarios.</p>
                <div className="sw-admin-orbit" aria-hidden="true">
                  <div className="sw-admin-orbit-ring sw-admin-orbit-ring-outer" />
                  <div className="sw-admin-orbit-ring sw-admin-orbit-ring-inner" />
                  <span className="sw-admin-orbit-node sw-admin-orbit-node-top">W</span>
                  <span className="sw-admin-orbit-node sw-admin-orbit-node-right">✦</span>
                  <span className="sw-admin-orbit-node sw-admin-orbit-node-bottom">↗</span>
                  <span className="sw-admin-orbit-center">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z" />
                    </svg>
                  </span>
                </div>
                <div className="sw-admin-brand-footer">
                  <span className="sw-admin-status-dot" />
                  <span>UN SOLO PANEL <i /> TODO CONECTADO</span>
                </div>
              </div>
              <form onSubmit={handleLogin} className="sw-admin-form">
                <div className="sw-admin-form-heading">
                  <span>ACCESO SEGURO</span>
                  <h3>Qué bueno<br />tenerte de vuelta.</h3>
                  <p>Ingresa tus datos para continuar.</p>
                </div>
                {error && <div className="sw-admin-error">{error}</div>}
                <div className="admin-form-group">
                  <label htmlFor="admin-username">Usuario</label>
                  <input
                    id="admin-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    required
                  />
                </div>
                <div className="admin-form-group">
                  <label htmlFor="admin-password">Contraseña</label>
                  <input
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    required
                  />
                </div>
                <button type="submit" className="sw-btn sw-btn-primary" disabled={loading}>
                  {loading ? "Verificando acceso..." : "Entrar al panel"}
                  {!loading && <span aria-hidden="true">→</span>}
                </button>
                <p className="sw-admin-form-note"><span aria-hidden="true">⌑</span> Tus credenciales se mantienen protegidas</p>
              </form>
            </div>
          ) : (
            <div className="sw-admin-dashboard">
              <div className="sw-admin-sidebar">
                <div className="admin-brand-mini">
                  <span className="admin-brand-icon">S</span>
                  <span className="admin-brand-text">SWITCHEAR</span>
                </div>
                <div className="admin-profile">
                  <div className="admin-avatar">{username.charAt(0).toUpperCase() || "A"}</div>
                  <div className="admin-info">
                    <span className="admin-name">{username || "Admin"}</span>
                    <span className="admin-role">Super Administrador</span>
                  </div>
                </div>
                <nav className="admin-nav">
                  <button className={`admin-nav-item ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => selectAdminTab("dashboard")}>
                    <span aria-hidden="true">▣</span>
                    Dashboard
                  </button>
                  <button className={`admin-nav-item ${activeTab === 'whatsapp' ? 'active' : ''}`} onClick={() => selectAdminTab("whatsapp")}>
                    <span aria-hidden="true">◍</span>
                    WhatsApp Bot
                  </button>
                  <button className={`admin-nav-item ${activeTab === 'users' ? 'active' : ''}`} onClick={() => selectAdminTab("users")}>
                    <span aria-hidden="true">◎</span>
                    Usuarios
                  </button>
                  <button className={`admin-nav-item ${activeTab === 'support' ? 'active' : ''}`} onClick={() => selectAdminTab("support")}>
                    <span aria-hidden="true">✉</span>
                    Soporte
                    {unreadSupportCount > 0 && (
                      <span className="support-nav-count">
                        {unreadSupportCount}
                      </span>
                    )}
                  </button>
                  <button className={`admin-nav-item ${activeTab === 'settings' ? 'active' : ''}`} onClick={() => selectAdminTab("settings")}>
                    <span aria-hidden="true">⚙</span>
                    Configuración
                  </button>
                </nav>
                <button className="admin-logout-btn" onClick={handleLogout}>
                  <span aria-hidden="true">⏻</span>
                  Cerrar Sesión
                </button>
              </div>
              <div className="sw-admin-content">
                {supportNotice && (
                  <button
                    type="button"
                    className="admin-support-notice"
                    onClick={() => {
                      if (supportNotice.ticketId) {
                        setSelectedSupportTicketId(supportNotice.ticketId);
                        void openSupportTicket(supportNotice.ticketId);
                        setActiveTab("support");
                      }
                      setSupportNotice(null);
                    }}
                  >
                    <span>
                      <strong>{supportNotice.phone ? "Nuevo mensaje de soporte" : "Avisos activados"}</strong>
                      {supportNotice.phone && <small>{supportNotice.phone}: {supportNotice.message}</small>}
                    </span>
                    <span aria-label="Cerrar aviso">×</span>
                  </button>
                )}
                {activeTab === "dashboard" && (
                  <div className="admin-tab-content">
                    <header className="dashboard-header">
                      <h3>Resumen del Sistema</h3>
                      <button
                        type="button"
                        className="admin-refresh-btn"
                        onClick={() => loadAdminTab("dashboard")}
                        disabled={tabLoading}
                      >
                        {tabLoading ? "Actualizando..." : "Actualizar"}
                      </button>
                    </header>
                    {tabError && <p className="admin-feedback error">{tabError}</p>}
                    <div className="stats-grid">
                      <article className="stat-card">
                        <div className="stat-head">
                          <span className="stat-label">Usuarios Activos</span>
                          <span className="stat-trend">
                            {dashboardSummary?.users.total ?? "—"} en total
                          </span>
                        </div>
                        <span className="stat-value">
                          {dashboardSummary?.users.active ?? "—"}
                        </span>
                        <small className="stat-meta">cuentas activas</small>
                      </article>
                      <article className="stat-card">
                        <div className="stat-head">
                          <span className="stat-label">Mensajes Enviados</span>
                          <span className="stat-trend">acumulados</span>
                        </div>
                        <span className="stat-value">
                          {dashboardSummary
                            ? Number(dashboardSummary.messages.total).toLocaleString("es-CO")
                            : "—"}
                        </span>
                        <small className="stat-meta">mensajes registrados</small>
                      </article>
                      <article className="stat-card moderation-stat blocked-stat">
                        <div className="stat-head">
                          <span className="stat-label">Cuentas Bloqueadas</span>
                        </div>
                        <span className="stat-value">
                          {dashboardSummary?.users.blocked ?? "—"}
                        </span>
                        <small className="stat-meta">bloqueadas por administración</small>
                      </article>
                      <article className="stat-card moderation-stat reported-stat">
                        <div className="stat-head">
                          <span className="stat-label">Cuentas con Reportes</span>
                        </div>
                        <span className="stat-value">
                          {dashboardSummary?.reports.accounts ?? "—"}
                        </span>
                        <small className="stat-meta">usuarios reportados</small>
                      </article>
                      <article className="stat-card moderation-stat">
                        <div className="stat-head">
                          <span className="stat-label">Reportes Registrados</span>
                        </div>
                        <span className="stat-value">
                          {dashboardSummary?.reports.total ?? "—"}
                        </span>
                        <small className="stat-meta">motivos documentados</small>
                      </article>
                      <article className="stat-card server-card">
                        <div className="stat-head">
                          <span className="stat-label">Estado del Servidor</span>
                          <span className="status-pill">
                            <span className="status-dot" />
                            {dashboardSummary ? "En línea" : "Consultando"}
                          </span>
                        </div>
                        <span className="stat-value server-value">
                          {dashboardSummary
                            ? `${Math.floor(dashboardSummary.server.uptime / 3600)} h`
                            : "—"}
                        </span>
                        <small className="stat-meta">tiempo activo del proceso</small>
                      </article>
                    </div>
                  </div>
                )}
                <div
                  className="admin-tab-content whatsapp-wrapper"
                  hidden={activeTab !== "whatsapp"}
                  aria-hidden={activeTab !== "whatsapp"}
                >
                  <WhatsAppManager
                    isOpen={true}
                    onClose={() => {}}
                    inline={true}
                    adminToken={localStorage.getItem("sw_admin_token")}
                    apiClient={apiClient}
                  />
                </div>
                {activeTab === "users" && (
                  <div className="admin-tab-content">
                    <header className="dashboard-header">
                      <div>
                        <h3>Gestión de Usuarios</h3>
                        <p className="section-description">
                          {users.length} cuentas registradas
                        </p>
                      </div>
                      <button
                        type="button"
                        className="admin-refresh-btn"
                        onClick={() => loadAdminTab("users")}
                        disabled={tabLoading}
                      >
                        {tabLoading ? "Actualizando..." : "Actualizar"}
                      </button>
                    </header>
                    {tabError && <p className="admin-feedback error">{tabError}</p>}
                    {moderationNotice && (
                      <p className="admin-feedback success" role="status">
                        {moderationNotice}
                      </p>
                    )}
                    {tabLoading && users.length === 0 ? (
                      <p className="admin-empty-state">Cargando usuarios…</p>
                    ) : !tabError && users.length === 0 ? (
                      <p className="admin-empty-state">No hay usuarios registrados.</p>
                    ) : users.length > 0 ? (
                      <div className="admin-table-wrap">
                        <table className="admin-users-table">
                          <thead>
                            <tr>
                              <th>Usuario</th>
                              <th>Teléfono</th>
                              <th>Estado</th>
                              <th>Reportes</th>
                              <th>Registro</th>
                              <th>Última actividad</th>
                              <th>Acción</th>
                            </tr>
                          </thead>
                          <tbody>
                            {users.map((user) => (
                              <tr key={user.id}>
                                <td data-label="Usuario" className="user-name-cell">{user.name || "Sin nombre"}</td>
                                <td data-label="Teléfono" className="user-phone-cell">{user.phone}</td>
                                <td data-label="Estado">
                                  <span className={`user-status ${user.account_status}`}>
                                    {user.account_status === "active"
                                      ? "Activo"
                                      : user.account_status === "blocked"
                                        ? "Bloqueado"
                                        : "Pendiente"}
                                  </span>
                                  {user.block_reason && user.account_status === "blocked" && (
                                    <small className="user-block-reason">
                                      Motivo: {user.block_reason}
                                    </small>
                                  )}
                                </td>
                                <td data-label="Reportes">
                                  <span className={`user-report-count ${Number(user.report_count) > 0 ? "has-reports" : ""}`}>
                                    {Number(user.report_count || 0)}
                                  </span>
                                  {user.latest_report_reason && (
                                    <small className="user-block-reason">
                                      Último reporte: {user.latest_report_reason}
                                    </small>
                                  )}
                                </td>
                                <td data-label="Registro">
                                  {user.created_at
                                    ? new Date(user.created_at).toLocaleDateString("es-CO")
                                    : "—"}
                                </td>
                                <td data-label="Última actividad">
                                  {user.last_seen
                                    ? new Date(user.last_seen).toLocaleString("es-CO")
                                    : "—"}
                                </td>
                                <td data-label="Acciones" className="admin-user-actions">
                                  <button
                                    type="button"
                                    className={`user-action-btn ${user.account_status === "active" ? "block" : "activate"}`}
                                    onClick={() => handleUserStatusChange(user)}
                                  >
                                    {user.account_status === "active" ? "Bloquear" : user.account_status === "blocked" ? "Activar" : "Aprobar"}
                                  </button>
                                  <button
                                    type="button"
                                    className="user-action-btn report"
                                    onClick={() => {
                                      setModerationAction({ type: "report", user });
                                      setModerationReason("");
                                      setModerationError("");
                                      setModerationNotice("");
                                    }}
                                  >
                                    Reportar
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {moderationAction && (
                      <div className="admin-moderation-backdrop">
                        <form
                          className="admin-moderation-dialog"
                          onSubmit={handleModerationSubmit}
                          role="dialog"
                          aria-modal="true"
                          aria-labelledby="admin-moderation-title"
                        >
                          <span className={`admin-moderation-icon ${moderationAction.type}`}>
                            {moderationAction.type === "block" ? "!" : "⚑"}
                          </span>
                          <h4 id="admin-moderation-title">
                            {moderationAction.type === "block" ? "Bloquear cuenta" : "Reportar cuenta"}
                          </h4>
                          <p className="admin-moderation-target">
                            {moderationAction.user.name || "Sin nombre"} · {moderationAction.user.phone}
                          </p>
                          <label htmlFor="admin-moderation-reason">
                            {moderationAction.type === "block" ? "Motivo del bloqueo" : "Motivo del reporte"}
                          </label>
                          <textarea
                            id="admin-moderation-reason"
                            value={moderationReason}
                            onChange={(event) => setModerationReason(event.target.value)}
                            placeholder="Describe brevemente el motivo para dejarlo registrado."
                            minLength={3}
                            maxLength={500}
                            rows={4}
                            required
                          />
                          <span className="admin-moderation-hint">
                            {moderationAction.type === "block"
                              ? "El usuario no podrá iniciar sesión mientras su cuenta esté bloqueada."
                              : "El reporte quedará asociado a esta cuenta para su seguimiento."}
                            <small>{moderationReason.trim().length}/500</small>
                          </span>
                          {moderationError && (
                            <p className="admin-feedback error" role="alert">
                              {moderationError}
                            </p>
                          )}
                          <div className="admin-moderation-actions">
                            <button
                              type="button"
                              className="admin-refresh-btn"
                              onClick={() => setModerationAction(null)}
                              disabled={moderationSaving}
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              className={`user-action-btn ${moderationAction.type}`}
                              disabled={moderationSaving}
                            >
                              {moderationSaving
                                ? "Guardando…"
                                : moderationAction.type === "block"
                                  ? "Confirmar bloqueo"
                                  : "Registrar reporte"}
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                  </div>
                )}
                {activeTab === "support" && (
                  <div className="admin-tab-content">
                    <header className="dashboard-header">
                      <div>
                        <h3>Soporte</h3>
                        <p className="section-description">
                          {supportTickets.filter((ticket) => ticket.status === "open").length} abiertas · {unreadSupportCount} mensajes sin leer
                        </p>
                      </div>
                      <div className="admin-support-header-actions">
                        {(supportsAdminPushNotifications() ||
                          ("Notification" in window && Notification.permission !== "granted")) && (
                          <button
                            type="button"
                            className="admin-refresh-btn"
                            onClick={requestDesktopNotifications}
                          >
                            {supportsAdminPushNotifications()
                              ? "Activar notificaciones"
                              : "Activar avisos"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="admin-refresh-btn"
                          onClick={() => loadAdminTab("support")}
                          disabled={tabLoading}
                        >
                          {tabLoading ? "Actualizando..." : "Actualizar"}
                        </button>
                      </div>
                    </header>
                    {tabError && <p className="admin-feedback error">{tabError}</p>}
                    <div className="admin-support-layout">
                      <aside className="admin-support-list">
                        <div className="admin-support-filters">
                          <input
                            type="search"
                            value={supportSearch}
                            onChange={(event) => setSupportSearch(event.target.value)}
                            placeholder="Buscar teléfono…"
                            aria-label="Buscar por teléfono"
                          />
                          <select
                            value={supportStatusFilter}
                            onChange={(event) => setSupportStatusFilter(event.target.value)}
                            aria-label="Filtrar solicitudes por estado"
                          >
                            <option value="open">Abiertas</option>
                            <option value="closed">Cerradas</option>
                            <option value="all">Todas</option>
                          </select>
                        </div>
                        {filteredSupportTickets.map((ticket) => (
                          <button
                            type="button"
                            className={`admin-support-ticket ${selectedSupportTicketId === ticket.id ? "selected" : ""}`}
                            key={ticket.id}
                            onClick={() => openSupportTicket(ticket.id)}
                          >
                            <span className="admin-support-ticket-head">
                              <strong>{ticket.user_phone}</strong>
                              <span className={`support-ticket-status ${ticket.status}`}>
                                {ticket.status === "open" ? "Abierto" : "Cerrado"}
                              </span>
                            </span>
                            {Number(ticket.unread_count) > 0 && (
                              <span className="support-ticket-unread">
                                {ticket.unread_count} sin leer
                              </span>
                            )}
                            <span className="admin-support-ticket-preview">
                              {ticket.last_sender === "admin" ? "Tú: " : ""}
                              {ticket.last_message || "Conversación sin mensajes"}
                            </span>
                            <small>
                              #{ticket.id} · {new Date(ticket.updated_at).toLocaleString("es-CO")}
                            </small>
                          </button>
                        ))}
                        {filteredSupportTickets.length === 0 && !tabLoading && (
                          <p className="admin-empty-state">
                            {supportTickets.length === 0
                              ? "No hay solicitudes de soporte todavía."
                              : "No hay solicitudes que coincidan con el filtro."}
                          </p>
                        )}
                      </aside>
                      <section className="admin-support-thread">
                        {supportConversation?.ticket ? (
                          <>
                            <div className="admin-support-thread-header">
                              <div>
                                <strong>{supportConversation.ticket.user_phone}</strong>
                                <span>
                                  Solicitud #{supportConversation.ticket.id} ·{" "}
                                  {supportConversation.ticket.status === "open" ? "Abierta" : "Cerrada"}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="admin-refresh-btn"
                                onClick={updateSupportTicketStatus}
                              >
                                {supportConversation.ticket.status === "open" ? "Cerrar solicitud" : "Reabrir"}
                              </button>
                            </div>
                            <div className="admin-support-messages">
                              {supportConversation.messages.map((item) => (
                                <article
                                  className={`admin-support-message ${item.sender}`}
                                  key={item.id}
                                >
                                  <small>{item.sender === "admin" ? "Soporte" : "Usuario"}</small>
                                  <p>{item.body}</p>
                                  <time>{new Date(item.created_at).toLocaleString("es-CO")}</time>
                                </article>
                              ))}
                            </div>
                            {supportConversation.ticket.status === "open" ? (
                              <form className="admin-support-reply" onSubmit={handleSupportReply}>
                                <textarea
                                  rows="3"
                                  maxLength={2000}
                                  value={supportReply}
                                  onChange={(event) => setSupportReply(event.target.value)}
                                  placeholder="Escribe una respuesta para el usuario…"
                                  required
                                />
                                <button type="submit" className="admin-refresh-btn" disabled={supportSending}>
                                  {supportSending ? "Enviando…" : "Responder"}
                                </button>
                              </form>
                            ) : (
                              <p className="admin-empty-state">
                                Esta solicitud está cerrada. Puedes reabrirla para responder.
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="admin-empty-state">
                            {supportTickets.length === 0
                              ? "Las solicitudes de usuarios bloqueados aparecerán aquí."
                              : "Selecciona una conversación para responder."}
                          </p>
                        )}
                      </section>
                    </div>
                  </div>
                )}
                {activeTab === "settings" && (
                  <div className="admin-tab-content">
                    <header className="dashboard-header">
                      <div>
                        <h3>Configuración del Sistema</h3>
                        <p className="section-description">
                          Estado en tiempo real y seguridad de la cuenta administrativa.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="admin-refresh-btn"
                        onClick={() => loadAdminTab("settings")}
                        disabled={tabLoading}
                      >
                        {tabLoading ? "Actualizando..." : "Actualizar estado"}
                      </button>
                    </header>
                    {tabError && <p className="admin-feedback error">{tabError}</p>}
                    <section className="system-health-card">
                      <h4>Estado de servicios</h4>
                      {health ? (
                        <div className="health-grid">
                          <div>
                            <span>API</span>
                            <strong className={health.status === "ok" ? "health-ok" : "health-warning"}>
                              {health.status === "ok" ? "Operativa" : "Degradada"}
                            </strong>
                          </div>
                          <div>
                            <span>Base de datos</span>
                            <strong className={health.services?.database?.status === "ok" ? "health-ok" : "health-warning"}>
                              {health.services?.database?.status === "ok" ? "Conectada" : "No disponible"}
                            </strong>
                          </div>
                          <div>
                            <span>WhatsApp central</span>
                            <strong className={health.services?.whatsapp?.connection === "connected" ? "health-ok" : "health-warning"}>
                              {health.services?.whatsapp?.connection || "Desconocido"}
                            </strong>
                          </div>
                          <div>
                            <span>Notificaciones push</span>
                            <strong>
                              {health.services?.pushNotifications?.status === "configured"
                                ? "Configuradas"
                                : "No configuradas"}
                            </strong>
                          </div>
                          <div>
                            <span>Tiempo activo</span>
                            <strong>
                              {health.uptime == null
                                ? "—"
                                : `${Math.floor(health.uptime / 3600)} h ${Math.floor((health.uptime % 3600) / 60)} min`}
                            </strong>
                          </div>
                          <div>
                            <span>Última consulta</span>
                            <strong>
                              {health.timestamp
                                ? new Date(health.timestamp).toLocaleTimeString("es-CO")
                                : "—"}
                            </strong>
                          </div>
                        </div>
                      ) : (
                        <p className="admin-empty-state">
                          {tabLoading ? "Consultando servicios…" : "No hay información disponible."}
                        </p>
                      )}
                    </section>
                    <section className="admin-credentials">
                      <div className="admin-credentials-heading">
                        <div>
                          <h4>Acceso administrativo</h4>
                          <p>
                            Elige qué dato quieres actualizar. Para cada cambio
                            confirma tu identidad con tu contraseña actual.
                          </p>
                        </div>
                      </div>
                      <div className="admin-credentials-grid">
                        <form className="admin-credential-card" onSubmit={handleUsernameChange}>
                          <div className="admin-credential-heading">
                            <span className="admin-credential-step">01</span>
                            <div>
                              <h5>Cambiar nombre de usuario</h5>
                              <p>Esto no cambia tu contraseña.</p>
                            </div>
                          </div>
                          <p className="admin-current-username">
                            Usuario actual: <strong>{username || "Admin"}</strong>
                          </p>
                          <label>
                            Nuevo nombre de usuario
                            <input
                              type="text"
                              autoComplete="username"
                              minLength={1}
                              maxLength={50}
                              value={newUsername}
                              onChange={(event) => setNewUsername(event.target.value)}
                              required
                            />
                          </label>
                          <label>
                            Tu contraseña actual
                            <AdminPasswordInput
                              autoComplete="current-password"
                              value={usernameCurrentPassword}
                              onChange={(event) => setUsernameCurrentPassword(event.target.value)}
                              required
                            />
                            <small>La pedimos para autorizar el cambio de usuario.</small>
                          </label>
                          {usernameError && <p className="admin-feedback error">{usernameError}</p>}
                          {usernameMessage && <p className="admin-feedback success">{usernameMessage}</p>}
                          <button type="submit" className="admin-refresh-btn" disabled={usernameLoading}>
                            {usernameLoading ? "Guardando…" : "Guardar nuevo usuario"}
                          </button>
                        </form>
                        <form className="admin-credential-card" onSubmit={handlePasswordChange}>
                          <div className="admin-credential-heading">
                            <span className="admin-credential-step">02</span>
                            <div>
                              <h5>Cambiar contraseña</h5>
                              <p>El nombre de usuario se mantiene igual.</p>
                            </div>
                          </div>
                          <label>
                            Tu contraseña actual
                            <AdminPasswordInput
                              autoComplete="current-password"
                              value={currentPassword}
                              onChange={(event) => setCurrentPassword(event.target.value)}
                              required
                            />
                          </label>
                          <label>
                            Nueva contraseña
                            <AdminPasswordInput
                              autoComplete="new-password"
                              minLength={10}
                              maxLength={72}
                              value={newPassword}
                              onChange={(event) => setNewPassword(event.target.value)}
                              required
                            />
                            <small>Debe tener al menos 10 caracteres.</small>
                          </label>
                          <label>
                            Repite la nueva contraseña
                            <AdminPasswordInput
                              autoComplete="new-password"
                              minLength={10}
                              maxLength={72}
                              value={confirmPassword}
                              onChange={(event) => setConfirmPassword(event.target.value)}
                              required
                            />
                          </label>
                          {passwordError && <p className="admin-feedback error">{passwordError}</p>}
                          {passwordMessage && <p className="admin-feedback success">{passwordMessage}</p>}
                          <button type="submit" className="admin-refresh-btn" disabled={passwordLoading}>
                            {passwordLoading ? "Guardando…" : "Guardar nueva contraseña"}
                          </button>
                        </form>
                      </div>
                    </section>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default AdminPanel;
