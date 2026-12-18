import { Route, Routes } from "react-router";
import { AuthProvider, useAuth } from "./app/AuthProvider.js";
import { LoginScreen } from "./app/LoginScreen.js";
import { ShellV3 } from "./app/ShellV3.js";

function AppContent() {
  const { isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return (
    <Routes>
      <Route path="*" element={<ShellV3 />} />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
