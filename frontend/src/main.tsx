import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <Toaster
      position="bottom-right"
      toastOptions={{
        style: {
          background: "var(--color-ink-900)",
          border: "1px solid var(--color-ink-800)",
          color: "var(--color-ink-100)",
        },
      }}
    />
  </StrictMode>,
);
