import AdminPanel from "./components/AdminPanel.jsx";
import adminApi from "./api.js";

export default function App() {
  return <AdminPanel isOpen apiClient={adminApi} />;
}
