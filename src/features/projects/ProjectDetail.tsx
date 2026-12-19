import { Button, TextInput } from "@mantine/core";
import { useEffect, useId, useState, type FormEvent } from "react";
import type {
  Project,
  ProjectUpdateRequest,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { echoedDocument } from "../../app/echo.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import { EntityForm, type EntityFormValues } from "../../app/EntityForm.js";
import { toJsonKey } from "../../app/keys.js";

type Mode = "view" | "edit" | "duplicate" | "delete";

function buildUpdateRequest(
  project: Project,
  values: EntityFormValues,
): ProjectUpdateRequest {
  const requestBody: ProjectUpdateRequest = {};
  const currentTags = project.tags ?? [];

  if (values.name !== project.name) {
    requestBody.name = values.name;
  }
  if (values.description !== (project.description ?? "")) {
    requestBody.description = values.description;
  }
  if (
    values.tags.length !== currentTags.length ||
    values.tags.some((tag, index) => tag !== currentTags[index])
  ) {
    requestBody.tags = values.tags;
  }

  return requestBody;
}

export function ProjectDetail({ projectId }: { projectId: string }) {
  const { client } = useAuth();
  const { setSelection, setSelectedProjectId, refreshProjects, announce } =
    useProjectContext();
  const fieldId = useId();
  const [project, setProject] = useState<Project | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — project and
   * reload attempt — so a retry reads as loading during render; the effect
   * needs no synchronous reset of its own.
   */
  const loadKey = `${projectId}\u0000${reloadToken}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    error: ApiErrorInfo | null;
  } | null>(null);
  const loading = loadState?.key !== loadKey;
  const error = loadState?.key === loadKey ? loadState.error : null;
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch(() => client.projects.getProject({ id: projectId }))
      .then((data) => {
        if (!cancelled) {
          setProject(data);
          setLoadState({ key: loadKey, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: loadKey,
            error: readApiError(err, "Failed to load project"),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId, reloadToken, loadKey]);

  const startAction = (next: Mode) => {
    setActionError(null);
    setMode(next);
  };

  const cancelAction = () => {
    setActionError(null);
    setMode("view");
  };

  const updateProject = async (values: EntityFormValues) => {
    if (!project) return;
    const requestBody = buildUpdateRequest(project, values);
    if (Object.keys(requestBody).length === 0) {
      setMode("view");
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.projects.updateProject({ id: projectId, requestBody }),
      );
      setMode("view");
      // The write answers with the stored document (#459): paint it and skip
      // this panel's re-read. A server without the echo answers `document`
      // absent, and the read is exactly what this did before.
      const echoed = echoedDocument<Project>(updated);
      if (echoed) {
        setProject(echoed);
      } else {
        setReloadToken((token) => token + 1);
      }
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update project"));
    } finally {
      setBusy(false);
    }
  };

  const duplicateProject = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      const trimmedId = newId.trim();
      const trimmedName = newName.trim();
      const duplicated = await apiFetch(() =>
        client.projects.duplicateProject({
          id: projectId,
          requestBody: {
            ...(trimmedId ? { newId: toJsonKey(trimmedId) } : {}),
            ...(trimmedName ? { newName: trimmedName } : {}),
          },
        }),
      );
      setMode("view");
      setNewId("");
      setNewName("");
      refreshProjects();
      announce(duplicated.message);
      setSelectedProjectId(duplicated.id);
      setSelection({ type: "project", id: duplicated.id });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate project"));
    } finally {
      setBusy(false);
    }
  };

  const deleteProject = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        client.projects.deleteProject({ id: projectId }),
      );
      setMode("view");
      refreshProjects();
      setSelectedProjectId(null);
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete project"));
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

  if (!project) return null;

  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        <h2 className="detail-panel__title">{project.name}</h2>
        <p className="detail-panel__subtitle">
          Project ID: {project.projectId}
        </p>
      </div>

      <div className="detail-actions">
        <Button size="xs" onClick={() => startAction("edit")}>
          Edit
        </Button>
        <Button
          size="xs"
          variant="subtle"
          onClick={() => startAction("duplicate")}
        >
          Duplicate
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
        <EntityForm
          submitLabel="Save changes"
          initialValues={{
            name: project.name,
            description: project.description ?? "",
            tags: project.tags ?? [],
          }}
          busy={busy}
          error={actionError}
          onSubmit={updateProject}
          onCancel={cancelAction}
        />
      ) : (
        <>
          {project.description && (
            <div className="detail-field">
              <div className="detail-field__label">Description</div>
              <div className="detail-field__value">{project.description}</div>
            </div>
          )}

          {project.tags && project.tags.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">Tags</div>
              <div className="tag-list">
                {project.tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {project.testSuites && project.testSuites.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">
                Test Suites ({project.testSuites.length})
              </div>
              <ul className="entity-list">
                {project.testSuites.map((suite) => (
                  <li key={suite.suiteId}>
                    <button
                      className="entity-list__item"
                      onClick={() =>
                        setSelection({
                          type: "suite",
                          id: suite.suiteId,
                          projectId,
                        })
                      }
                    >
                      <span className="entity-list__name">{suite.name}</span>
                      {suite.testCases && (
                        <span className="entity-list__meta">
                          {suite.testCases.length} cases
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {project.testCases && project.testCases.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">
                Test Cases ({project.testCases.length})
              </div>
              <ul className="entity-list">
                {project.testCases.map((testCase) => (
                  <li key={testCase.testCaseId}>
                    <button
                      className="entity-list__item"
                      onClick={() =>
                        setSelection({
                          type: "case",
                          id: testCase.testCaseId,
                          projectId,
                        })
                      }
                    >
                      <span className="entity-list__name">
                        {testCase.title}
                      </span>
                      {testCase.priority && (
                        <span className="entity-list__meta">
                          {testCase.priority}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {mode === "duplicate" && (
        <Dialog title="Duplicate project" onClose={cancelAction}>
          <form
            className="entity-form"
            onSubmit={duplicateProject}
            aria-label="Duplicate project form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}

            <div className="form-field">
              <TextInput
                id={`${fieldId}-new-id`}
                label="New ID (optional)"
                description="Leave blank to derive the copy's ID from the source. A new ID is one name ending in .json, such as checkout-copy.json; the suffix is added for you if you leave it off."
                value={newId}
                onChange={(event) => setNewId(event.currentTarget.value)}
              />
            </div>

            <div className="form-field">
              <TextInput
                id={`${fieldId}-new-name`}
                label="New name (optional)"
                description="Leave blank to keep the source name."
                value={newName}
                onChange={(event) => setNewName(event.currentTarget.value)}
              />
            </div>

            <div className="dialog__actions">
              <Button variant="subtle" onClick={cancelAction} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Duplicating…" : "Duplicate project"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {mode === "delete" && (
        <Dialog title="Delete project" onClose={cancelAction}>
          <p className="dialog__body">
            Delete “{project.name}” ({project.projectId})? Every test suite and
            case it holds goes with it. This cannot be undone.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button variant="subtle" onClick={cancelAction} disabled={busy}>
              Cancel
            </Button>
            <Button color="red" onClick={deleteProject} disabled={busy}>
              {busy ? "Deleting…" : "Delete project"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
