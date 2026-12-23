import { useState, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { useQueryClient } from "@tanstack/react-query";
import { commands } from "../../ipc";
import { invalidateProjectData } from "../../hooks/projectInvalidation";
import { contextLabels, describeSaveProblem, useIssueForm } from "../../hooks/useIssueForm";
import { EMPTY_DRAFT } from "../../stores/newIssue";
import { TextInput } from "../ui/Field";
import { IconButton } from "../ui/IconButton";
import { useActiveProject, useHasBeads, useWorkspaceContext } from "../../hooks/useProject";
import { useToast } from "../ui/useToast";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { DEFAULT_PRIORITY, PRIORITIES, priorityLabel } from "../../lib/priority";

export function TrayPopover() {
  const [open, setOpen] = useState(false);
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState(DEFAULT_PRIORITY);
  const client = useQueryClient();
  const project = useActiveProject();
  const hasBeads = useHasBeads();
  const { toast } = useToast();

  const form = useIssueForm(hasBeads ? project : null, {
    ...EMPTY_DRAFT, title, priority, labels: contextLabels(useWorkspaceContext()),
  });

  // Listen for tray open event from Rust
  useEffect(() => {
    const unlisten = listen("tray_open_popover", () => setOpen((o) => !o));
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  // Task count shown when available; get_open_task_count not yet implemented
  useEffect(() => {
    if (!open || !project) return;
    setOpenCount(null);
  }, [open, project]);

  const create = async () => {
    if (!project) return;
    const id = await form.submit();
    if (id === null) return;
    toast(`Created ${id}`);
    setTitle("");
    setPriority(DEFAULT_PRIORITY);
    form.reset();
    void invalidateProjectData(client, project);
  };

  if (!open) return null;

  return (
    <div className="fixed bottom-16 right-4 z-50 w-72 bg-(--color-surface) border border-(--color-border-strong) rounded-lg shadow-2xl p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold text-(--color-fg)">BeadSpec</span>
        <IconButton
          label="Close"
          onClick={() => setOpen(false)}
          className="text-(--color-fg-subtle) hover:text-(--color-fg-muted) text-xs"
        >
          <Icon name="X" size="sm" />
        </IconButton>
      </div>

      {openCount !== null && (
        <div className="mb-3 text-sm text-(--color-fg-muted)">
          <span className="text-(--color-fg) font-semibold">{openCount}</span> open
          tasks
        </div>
      )}

      {/* Quick create */}
      {!hasBeads ? (
        <p className="mb-3 text-sm text-(--color-fg-muted)">This project has no Beads, so tasks cannot be added.</p>
      ) : <div className="mb-3">
        <TextInput
          value={title}
          invalid={form.titleError !== null}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void create();
          }}
          placeholder="Quick create task…"
          aria-label="Title"
          className="mb-2"
        />
        {(form.titleError || form.failure) && (
          <p role="alert" className="mb-2 text-xs break-words text-(--color-danger-fg)">
            {form.titleError ?? (form.failure && describeSaveProblem(form.failure))}
          </p>
        )}
        <div className="flex items-center gap-2">
          <select
            value={priority}
            aria-label="Priority"
            onChange={(e) => setPriority(Number(e.target.value))}
            className="bg-(--color-surface-hi) border border-(--color-border-control) rounded-md px-2 py-1 text-xs text-(--color-fg-muted) outline-none"
          >
            {PRIORITIES.map(({ value }) => (
              <option key={value} value={value}>{priorityLabel(value)}</option>
            ))}
          </select>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void create()}
            loading={form.saving}
            className="flex-1"
          >
            Create
          </Button>
        </div>
      </div>}

      <Button
        variant="link"
        size="xs"
        onClick={() => {
          commands.focusMainWindow();
          setOpen(false);
        }}
        className="h-auto w-full py-1 text-(--color-accent-text)"
      >
        Open BeadSpec →
      </Button>
    </div>
  );
}
