import { Button, TextInput } from "@mantine/core";
import { useEffect, useId, useState, type FormEvent } from "react";
import type {
  TestSuite,
  TestSuiteUpdateRequest,
} from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { ApiErrorNotice } from "../../app/ApiErrorNotice.js";
import { LoadingSkeleton } from "../../components/StateViews.js";
import { useProjectContext } from "../../app/ProjectContext.js";
import { Dialog } from "../../app/Dialog.js";
import { EntityForm, type EntityFormValues } from "../../app/EntityForm.js";
import { isJsonKeyName, toJsonKey } from "../../app/keys.js";

type Mode = "view" | "edit" | "duplicate" | "delete";

/**
 * Only the fields the user changed: the API replaces the fields the body
 * carries and keeps every field it does not, so leaving one out keeps it.
 *
 * `suiteId` is never one of them. The API writes a body `suiteId` into the
 * document without moving the suite, so an edit would leave the resource
 * answering under its old identifier with a different one stored inside.
 */
function buildUpdateRequest(
  suite: TestSuite,
  values: EntityFormValues,
): TestSuiteUpdateRequest {
  const requestBody: TestSuiteUpdateRequest = {};
  const currentTags = suite.tags ?? [];

  if (values.name !== suite.name) {
    requestBody.name = values.name;
  }
  if (values.description !== (suite.description ?? "")) {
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

export function SuiteDetail({
  suiteId,
  projectId,
}: {
  suiteId: string;
  projectId?: string;
}) {
  const { client } = useAuth();
  const { setSelection, refreshProjects, announce } = useProjectContext();
  const fieldId = useId();
  const [suite, setSuite] = useState<TestSuite | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiErrorInfo | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  /**
   * The read attempt is tagged with the question it answers — suite and
   * reload attempt — so a reload reads as loading during render; the effect
   * needs no synchronous reset of its own.
   */
  const loadKey = `${suiteId}\u0000${reloadToken}`;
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
    apiFetch(() => client.testSuites.getTestSuite({ id: suiteId }))
      .then((data) => {
        if (cancelled) return;
        setSuite(data);
        setLoadState({ key: loadKey, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          key: loadKey,
          error: readApiError(err, "Failed to load suite"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [client, suiteId, reloadToken, loadKey]);

  const startAction = (next: Mode) => {
    setActionError(null);
    setMode(next);
  };

  const cancelAction = () => {
    setActionError(null);
    setMode("view");
  };

  const updateSuite = async (values: EntityFormValues) => {
    if (!suite) return;
    const requestBody = buildUpdateRequest(suite, values);
    if (Object.keys(requestBody).length === 0) {
      setMode("view");
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      const updated = await apiFetch(() =>
        client.testSuites.updateTestSuite({ id: suiteId, requestBody }),
      );
      setMode("view");
      setReloadToken((token) => token + 1);
      refreshProjects();
      announce(updated.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to update suite"));
    } finally {
      setBusy(false);
    }
  };

  const trimmedNewId = newId.trim();
  const trimmedNewName = newName.trim();
  // A typed ID is completed with `.json` rather than forwarded as it stands, so
  // the friendly path cannot send the API a key it always refuses. Only the one
  // thing the contract states is refused here; every other refusal still reads
  // from the API's own envelope.
  const newIdError =
    trimmedNewId === "" || isJsonKeyName(trimmedNewId)
      ? null
      : `This ID would be “${toJsonKey(trimmedNewId)}”, which is not a single path component. An ID cannot contain “/”.`;

  const duplicateSuite = async (event: FormEvent) => {
    event.preventDefault();
    // The submit button is disabled while the ID cannot work, but a form can be
    // submitted without it.
    if (newIdError !== null) return;
    setBusy(true);
    setActionError(null);
    try {
      const duplicated = await apiFetch(() =>
        client.testSuites.duplicateTestSuite({
          id: suiteId,
          requestBody: {
            ...(trimmedNewId ? { newId: toJsonKey(trimmedNewId) } : {}),
            ...(trimmedNewName ? { newName: trimmedNewName } : {}),
          },
        }),
      );
      setMode("view");
      setNewId("");
      setNewName("");
      refreshProjects();
      announce(duplicated.message);
      setSelection({ type: "suite", id: duplicated.id, projectId });
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to duplicate suite"));
    } finally {
      setBusy(false);
    }
  };

  const deleteSuite = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const deleted = await apiFetch(() =>
        client.testSuites.deleteTestSuite({ id: suiteId }),
      );
      setMode("view");
      refreshProjects();
      setSelection(null);
      announce(deleted.message);
    } catch (err: unknown) {
      setActionError(readApiError(err, "Failed to delete suite"));
    } finally {
      setBusy(false);
    }
  };

  /**
   * #273 (F-02): the suite export describes the SUITE — its document plus the
   * ordered list of the cases it holds, by identifier — and is named after
   * the suite, never the project. It is a different thing from the case-row
   * export in CaseList, which stays a dump of case documents.
   */
  const exportSuite = () => {
    if (!suite) return;
    const cases = suite.testCases ?? [];
    const fileName = `${suite.suiteId}-suite.json`;
    const payload = {
      suiteId: suite.suiteId,
      name: suite.name,
      ...(suite.description !== undefined
        ? { description: suite.description }
        : {}),
      ...(suite.tags !== undefined ? { tags: suite.tags } : {}),
      testCases: cases.map((testCase) => ({
        testCaseId: testCase.testCaseId,
        title: testCase.title,
      })),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    announce(
      `Exported suite “${suite.name}” (${cases.length} ${
        cases.length === 1 ? "case" : "cases"
      }) as ${fileName}`,
    );
  };

  if (loading) {
    return <LoadingSkeleton rows={4} columns={1} />;
  }

  if (error) {
    return <ApiErrorNotice error={error} />;
  }

  if (!suite) return null;

  return (
    <div className="detail-panel">
      <div className="detail-panel__header">
        <h2 className="detail-panel__title">{suite.name}</h2>
        <p className="detail-panel__subtitle">Suite ID: {suite.suiteId}</p>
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
        <Button size="xs" variant="subtle" onClick={exportSuite}>
          Export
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
            name: suite.name,
            description: suite.description ?? "",
            tags: suite.tags ?? [],
          }}
          busy={busy}
          error={actionError}
          onSubmit={updateSuite}
          onCancel={cancelAction}
        />
      ) : (
        <>
          {suite.description && (
            <div className="detail-field">
              <div className="detail-field__label">Description</div>
              <div className="detail-field__value">{suite.description}</div>
            </div>
          )}

          {suite.tags && suite.tags.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">Tags</div>
              <div className="tag-list">
                {suite.tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {suite.testCases && suite.testCases.length > 0 && (
            <div className="detail-field">
              <div className="detail-field__label">
                Test Cases ({suite.testCases.length})
              </div>
              <ul className="entity-list">
                {suite.testCases.map((tc) => (
                  <li key={tc.testCaseId}>
                    <button
                      className="entity-list__item"
                      onClick={() =>
                        setSelection({
                          type: "case",
                          id: tc.testCaseId,
                          projectId,
                        })
                      }
                    >
                      <span className="entity-list__name">{tc.title}</span>
                      {tc.priority && (
                        <span className="entity-list__meta">{tc.priority}</span>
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
        <Dialog title="Duplicate suite" onClose={cancelAction}>
          <form
            className="entity-form"
            onSubmit={duplicateSuite}
            aria-label="Duplicate suite form"
          >
            {actionError && <ApiErrorNotice error={actionError} />}

            <div className="form-field">
              <TextInput
                id={`${fieldId}-new-id`}
                label="New ID (optional)"
                description={
                  newIdError === null
                    ? "Leave blank to derive the copy's ID from the source. A new ID is one name ending in .json, such as checkout-flow.json; the suffix is added for you if you leave it off."
                    : undefined
                }
                error={
                  newIdError === null ? undefined : (
                    <span role="alert">{newIdError}</span>
                  )
                }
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
              <Button type="submit" disabled={busy || newIdError !== null}>
                {busy ? "Duplicating…" : "Duplicate suite"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {mode === "delete" && (
        <Dialog title="Delete suite" onClose={cancelAction}>
          <p className="dialog__body">
            Delete “{suite.name}” ({suite.suiteId})? The cases it holds go with
            it. This cannot be undone.
          </p>

          {actionError && <ApiErrorNotice error={actionError} />}

          <div className="dialog__actions">
            <Button variant="subtle" onClick={cancelAction} disabled={busy}>
              Cancel
            </Button>
            <Button color="red" onClick={deleteSuite} disabled={busy}>
              {busy ? "Deleting…" : "Delete suite"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
