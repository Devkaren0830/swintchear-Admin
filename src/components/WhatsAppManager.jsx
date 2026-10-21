import { useState, useEffect, useRef } from "react";
import adminApi from "../api.js";
import { socket } from "../services/socket.js";
import "./WhatsAppManager.css";

// ── Vigencia de cada credencial (segundos) ────────────────────────
const QR_TTL = 25; // el QR de WhatsApp rota cada ~20-30s
const CODE_TTL = 45; // código de vinculación
const RETRY_DELAY = 5; // espera entre reintentos fallidos
const MAX_AUTO_ATTEMPTS = 3;

const normalizeMode = (value) => {
  if (value === "code" || value === "qr") return value;
  if (value === "pairing") return "code"; // compat con el valor antiguo
  return null;
};

function WhatsAppManager({
  isOpen,
  onClose,
  inline,
  adminToken = null,
  registeredPhone = "",
  apiClient = adminApi,
}) {
  const [status, setStatus] = useState("loading");
  const [qrCode, setQrCode] = useState(null);
  const [pairingCode, setPairingCode] = useState(null);
  const [mode, setMode] = useState(() => normalizeMode(localStorage.getItem("whatsappAuthMode")));
  const [countdown, setCountdown] = useState(0);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [connectLoading, setConnectLoading] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [error, setError] = useState("");
  const [attemptsExhausted, setAttemptsExhausted] = useState(false);
  // El backend avisa por socket con code: "PAIRING_EXPIRED"
  const [pairingExpired, setPairingExpired] = useState(false);
  // Teléfono para generar código de vinculación (admin)
  const [adminPhone, setAdminPhone] = useState("");
  const [showAdminPhoneInput, setShowAdminPhoneInput] = useState(false);

  const pairingLoadingRef = useRef(false);
  const connectLoadingRef = useRef(false);
  const busyRef = useRef(false);
  const attemptsRef = useRef(0);
  const lastCredRef = useRef("");
  const staleCyclesRef = useRef(0);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const ttl = mode === "code" ? CODE_TTL : QR_TTL;

  // Credencial vigente del MODO elegido (nunca la del otro modo)
  const cred =
    mode === "code"
      ? status === "waiting_pairing_code"
        ? pairingCode
        : null
      : status === "waiting_qr"
        ? qrCode
        : null;

  const applyMode = (next) => {
    setMode(next);
    if (next) localStorage.setItem("whatsappAuthMode", next);
    else localStorage.removeItem("whatsappAuthMode");
  };

  // ── 1. Leer estado (SOLO lectura, nunca inicia conexión) ───────
  const fetchStatus = async () => {
    try {
      setError("");
      const res = adminToken
        ? await apiClient.get("/whatsapp-qr", { headers: { Authorization: adminToken } })
        : await apiClient.get("/me/whatsapp/status");

      setStatus(res.data.status || "disconnected");
      setQrCode(res.data.qr || null);
      setPairingCode(res.data.pairingCode || null);

      // Un código vivo (o la sesión ya conectada) invalida el aviso de expiración.
      if (
        (res.data.status === "waiting_pairing_code" && res.data.pairingCode)
        || res.data.status === "connected"
      ) {
        setPairingExpired(false);
      }

      // El backend recuerda el expiry por si se perdió el evento del socket
      // (modal cerrado, socket caído o backend reiniciado con nodemon).
      if (res.data.pairingExpired && res.data.status !== "connected") {
        setPairingExpired(true);
        setPairingCode(null);
        setStatus("disconnected");
      }

      // Error del backend (p.ej. "El código expiró. Genera uno nuevo.").
      if (res.data.error) setError(res.data.error);

      // La BD es la fuente de verdad; solo adoptamos si trae un valor.
      if (res.data.authMode === "code" || res.data.authMode === "qr") {
        applyMode(res.data.authMode);
      }
    } catch (err) {
      console.error("Error fetching WhatsApp status:", err);
      const responseData = err?.response?.data;
      if (responseData?.status === "phone_mismatch") {
        setStatus("phone_mismatch");
        setQrCode(null);
        setPairingCode(null);
        setError(
          responseData.error ||
            "El número vinculado por QR no coincide con el teléfono de tu cuenta.",
        );
      } else if (err?.response?.status === 401) {
        setError("Tu sesión expiró. Inicia sesión de nuevo.");
      } else if (responseData?.error || responseData?.message) {
        setError(responseData.error || responseData.message);
      } else {
        setError("Error al obtener el estado de WhatsApp.");
      }
      setQrCode(null);
      setPairingCode(null);
      setStatus((currentStatus) =>
        currentStatus === "loading" ? "disconnected" : currentStatus,
      );
    }
  };

  // ── 2. Acciones ────────────────────────────────────────────────
  const startQr = async (force = false) => {
    setConnectLoading(true);
    connectLoadingRef.current = true;
    setError("");
    applyMode("qr");
    try {
      const res = await apiClient.post("/me/whatsapp/connect", { force: Boolean(force) });
      setStatus(res.data.status || "connecting");
      setQrCode(res.data.qr || null);
      setPairingCode(res.data.pairingCode || null);
    } catch (err) {
      console.error("Error iniciando conexión QR:", err);
      setQrCode(null);
      setStatus("disconnected");
      setError(err?.response?.data?.message || "No se pudo iniciar la conexión.");
      setCountdown(RETRY_DELAY);
    } finally {
      setConnectLoading(false);
      connectLoadingRef.current = false;
    }
  };

  const startCode = async () => {
    // Evitar llamar durante reconexión post-vinculación
    if (status === "reconnecting" || status === "connecting") return;
    setPairingLoading(true);
    pairingLoadingRef.current = true;
    setError("");
    applyMode("code");
    try {
      const res = await apiClient.post("/me/whatsapp/pairing-code");
      setPairingCode(res.data.pairingCode || null);
      setQrCode(null);
      setStatus("waiting_pairing_code");
      setPairingExpired(false);
    } catch (err) {
      console.error("Error generando código de vinculación:", err);
      setPairingCode(null);
      setStatus("disconnected");
      setError(err?.response?.data?.message || "No se pudo generar el código de vinculación.");
      setCountdown(RETRY_DELAY);
    } finally {
      setPairingLoading(false);
      pairingLoadingRef.current = false;
    }
  };

  // Genera/renueva la credencial del modo elegido, con candado y tope de intentos
  const regenerate = async (force = false) => {
    if (busyRef.current || !mode || !isOpenRef.current) return;
    busyRef.current = true;
    attemptsRef.current += 1;
    try {
      if (mode === "code") await startCode();
      else await startQr(force);
    } finally {
      busyRef.current = false;
    }
  };

  // Único camino MANUAL para pedir un código nuevo. El servidor jamás debe
  // llamar a /me/whatsapp/pairing-code por su cuenta: cada llamada invalida
  // el código anterior.
  const handleNewCode = () => {
    if (busyRef.current || pairingLoadingRef.current || connectLoadingRef.current) return;
    setPairingExpired(false);
    setError("");
    // Admin: si ya tiene teléfono guardado, regenerar directo; si no, mostrar input
    if (adminToken) {
      if (adminPhone.trim()) return startAdminCode();
      setShowAdminPhoneInput(true);
      return;
    }
    return startCode();
  };

  const handlePickMethod = (nextMode) => {
    attemptsRef.current = 0;
    lastCredRef.current = "";
    staleCyclesRef.current = 0;
    setAttemptsExhausted(false);
    setPairingExpired(false);
    setCountdown(0);
    setError("");
    setMode(nextMode);
    if (nextMode) localStorage.setItem("whatsappAuthMode", nextMode);
    // Admin: para código, mostrar input de teléfono; para QR, forzar conexión
    if (adminToken) {
      if (nextMode === "code") {
        setShowAdminPhoneInput(true);
        setPairingCode(null);
        setQrCode(null);
        setStatus("disconnected");
      } else {
        setShowAdminPhoneInput(false);
        startAdminQr();
      }
      return;
    }
    if (nextMode === "code") startCode();
    else startQr();
  };

  // Admin: forzar reconexión / regenerar QR vía endpoint central
  const startAdminQr = async () => {
    setConnectLoading(true);
    connectLoadingRef.current = true;
    setError("");
    try {
      const res = await apiClient.post(
        "/whatsapp-connect",
        {},
        { headers: { Authorization: adminToken } },
      );
      setStatus(res.data.status || "connecting");
      setQrCode(res.data.qr || null);
      setPairingCode(null);
    } catch (err) {
      console.error("Error forzando reconexión admin:", err);
      setError(err?.response?.data?.error || "No se pudo iniciar la conexión.");
      setStatus("disconnected");
    } finally {
      setConnectLoading(false);
      connectLoadingRef.current = false;
    }
  };

  // Admin: generar código de vinculación con el teléfono proporcionado
  const startAdminCode = async () => {
    const phone = adminPhone.trim();
    if (!phone.startsWith("+") || phone.length < 8) {
      setError("Ingresa un teléfono con código de país (ej: +573001234567).");
      return;
    }
    setPairingLoading(true);
    pairingLoadingRef.current = true;
    setError("");
    try {
      const res = await apiClient.post(
        "/whatsapp-pairing-code",
        { phone },
        { headers: { Authorization: adminToken } },
      );
      setPairingCode(res.data.pairingCode || null);
      setQrCode(null);
      setStatus("waiting_pairing_code");
      setPairingExpired(false);
      setShowAdminPhoneInput(false);
    } catch (err) {
      console.error("Error generando código admin:", err);
      setPairingCode(null);
      setStatus("disconnected");
      setError(err?.response?.data?.error || "No se pudo generar el código.");
    } finally {
      setPairingLoading(false);
      pairingLoadingRef.current = false;
    }
  };

  // Regenerar a mano: el admin fuerza reconexión; el usuario fuerza un QR nuevo.
  const regenerateQr = () => {
    if (adminToken) return startAdminQr();
    staleCyclesRef.current = 0;
    return startQr(true);
  };

  const handleCopyPairingCode = async () => {
    if (!pairingCode) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pairingCode);
      } else {
        const input = document.createElement("textarea");
        input.value = pairingCode;
        input.setAttribute("readonly", "");
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) throw new Error("El portapapeles no está disponible.");
      }
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2000);
    } catch (copyError) {
      console.error("Error copiando código de vinculación:", copyError);
      setError("No se pudo copiar el código. Mantén pulsado el código para copiarlo.");
    }
  };

  const handleLogout = async (forgetMethod = false) => {
    try {
      setStatus("loading");
      setPairingCode(null);
      setQrCode(null);
      setPairingExpired(false);
      setCountdown(0);
      if (adminToken) {
        await apiClient.post(
          "/whatsapp-logout",
          {},
          { headers: { Authorization: adminToken } },
        );
        // Tras reiniciar, admin vuelve a elegir método
        setMode(null);
        localStorage.removeItem("whatsappAuthMode");
        setShowAdminPhoneInput(false);
        setAdminPhone("");
      } else {
        await apiClient.post("/me/whatsapp/logout", { forgetMethod });
      }
      attemptsRef.current = 0;
      lastCredRef.current = "";
      staleCyclesRef.current = 0;
      setAttemptsExhausted(false);
      if (forgetMethod) applyMode(null);
      setStatus("disconnected");
      setTimeout(() => {
        // Si la regeneración automática ya arrancó, no pisar su estado.
        if (!busyRef.current && !pairingLoadingRef.current && !connectLoadingRef.current) {
          fetchStatus();
        }
      }, 1500);
    } catch (err) {
      console.error("Error logging out WhatsApp:", err);
      setError("Error al cerrar sesión de WhatsApp.");
      setStatus("connected");
    }
  };

  const retryAttempts = () => {
    attemptsRef.current = 0;
    staleCyclesRef.current = 0;
    setAttemptsExhausted(false);
    setCountdown(0);
  };

  // ── 3. Efectos ─────────────────────────────────────────────────

  // Aviso de código expirado (evento user_whatsapp con code: PAIRING_EXPIRED).
  // Llega por socket para no depender del polling de 5s.
  useEffect(() => {
    if (!isOpen || adminToken) return;
    const handleUserWhatsApp = (payload) => {
      if (payload?.code !== "PAIRING_EXPIRED") return;
      setPairingExpired(true);
      setPairingCode(null);
      setQrCode(null);
      setStatus("disconnected");
      setCountdown(0);
    };
    socket.on("user_whatsapp", handleUserWhatsApp);
    return () => socket.off("user_whatsapp", handleUserWhatsApp);
  }, [isOpen, adminToken]);

  // Apertura: reiniciar contadores, leer estado y hacer polling
  useEffect(() => {
    if (isOpen) {
      const bootstrap = () => {
        attemptsRef.current = 0;
        lastCredRef.current = "";
        staleCyclesRef.current = 0;
        setAttemptsExhausted(false);
        setCountdown(0);
        // Admin siempre empieza viendo los dos botones de método
        if (adminToken) {
          setMode(null);
          setShowAdminPhoneInput(false);
        }
        fetchStatus();
      };
      const initialFetch = setTimeout(bootstrap, 0);
      const interval = setInterval(() => {
        if (!pairingLoadingRef.current && !connectLoadingRef.current && !busyRef.current) {
          fetchStatus();
        }
      }, 5000);
      return () => {
        clearTimeout(initialFetch);
        clearInterval(interval);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Tick del contador regresivo
  useEffect(() => {
    if (!isOpen || countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearTimeout(timer);
  }, [isOpen, countdown]);

  // Nueva credencial visible → reiniciar contador, ciclos vencidos y intentos
  useEffect(() => {
    if (!isOpen || adminToken || !cred || cred === lastCredRef.current) return;
    lastCredRef.current = cred;
    attemptsRef.current = 0;
    staleCyclesRef.current = 0;
    setAttemptsExhausted(false);
    // El código de vinculación NO corre contra reloj visible: dura ~2 minutos
    // y no se renueva solo. El countdown es exclusivo del QR.
    setCountdown(mode === "code" ? 0 : ttl);
  }, [isOpen, adminToken, cred, ttl, mode]);

  // Máquina de estados: genera o renueva cuando el contador llega a cero
  useEffect(() => {
    if (!isOpen || adminToken || !mode) return;
    if (
      ["loading", "connecting", "reconnecting", "connected", "phone_mismatch"].includes(status)
    ) {
      return;
    }
    if (countdown !== 0) return; // aún no vence
    if (busyRef.current || pairingLoadingRef.current || connectLoadingRef.current) return;
    if (attemptsRef.current >= MAX_AUTO_ATTEMPTS) {
      setAttemptsExhausted(true);
      return;
    }

    // (a) No hay credencial → hay que generarla (consume intento).
    if (!cred) {
      // El código de vinculación NUNCA se genera solo: cada llamada a
      // /me/whatsapp/pairing-code invalida el código anterior. Solo el
      // botón manual "Generar otro código" (handleNewCode) lo dispara.
      if (mode === "code") return;
      regenerate();
      return;
    }

    // (b) La credencial está vencida pero visible.
    if (mode === "code") {
      // NO renovar automáticamente el código de vinculación.
      // Cada requestPairingCode invalida el anterior; si se renueva mientras
      // el usuario lo escribe, WhatsApp rechaza el viejo.
      // Solo el botón manual "Generar otro código" dispara la renovación.
      return;
    }

    // (c) QR: el servidor lo rota solo. Solo esperar al siguiente poll…
    staleCyclesRef.current += 1;
    if (staleCyclesRef.current >= 2) {
      // …y si tras dos ciclos no llegó uno nuevo, forzar reconexión.
      regenerate(true);
      return;
    }
    setCountdown(ttl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, adminToken, mode, status, countdown, cred]);

  if (!isOpen) return null;

  const busy = pairingLoading || connectLoading;
  const activeMode = mode;

  const content = (
    <div className={`sw-modal ${inline ? "inline-modal" : ""}`} onClick={(e) => e.stopPropagation()}>
      {!inline && (
        <div className="sw-modal-header">
          <h2>Gestión de WhatsApp</h2>
          <button
            className="sw-modal-close"
            type="button"
            onClick={onClose}
            aria-label="Cerrar gestión de WhatsApp"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m7 7 10 10M17 7 7 17" />
            </svg>
          </button>
        </div>
      )}

      <div className="whatsapp-manager-body" aria-busy={status === "loading"}>
        {error && <div className="sw-modal-error">{error}</div>}

        {status === "loading" && (
          <div className="whatsapp-loading whatsapp-status-loading" role="status" aria-live="polite">
            <div className="sw-spinner" aria-hidden="true" />
            <p>Consultando el estado de tu sesión de WhatsApp...</p>
          </div>
        )}

        {status === "connected" && (
          <div className="whatsapp-connected">
            <div className="whatsapp-status-icon success">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
              </svg>
            </div>
            <div className="whatsapp-connected-copy">
              <span className="whatsapp-connected-label">
                <i aria-hidden="true" />
                SESIÓN ACTIVA
              </span>
              <h3>WhatsApp está conectado</h3>
              <p>La cuenta está vinculada y lista para enviar mensajes.</p>
            </div>
            <div className="whatsapp-actions">
              <button className="sw-btn sw-btn-danger" onClick={() => handleLogout(false)}>
                Cerrar Sesión de WhatsApp
              </button>
            </div>
          </div>
        )}

        {status === "phone_mismatch" && (
          <div className="whatsapp-disconnected">
            <div className="whatsapp-status-icon warning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                <line x1="12" y1="9" x2="12" y2="13"></line>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
              </svg>
            </div>
            <h3>Número de WhatsApp no válido</h3>
            <p>
              Se vinculó un número distinto al teléfono autenticado. Las
              credenciales fueron eliminadas por seguridad. Vincula el número
              correcto.
            </p>
            <div className="whatsapp-actions">
              <button className="sw-btn sw-btn-danger" onClick={() => handleLogout(true)}>
                Intentar de nuevo
              </button>
            </div>
          </div>
        )}

        {/* ── Sin método elegido: LOS DOS BOTONES ── */}
        {!activeMode &&
          !["loading", "connected", "phone_mismatch", "reconnecting"].includes(status) && (
          <div className="whatsapp-disconnected">
            <div className="whatsapp-status-icon warning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                <line x1="12" y1="9" x2="12" y2="13"></line>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
              </svg>
            </div>
            <h3>Conecta tu WhatsApp</h3>
            <p>Elige cómo quieres vincular tu número.</p>
            <div className="whatsapp-method-grid">
              <button
                className="whatsapp-method-card"
                onClick={() => handlePickMethod("qr")}
                disabled={busy}
              >
                <span className="whatsapp-method-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7" />
                    <rect x="14" y="3" width="7" height="7" />
                    <rect x="3" y="14" width="7" height="7" />
                    <path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M21 21v.01M17 17v.01" />
                  </svg>
                </span>
                <strong>Conectar con QR</strong>
                <small>Escanea el código con tu teléfono</small>
              </button>
              <button
                className="whatsapp-method-card"
                onClick={() => handlePickMethod("code")}
                disabled={busy}
              >
                <span className="whatsapp-method-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="M7 9h.01M11 9h.01M15 9h.01M7 13h.01M11 13h.01M15 13h4M7 17h6" />
                  </svg>
                </span>
                <strong>Conectar con código</strong>
                <small>Ingresa un código en WhatsApp</small>
              </button>
            </div>
          </div>
        )}

        {/* ── Agotaron los reintentos ── */}
        {!adminToken && attemptsExhausted && (
          <div className="whatsapp-disconnected">
            <div className="whatsapp-status-icon warning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                <line x1="12" y1="9" x2="12" y2="13"></line>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
              </svg>
            </div>
            <h3>No se pudo generar {mode === "code" ? "el código" : "el QR"}</h3>
            <p>Se agotaron los intentos automáticos. Vuelve a intentarlo.</p>
            <div className="whatsapp-actions">
              <button className="sw-btn sw-btn-primary" onClick={retryAttempts}>
                Intentar de nuevo
              </button>
              <button className="sw-btn sw-btn-secondary" onClick={() => handleLogout(true)}>
                Cambiar método
              </button>
            </div>
          </div>
        )}

        {/* ── MODO QR ── */}
        {activeMode === "qr" && !attemptsExhausted && (
          <>
            {status === "connecting" && (
              <div className="whatsapp-connecting-card">
                <div className="whatsapp-connecting-icon" aria-hidden="true">
                  <svg viewBox="0 0 32 32" fill="none">
                    <path d="M8.2 24.2 10 19.8a10 10 0 1 1 3.8 3.8l-5.6.6Z" />
                  </svg>
                </div>
                <div className="whatsapp-connecting-copy">
                  <span className="whatsapp-connecting-label">WhatsApp</span>
                  <h3>Preparando el QR</h3>
                  <p>En unos segundos podrás escanear el código.</p>
                </div>
                <div className="whatsapp-connecting-progress" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <button className="whatsapp-cancel-button" onClick={() => handleLogout(false)}>
                  Cancelar
                </button>
              </div>
            )}

            {status === "waiting_qr" && qrCode && (
              <div className="whatsapp-qr-section">
                <h3>Escanea el código QR</h3>
                <p>
                  Vincula el WhatsApp del mismo número de teléfono que usas en tu
                  cuenta de Switchear.
                </p>
                <p>1. Abre WhatsApp en tu teléfono.</p>
                <p>2. Toca Menú o Configuración → Dispositivos vinculados.</p>
                <p>3. Apunta tu teléfono a esta pantalla.</p>
                <div className="qr-container">
                  <img src={qrCode} alt="WhatsApp QR Code" />
                </div>
                {!adminToken && (
                  <div className="whatsapp-countdown" aria-live="polite">
                    {countdown > 0 ? (
                      <>
                        Se renueva en <strong>{countdown}s</strong>
                      </>
                    ) : (
                      "Renovando QR..."
                    )}
                  </div>
                )}
                <div className="whatsapp-actions">
                  <button className="sw-btn sw-btn-secondary" onClick={regenerateQr} disabled={busy}>
                    {connectLoading ? "Generando..." : "Regenerar QR"}
                  </button>
                  <button
                    className="sw-btn sw-btn-secondary"
                    onClick={() => handlePickMethod("code")}
                    disabled={busy}
                  >
                    Cambiar a código
                  </button>
                  <button className="sw-btn sw-btn-danger" onClick={() => handleLogout(false)}>
                    Reiniciar
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── MODO CÓDIGO ── */}
        {activeMode === "code" && !attemptsExhausted && (
          <>
            {/* Admin: ingresar teléfono para generar código */}
            {adminToken && showAdminPhoneInput && (
              <div className="whatsapp-qr-section">
                <h3>Conectar con código</h3>
                <p>
                  Ingresa el número de WhatsApp que quieres vincular como bot
                  central (con código de país).
                </p>
                <div className="phone-field-wrapper" style={{ margin: "16px 0" }}>
                  <input
                    type="tel"
                    className="phone-input"
                    placeholder="+573001234567"
                    value={adminPhone}
                    onChange={(e) => {
                      setAdminPhone(e.target.value);
                      if (error) setError("");
                    }}
                    style={{ paddingLeft: "14px", width: "100%" }}
                  />
                </div>
                <div className="whatsapp-actions">
                  <button
                    type="button"
                    className="sw-btn sw-btn-primary"
                    onClick={startAdminCode}
                    disabled={busy || !adminPhone.trim()}
                  >
                    {pairingLoading ? "Generando..." : "Generar código"}
                  </button>
                  <button
                    type="button"
                    className="sw-btn sw-btn-secondary"
                    onClick={() => handlePickMethod("qr")}
                    disabled={busy}
                  >
                    Cambiar a QR
                  </button>
                </div>
              </div>
            )}

            {/* Código expirado: solo queda pedir otro. */}
            {pairingExpired && (
              <div className="whatsapp-qr-section">
                <h3>El código expiró</h3>
                <p>
                  El código dejó de ser válido. Genera uno nuevo para continuar
                  con la vinculación.
                </p>
                <div className="whatsapp-actions">
                  <button
                    type="button"
                    className="sw-btn sw-btn-primary"
                    onClick={handleNewCode}
                    disabled={busy}
                  >
                    {pairingLoading ? "Generando..." : "Generar otro código"}
                  </button>
                </div>
              </div>
            )}

            {!pairingExpired &&
              (status === "connecting" || (status === "waiting_pairing_code" && !pairingCode)) && (
              <div className="whatsapp-loading">
                <div className="sw-spinner" />
                <p>Generando código de vinculación...</p>
                <button className="whatsapp-cancel-button" onClick={() => handleLogout(false)}>
                  Cancelar
                </button>
              </div>
            )}

            {!pairingExpired && status === "waiting_pairing_code" && pairingCode && (
              <div className="whatsapp-qr-section">
                <h3>Conectar con código</h3>
                <p>
                  <strong>Número registrado: {registeredPhone || "cuenta activa"}</strong>
                </p>
                <p>
                  En tu teléfono abre WhatsApp → Dispositivos vinculados →
                  Vincular dispositivo → Vincular con número de teléfono.
                </p>
                <div className="whatsapp-pairing-code-row">
                  <div className="whatsapp-pairing-code" aria-label="Código de vinculación">
                    {pairingCode}
                  </div>
                  <span className="whatsapp-copy-hint">
                    Copia este código para pegarlo en WhatsApp
                  </span>
                  <button
                    type="button"
                    className="whatsapp-copy-code"
                    onClick={handleCopyPairingCode}
                  >
                    {codeCopied ? "¡Copiado!" : "Copiar código"}
                  </button>
                </div>
                <div className="whatsapp-countdown" aria-live="polite">
                  El código dura aproximadamente 2 minutos. No se renueva solo:
                  si vence, genera otro.
                </div>
                <p>No cierres esta pantalla hasta completar la vinculación.</p>
                <div className="whatsapp-actions">
                  <button className="sw-btn sw-btn-secondary" onClick={handleNewCode} disabled={busy || status === "reconnecting"}>
                    {pairingLoading ? "Generando..." : "Generar otro código"}
                  </button>
                  <button
                    className="sw-btn sw-btn-secondary"
                    onClick={() => handlePickMethod("qr")}
                    disabled={busy || status === "reconnecting"}
                  >
                    Cambiar a QR
                  </button>
                  <button className="sw-btn sw-btn-danger" onClick={() => handleLogout(false)}>
                    Reiniciar
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── MODO QR sin credencial: el servidor lo genera solo ── */}
        {activeMode === "qr" &&
          !attemptsExhausted &&
          status !== "reconnecting" &&
          !["loading", "connected", "phone_mismatch", "waiting_qr", "waiting_pairing_code"].includes(
            status,
          ) &&
          status !== "connecting" && (
            status === "disconnected" ? (
              <div className="whatsapp-disconnected">
                <div className="whatsapp-status-icon warning">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                  </svg>
                </div>
                <h3>WhatsApp desconectado</h3>
                <p>Inicia la conexión para generar un QR nuevo.</p>
                <div className="whatsapp-actions">
                  <button
                    className="sw-btn sw-btn-primary"
                    onClick={() => handlePickMethod("qr")}
                    disabled={busy}
                  >
                    {connectLoading ? "Conectando..." : "Conectar con QR"}
                  </button>
                  <button
                    className="sw-btn sw-btn-secondary"
                    onClick={() => handlePickMethod(null)}
                    disabled={busy}
                  >
                    Cambiar método
                  </button>
                </div>
              </div>
            ) : (
              <div className="whatsapp-loading">
                <div className="sw-spinner" />
                <p>Preparando el QR...</p>
              </div>
            )
          )}

        {/* ── MODO CÓDIGO sin credencial: NUNCA se genera solo ── */}
        {activeMode === "code" &&
          !attemptsExhausted &&
          !pairingExpired &&
          !(adminToken && showAdminPhoneInput) &&
          status !== "reconnecting" &&
          !["loading", "connected", "phone_mismatch", "waiting_qr", "waiting_pairing_code"].includes(
            status,
          ) &&
          status !== "connecting" && (
            <div className="whatsapp-disconnected">
              <div className="whatsapp-status-icon warning">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                  <line x1="12" y1="9" x2="12" y2="13"></line>
                  <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
              </div>
              <h3>Genera un código de vinculación</h3>
              <p>
                El código dura aproximadamente 2 minutos y solo se genera cuando
                tú lo pides: cada llamada invalida el anterior.
              </p>
              <div className="whatsapp-actions">
                <button
                  type="button"
                  className="sw-btn sw-btn-primary"
                  onClick={handleNewCode}
                  disabled={busy}
                >
                  {pairingLoading ? "Generando..." : "Generar código"}
                </button>
                <button
                  type="button"
                  className="sw-btn sw-btn-secondary"
                  onClick={() => handlePickMethod("qr")}
                  disabled={busy}
                >
                  Cambiar a QR
                </button>
              </div>
            </div>
          )}

        {/* ── Reconectando: tarjeta única (no se apila con las demás) ── */}
        {status === "reconnecting" && !attemptsExhausted && (
          <div className="whatsapp-disconnected">
            <div className="whatsapp-status-icon warning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2v4" />
                <path d="M12 18v4" />
                <path d="m4.93 4.93 2.83 2.83" />
                <path d="m16.24 16.24 2.83 2.83" />
                <path d="M2 12h4" />
                <path d="M18 12h4" />
                <path d="m4.93 19.07 2.83-2.83" />
                <path d="m16.24 7.76 2.83-2.83" />
              </svg>
            </div>
            <h3>WhatsApp reconectando</h3>
            <p>
              {activeMode === "code"
                ? "Se perdió la conexión. El servidor está generando un código nuevo."
                : activeMode === "qr"
                  ? "Se perdió la conexión. El servidor está preparando un QR nuevo."
                  : "La sesión perdió conexión. El servidor está intentando recuperarla."}
            </p>
            <div className="whatsapp-actions">
              <button className="sw-btn sw-btn-danger" onClick={() => handleLogout(false)}>
                Reiniciar Conexión
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (inline) return content;

  return (
    <div className="sw-modal-overlay" onClick={onClose}>
      {content}
    </div>
  );
}

export default WhatsAppManager;
