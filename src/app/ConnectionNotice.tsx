import { useEffect, useState } from "react";

/**
 * Global connection notice (issue #239), mounted once in `App`.
 *
 * Listens for the browser's `offline` / `online` events and announces them
 * through a persistent `role="status"` / `aria-live="polite"` region: the
 * region stays mounted for the app's lifetime, so when its text changes the
 * screen reader announces the transition — both the loss of the connection
 * and the recovery. It contains no interactive elements and never moves
 * focus, so nothing is stolen from the user.
 */

type Connection = "unknown" | "offline" | "online";

const OFFLINE_MESSAGE =
  "Connection lost. You are offline — changes cannot be saved until the connection returns.";
const ONLINE_MESSAGE = "Connection restored.";

export function ConnectionNotice() {
  // A page that loads while the browser already reports offline starts in
  // the offline state; otherwise the region simply waits for a transition.
  const [connection, setConnection] = useState<Connection>(() =>
    typeof navigator !== "undefined" && !navigator.onLine
      ? "offline"
      : "unknown",
  );

  useEffect(() => {
    const goOffline = () => setConnection("offline");
    const goOnline = () => setConnection("online");
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  const message =
    connection === "offline"
      ? OFFLINE_MESSAGE
      : connection === "online"
        ? ONLINE_MESSAGE
        : null;

  return (
    <div
      className={
        message === null
          ? "connection-notice connection-notice--empty"
          : "connection-notice"
      }
      role="status"
      aria-live="polite"
      data-connection={connection}
    >
      {message && <p className="connection-notice__message">{message}</p>}
    </div>
  );
}
