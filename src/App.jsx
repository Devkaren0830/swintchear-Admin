import AdminPanel from "./components/AdminPanel.jsx";
import adminApi from "./api.js";

export default function App() {
  return <AdminPanel apiClient={adminApi} />;
}
