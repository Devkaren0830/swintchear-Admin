import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../Switchear Frond/src/index.css";
import "../../Switchear Frond/src/App.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
