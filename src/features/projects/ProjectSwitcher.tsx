import { NativeSelect } from "@mantine/core";
import { useEffect, useState } from "react";
import type { Project } from "../../api/generated/index.js";
import { apiFetch } from "../../api/client.js";
import { readApiError, type ApiErrorInfo } from "../../api/errors.js";
import { useAuth } from "../../app/AuthProvider.js";
import { useProjectContext } from "../../app/ProjectContext.js";

/**
 * Active-project dropdown for the top bar. Selecting a project replaces the
 * current selection, so the panes below re-scope to it.
 */
export function ProjectSwitcher() {
  const { client } = useAuth();
  const {
    selectedProjectId,
    setSelectedProjectId,
    setSelection,
    projectsVersion,
  } = useProjectContext();
  const [projects, setProjects] = useState<Project[]>([]);
  /**
   * The read attempt is tagged with the invalidation version it answers, so
   * a projects change reads without the previous error; the effect needs no
   * synchronous reset of its own. The list itself stays on screen while a
   * fresh read lands, exactly as the original effect behaved.
   */
  const [loadState, setLoadState] = useState<{
    key: number;
    error: ApiErrorInfo | null;
  } | null>(null);
  const error = loadState?.key === projectsVersion ? loadState.error : null;

  useEffect(() => {
    let cancelled = false;
    apiFetch(() => client.projects.listProjects({}))
      .then(async (ids) => {
        const docs = await Promise.all(
          ids.map((id) => apiFetch(() => client.projects.getProject({ id }))),
        );
        if (!cancelled) setProjects(docs);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadState({
            key: projectsVersion,
            error: readApiError(err, "Failed to load projects"),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectsVersion]);

  const handleChange = (value: string) => {
    const id = value === "" ? null : value;
    setSelectedProjectId(id);
    setSelection(id ? { type: "project", id } : null);
  };

  return (
    <div className="topbar__project-switcher">
      <NativeSelect
        aria-label="Active project"
        value={selectedProjectId ?? ""}
        onChange={(event) => handleChange(event.currentTarget.value)}
        data={[
          { value: "", label: "Select a project…" },
          ...projects.map((project) => ({
            value: project.projectId,
            label: `${project.name} (${project.projectId})`,
          })),
        ]}
      />
      {error && (
        <span className="project-switcher__error" role="alert">
          {error.message}
        </span>
      )}
    </div>
  );
}
