import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyFinish } from "./lib/finish";
import { ApiError } from "./lib/api";
import { SessionProvider } from "./lib/session";

// Acabado Sólido/Cristal antes del primer render (sin parpadeo).
applyFinish();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Sin reintentos ante 4xx (permiso, inexistente, ruta aún no publicada): no cambiarán.
      // Salvo 429 (límite de peticiones): se espera y se reintenta hasta 3 veces.
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status === 429) return failureCount < 3;
        return (
          failureCount < 1 &&
          !(error instanceof ApiError && error.status >= 400 && error.status < 500)
        );
      },
      retryDelay: (attempt, error) =>
        error instanceof ApiError && error.status === 429
          ? Math.min(2_000 * 2 ** attempt, 15_000)
          : Math.min(1_000 * 2 ** attempt, 30_000),
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
