import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { AuthProvider, useAuth } from "./app/AuthProvider.js";
import { ConnectionNotice } from "./app/ConnectionNotice.js";
import { LoginScreen } from "./app/LoginScreen.js";
import { ShellV3 } from "./app/ShellV3.js";

// The design reference inlines the whole stylesheet as a raw string for its
// token tables; split it out so that payload is fetched only on /design, not
// on every page (#232).
const DesignSystem = lazy(() =>
  import("./app/DesignSystem.js").then((m) => ({ default: m.DesignSystem })),
);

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
      {/* Mounted once, outside the routes, so the connection state is
          announced on every screen — login included. */}
      <ConnectionNotice />
      {/* /design (#232) is the design-system reference page. It renders the
          token layer and the component states without a session, so it sits
          above the auth gate and ahead of the catch-all: no sign-in, no
          shell, just the reference. */}
      <Routes>
        <Route
          path="/design"
          element={
            <Suspense fallback={null}>
              <DesignSystem />
            </Suspense>
          }
        />
        <Route path="*" element={<AppContent />} />
      </Routes>
    </AuthProvider>
  );
}
