import { useState, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { commands, unwrap } from "../../ipc";
import { IconButton } from "../ui/IconButton";
import { useActiveProject, useHasBeads } from "../../hooks/useProject";
import { useToast } from "../ui/useToast";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { DEFAULT_PRIORITY, PRIORITIES, priorityLabel } from "../../lib/priority";

interface QuickCreateState {
  title: string;
  priority: number;
}

export function TrayPopover() {
  const [open, setOpen] = useState(false);
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [form, setForm] = useState<QuickCreateState>({
    title: "",
    priority: DEFAULT_PRIORITY,
  });
  const [creating, setCreating] = useState(false);
  const project = useActiveProject();
  const hasBeads = useHasBeads();
  const { toast } = useToast();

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

  const createTask = async () => {
    if (!form.title.trim() || !project) return;
    setCreating(true);
    try {
      const result = await unwrap(
        commands.createTask(
          project,
          form.title.trim(),
          null,
          form.priority,
          null,
        ),
      );
      // Extract task ID from output
      const idMatch = result.output.match(/([A-Z]+-[a-z0-9]+)/);
      const taskId = idMatch?.[1] ?? "created";
      toast(`Task ${taskId} created`, { duration: 3000 });
      setForm({ title: "", priority: DEFAULT_PRIORITY });
    } catch (e) {
      toast(`Failed to create task: ${e}`);
    } finally {
      setCreating(false);
    }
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
        <input
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          onKeyDown={(e) => e.key === "Enter" && createTask()}
          placeholder="Quick create task…"
          className="w-full bg-(--color-surface-hi) border border-(--color-border-control) rounded-lg px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) outline-none focus:border-(--color-accent-text) mb-2"
        />
        <div className="flex items-center gap-2">
          <select
            value={form.priority}
            onChange={(e) =>
              setForm((f) => ({ ...f, priority: Number(e.target.value) }))
            }
            className="bg-(--color-surface-hi) border border-(--color-border-control) rounded-md px-2 py-1 text-xs text-(--color-fg-muted) outline-none"
          >
            {PRIORITIES.map(({ value }) => (
              <option key={value} value={value}>{priorityLabel(value)}</option>
            ))}
          </select>
          <Button
            variant="primary"
            size="sm"
            onClick={createTask}
            disabled={creating || !form.title.trim()}
            className="flex-1"
          >
            {creating ? "…" : "Create"}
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
