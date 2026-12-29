import { BrowserRouter } from "react-router-dom";
import { AppRoutes } from "./app/AppRoutes";
import { BootSplash } from "./brand/BootSplash";
import { Splash } from "./brand/Splash";
import { useSession } from "./lib/session";
import { ToastProvider } from "./ui/Toast";
import { TooltipLayer } from "./ui/Tooltip";

export default function App() {
  const { loading, profile } = useSession();
  return (
    <BrowserRouter>
      <ToastProvider resetKey={profile?.id}>{loading ? <Splash /> : <AppRoutes />}</ToastProvider>
      {/* Entrada de 4 s por encima mientras la app carga debajo. */}
      <BootSplash />
      <TooltipLayer />
    </BrowserRouter>
  );
}
