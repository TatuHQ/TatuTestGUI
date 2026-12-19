import { useCallback, useEffect, useState } from "react";
import { Card, Group, SimpleGrid, Text, ThemeIcon, Title } from "@mantine/core";
import type { StorageDiagnostics } from "../api/generated/index.js";
import { apiFetch } from "../api/client.js";
import { readApiError, type ApiErrorInfo } from "../api/errors.js";
import { useAuth } from "./AuthProvider.js";
import { ErrorState, LoadingSkeleton } from "../components/StateViews.js";
import { SettingsIcon } from "../components/Icon.js";

/**
 * Read-only storage diagnostics (#236): the `GET /diagnostics` probe rendered
 * field by field for a system administrator. The model is non-sensitive by
 * contract — no path, no filesystem error, no stored content — so this panel
 * renders exactly what the API returns and adds no threshold, colour or health
 * judgement of its own. It is hidden entirely (never fetched, never rendered)
 * for an account that is not a system administrator.
 */

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

function fieldValue(
  key: keyof StorageDiagnostics,
  data: StorageDiagnostics,
): string {
  const value = data[key];
  if (value === null) return "unknown"; // `lastWriteUnix` we cannot read
  if (typeof value === "boolean") return yesNo(value);
  if (typeof value === "number") return String(value); // epoch seconds, as-is
  return value; // `storage` is the literal `'filesystem'`
}

const FIELDS: { key: keyof StorageDiagnostics; label: string }[] = [
  { key: "storage", label: "Storage backend" },
  { key: "ready", label: "Ready" },
  { key: "exists", label: "Data directory exists" },
  { key: "writable", label: "Writable" },
  { key: "lockable", label: "Lockable" },
  { key: "lockHeld", label: "Lock held" },
  { key: "lastWriteUnix", label: "Last write (epoch seconds)" },
];

export function StorageDiagnosticsPanel() {
  const { client, systemAdmin } = useAuth();
  const [data, setData] = useState<StorageDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorInfo | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // A non-administrator never triggers the probe: the panel is hidden, and
    // the request is not even made.
    if (!systemAdmin) return;

    let cancelled = false;
    setError(null);
    setLoading(true);
    apiFetch((c) => c.service.getDiagnostics())
      .then((diagnostics) => {
        if (!cancelled) {
          setData(diagnostics);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(readApiError(err, "Failed to load storage diagnostics"));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, systemAdmin, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (!systemAdmin) return null;

  return (
    <Card withBorder shadow="sm" padding="lg" radius="md">
      <Group justify="space-between" wrap="nowrap" mb="md">
        <div>
          <Title order={3}>Storage diagnostics</Title>
          <Text size="sm" c="dimmed">
            Read-only probe of the store behind the API.
          </Text>
        </div>
        <ThemeIcon variant="light" size="lg" radius="md">
          <SettingsIcon />
        </ThemeIcon>
      </Group>

      {loading ? (
        <LoadingSkeleton rows={4} columns={2} />
      ) : error ? (
        <ErrorState code={error.code} message={error.message} onRetry={retry} />
      ) : data ? (
        <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
          {FIELDS.map(({ key, label }) => (
            <dl key={key}>
              <Text size="xs" c="dimmed" component="dt">
                {label}
              </Text>
              <Text size="sm" fw={500} component="dd">
                {fieldValue(key, data)}
              </Text>
            </dl>
          ))}
        </SimpleGrid>
      ) : null}
    </Card>
  );
}
