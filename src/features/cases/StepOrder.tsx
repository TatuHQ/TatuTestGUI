import { useRef, type DragEvent } from "react";
import type { TestStep } from "../../api/generated/index.js";

export function useStepOrder(
  steps: TestStep[],
  disabled: boolean,
  save: (next: TestStep[]) => void,
) {
  const dragging = useRef<number | null>(null);

  function move(from: number, to: number) {
    const step = steps[from];
    if (disabled || !step || !steps[to] || from === to) return;
    const next = steps.slice();
    next.splice(from, 1);
    next.splice(to, 0, step);
    save(next);
  }

  function target(index: number) {
    return {
      onDragOver(event: DragEvent<HTMLLIElement>) {
        if (!disabled && dragging.current !== null) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      },
      onDrop(event: DragEvent<HTMLLIElement>) {
        const from = dragging.current;
        if (from === null) return;
        event.preventDefault();
        dragging.current = null;
        move(from, index);
      },
    };
  }

  function controls(index: number) {
    const step = steps[index];
    if (!step) return null;
    return (
      <>
        <span
          className="steps-list__handle"
          draggable={!disabled && steps.length > 1}
          aria-hidden="true"
          title="Drag this step onto another row to reorder"
          onDragStart={(event) => {
            dragging.current = index;
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(
              "application/x-tatu-step",
              String(index),
            );
          }}
          onDragEnd={() => {
            dragging.current = null;
          }}
        >
          ⠿
        </span>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label={`Duplicate step ${index + 1}`}
          disabled={disabled || !step.action.trim()}
          title="Copy the action and expected result without attachments"
          onClick={() => {
            const copy: TestStep = { action: step.action };
            if (step.expectedResult !== undefined)
              copy.expectedResult = step.expectedResult;
            const next = steps.slice();
            next.splice(index + 1, 0, copy);
            save(next);
          }}
        >
          Duplicate
        </button>
      </>
    );
  }

  return { move, target, controls };
}
