import { Button } from "@mantine/core";
import { useEffect, useState } from "react";
import type { TestConfiguration } from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { echoedDocument } from "../../app/echo.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { Dialog } from "../../app/Dialog.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import {
  ConfigurationForm,
  type ConfigurationFormValues,
} from "./ConfigurationForm.js";
import { buildConfigurationUpdateRequest } from "./configurationRequests.js";

type Mode = "view" | "edit" | "delete";

export function ConfigurationDetail({
  configId,
  projectId,
}: {
  configId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const [config, setConfig] = useState<TestConfiguration | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — configuration
   * and reload attempt — so a retry or a fresh read reads as loading during
   * render; the effect needs no synchronous reset of its own.
   */
  const loadKey = `${configId}\u0000${reloadToken}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;

  useEffect(() => {
    let cancelled = false;
    apiFetch(() => client.configurations.getConfiguration({ id: configId }))
      .then((data) => {
        if (cancelled) return;
        setConfig(data);
        setLoadState({ key: loadKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: loadKey,
          error: readApiError(err, "Failed to load configuration"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, configId, reloadToken, loadKey]);

  const startAction = (next: Mode) => {
    setActionError(null);
    setMode(next);
  };

  const cancelAction = () => {
    setActionError(null);
    setMode("view");
  };

  const updateConfiguration = async (values: ConfigurationFormValues) => {
    if (!config) return;
    const requestBody = buildConfigurationUpdateRequest(config, values);
    if (Object.keys(requestBody).length === 0) {
      setMode("view");
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.configurations.updateConfiguration({
          id: configId,
          requestBody,
        }),
      );
      setMode("view");
      const echoed = echoedDocument<TestConfiguration>(updated);
      if (echoed) {
        setConfig(echoed);
      } else {
        setReloadToken((token) => token + 1);
      }
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update configuration"));
    } finally {
      setBusy(false);
    }
  };

  const deleteConfiguration = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = projectId
        ? await apiFetch(() =>
            client.projects.removeProjectConfiguration({
              id: projectId,
              configId,
            }),
          )
        : await apiFetch(() =>
            client.configurations.deleteConfiguration({ id: configId }),
          );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete configuration"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingSkeleton rows={4} columns={1} />;
  }

  if (error) {
    return <ApiErrorNotice error={error} />;
  }

  if (!config) return null;

  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        <h2 className="detail-panel__title">{config.name}</h2>
        <p className="detail-panel__subtitle">Config ID: {configId}</p>
        {config.configId && config.configId !== configId && (
          <p className="detail-panel__subtitle">
            The stored document carries the identifier “{config.configId}”,
            which this deployment does not resolve. The key above is what
            addresses the configuration.
          </p>
        )}
      </div>

      <div className="detail-actions">
        <Button size="xs" onClick={() => startAction("edit")}>
          Edit
        </Button>
        <Button
          size="xs"
          color="red"
          variant="subtle"
          onClick={() => startAction("delete")}
        >
          Delete
        </Button>
      </div>

      {mode === "edit" ? (
        <ConfigurationForm
          submitLabel="Save changes"
          initialValues={{
            name: config.name,
            browser: config.browser ?? "",
            os: config.os ?? "",
            device: config.device ?? "",
            resolution: config.resolution ?? "",
          }}
          busy={busy}
          error={actionError}
          onSubmit={updateConfiguration}
          onCancel={cancelAction}
        />
      ) : (
        <>
          {config.browser && (
            <div className="detail-field">
              <div className="detail-field__label">Browser</div>
              <div className="detail-field__value">{config.browser}</div>
            </div>
          )}

          {config.os && (
            <div className="detail-field">
              <div className="detail-field__label">Operating System</div>
              <div className="detail-field__value">{config.os}</div>
            </div>
          )}

          {config.device && (
            <div className="detail-field">
              <div className="detail-field__label">Device</div>
              <div className="detail-field__value">{config.device}</div>
            </div>
          )}

          {config.resolution && (
            <div className="detail-field">
              <div className="detail-field__label">Resolution</div>
              <div className="detail-field__value">{config.resolution}</div>
            </div>
          )}
        </>
      )}

      {mode === "delete" && (
        <Dialog title="Delete configuration" onClose={cancelAction}>
          <p className="dialog__body">
            Delete “{config.name}” ({configId})? The runs that link it keep the
            copy they stored. This cannot be undone.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button variant="subtle" onClick={cancelAction} disabled={busy}>
              Cancel
            </Button>
            <Button color="red" onClick={deleteConfiguration} disabled={busy}>
              {busy ? "Deleting…" : "Delete configuration"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
