import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { claimTask, commands, unwrap } from "../../ipc";
import type { TaskDetail, GitRefs } from "../../bindings";
import { useIssueChanges } from "../../hooks/useIssueChanges";
import { useActiveProject } from "../../hooks/useProject";
import { useOpenIssueNews } from "../../hooks/useUnseen";
import { issueNewsSentence } from "../../lib/unseen";
import { NewsNote } from "../unseen/News";
import { statusChange } from "../../lib/actions/issueActions";
import { useWorkspaceStore, type IssueTab as TabId } from "../../stores/workspace";
import { ISSUE_TABS, shownTabs, tabKey } from "../../lib/tabs";
import { HiddenTabNote, useTabMenu } from "../layout/useTabMenu";
import { DetailPanelSkeleton } from "../ui/Skeleton";
import { InlineTitle } from "./InlineTitle";
import { StatusDropdown } from "./StatusDropdown";
import { PrioritySelector } from "./PrioritySelector";
import { AssigneePicker } from "./AssigneePicker";
import { LabelManager } from "./LabelManager";
import { OutsideFilterIndicator } from "./OutsideFilterIndicator";
import { onDemand } from "../onDemand";
import { IssueBody } from "./IssueBody";
import { CommentsSection } from "./CommentsSection";
import { ActivityTimeline } from "./ActivityTimeline";
import { BreadcrumbBar } from "./BreadcrumbBar";
import { invalidateProjectData } from "../../hooks/projectInvalidation";
import { ErrorBoundary } from "../ErrorBoundary";
import { useRufloAvailable } from "../memory-browser/useRufloAvailable";
import { RufloMemoryPanel } from "./RufloMemoryPanel";
import { OpenSpecPanel } from "./OpenSpecPanel";
import { HumanQueueToggle } from "./HumanQueueToggle";
import { ImpactPanel } from "./ImpactPanel";
import { CodeChanges } from "../code-changes/CodeChanges";
import { MismatchChips } from "./MismatchChips";
import { OpenInMenu } from "../agent-environments/OpenInMenu";
import { OutsideIssueCard } from "../trackers/OutsideIssueCard";
import { RelatedSessions } from "../past-sessions/RelatedSessions";
import { ReviewsSection } from "../reviews/ReviewsSection";
import { useFeatureFlag } from "../../contexts/SettingsContext";
import { useAppStateValue, useSetAppState } from "../../contexts/HashStateContext";
import { useProjectIntegrations } from "../../hooks/useProjectIntegrations";
import { isWebCompanionBrowser } from "../../lib/ipcTransport";
import { useWebEditor } from "../../hooks/useWebEditor";
import { useIsViewOnly } from "../../hooks/useProjectPermission";
import { viewOnlyExplanation } from "../../lib/projectGovernance";
import { useModuleSettingsStore } from "../../stores/moduleSettings";
import { useTasksValue } from "../../hooks/useTasks";
import { useIssueCosts } from "../../hooks/useWorkCosts";
import { formatWorkCostBadge, formatWorkCostDetail } from "../../lib/workCosts";
import { findScopeChangeChild } from "../../lib/findScopeChangeChild";
import { errorMessage } from "../../lib/errorMessage";
import { formatIssueReference } from "../../lib/usability/helpers";
import { useCopyFeedback } from "../../lib/usability/useCopyFeedback";
import { Button } from "../ui/Button";
import { ActionMenu } from "../actions/ActionMenu";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Tabs } from "../ui/Tabs";
import { useToast } from "../../stores/toasts";

const DependencyGraphTab = onDemand(async () => (await import("./DependencyGraphTab")).DependencyGraphTab);

interface TaskDetailPanelProps {
  taskId: string;
  paneId: string;
}

export function TaskDetailPanel({ taskId, paneId }: TaskDetailPanelProps) {
  const project = useActiveProject();
  const setInnerSubTab = useWorkspaceStore(state => state.setInnerSubTab);
  const impactSymbol = useAppStateValue(state => state.impactSymbol);
  const setState = useSetAppState();
  const hidden = useModuleSettingsStore((s) => s.hidden);
  const { tabProps, menu: tabMenu } = useTabMenu();
  const integrations = useProjectIntegrations(project);
  const desktop = !isWebCompanionBrowser();
  const enableGitCodeViews = desktop && integrations.git;
  const enableGitnexus = desktop && integrations.gitnexus;
  const editor = useWebEditor(project);
  const isViewOnly = useIsViewOnly(project) && !editor;

  // Per-tab inner sub-tab state (task 6.2): keyed by paneId:taskId.
  const storedTab = useWorkspaceStore(state => state.innerSubTab[`${paneId}:${taskId}`]) ?? "details";
  const activeTab: TabId =
    (!enableGitCodeViews && storedTab === "code") || (!enableGitnexus && storedTab === "impact")
      ? "details"
      : storedTab;
  function setActiveTab(tab: TabId) {
    // Impact takes the name when it searches. While it cannot, the name must not call the user back.
    if (impactSymbol) setState({ impactSymbol: undefined });
    setInnerSubTab(paneId, taskId, tab);
  }

  useEffect(() => {
    if (!enableGitnexus && storedTab === "impact") {
      setInnerSubTab(paneId, taskId, "details");
    } else if (enableGitnexus && impactSymbol && activeTab !== "impact") {
      setInnerSubTab(paneId, taskId, "impact");
    }
  }, [activeTab, enableGitnexus, paneId, setInnerSubTab, impactSymbol, storedTab, taskId]);

  const {
    data: task,
    isLoading,
    error,
    refetch,
  } = useQuery<TaskDetail>({
    queryKey: ["task", project, taskId],
    queryFn: () => unwrap(commands.getTask(project!, taskId!)),
    enabled: !!project && !!taskId,
    staleTime: 30_000,
  });

  const { copiedKey, copy: copyReference } = useCopyFeedback();
  const scopeChangeChild = useTasksValue(tasks => {
    const child = task && findScopeChangeChild(task, tasks, [...task.dependencies, ...task.dependents]);
    return child ? { id: child.id, title: child.title } : null;
  });

  const { available: rufloAvailable } = useRufloAvailable();
  const costByIssue = useIssueCosts(project);
  const issueCost = costByIssue.get(taskId);
  const news = useOpenIssueNews(taskId);

  // Git refs — pre-fetched so the branch badge shows before activity tab is opened
  const { data: gitRefsData, isLoading: gitRefsLoading } = useQuery<GitRefs>({
    queryKey: ["gitRefs", project, taskId],
    queryFn: () => unwrap(commands.getGitRefsForIssue(project!, taskId!)),
    enabled: enableGitCodeViews && !!project && !!taskId,
    staleTime: 60_000,
  });

  if (!project || isLoading) return <DetailPanelSkeleton />;

  if (error || !task) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 p-4 text-center">
        <div className="text-(--color-danger-fg) text-sm">
          {error ? `Failed to load task: ${errorMessage(error)}` : "Task not found."}
        </div>
        <Button variant="secondary" size="sm" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const links = task.dependencies.length + task.dependents.length;
  const tabs = shownTabs(
    "issue",
    ISSUE_TABS.filter(({ id }) => (id !== "code" || enableGitCodeViews) && (id !== "impact" || enableGitnexus)),
    hidden,
    activeTab,
  );

  return (
    <div data-issue-detail={taskId} className="h-full flex flex-col overflow-hidden">
      <BreadcrumbBar taskId={taskId} />
      {/* Header */}
      <div className="flex-shrink-0 px-(--space-page-x) py-(--space-page-y) border-b border-(--color-border)">
        <div className="flex flex-wrap items-start justify-between gap-x-(--space-inline) gap-y-1 mb-2">
          <InlineTitle key={`${project}:${task.id}`} task={task} project={project ?? ""} />
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-(--space-inline) mt-1">
            {/* Branch badge — shown when Git/code views are enabled and a branch references this task */}
            {enableGitCodeViews &&
              !gitRefsLoading &&
              gitRefsData &&
              gitRefsData.branches.length > 0 && (
                <span
                  className="inline-flex min-w-0 max-w-full items-center gap-1 px-2 py-0.5 rounded-sm text-2xs font-mono bg-(--color-surface-hi) text-(--color-fg-muted)"
                  title={gitRefsData.branches.join(", ")}
                >
                  <Icon name="GitBranch" size="sm" />
                  <span className="truncate">{gitRefsData.branches[0]}</span>
                  {gitRefsData.branches.length > 1 && (
                    <span className="text-(--color-fg-subtle)">
                      +{gitRefsData.branches.length - 1}
                    </span>
                  )}
                </span>
              )}
            <span className="text-2xs text-(--color-fg-subtle) font-mono select-all">
              {task.id}
            </span>
            <IconButton
              size="sm"
              label={copiedKey === "issue-ref" ? "Copied issue reference" : "Copy issue reference (Shift+click for Markdown)"}
              onClick={(event) => {
                const style = event.shiftKey ? "markdown" : "plain";
                void copyReference("issue-ref", formatIssueReference(task.id, task.title, style));
              }}
            >
              <Icon name={copiedKey === "issue-ref" ? "Check" : "Copy"} size="sm" />
            </IconButton>
            <OpenInMenu issue={task} project={project ?? ""} />
            <TaskHeaderActions task={task} project={project ?? ""} />
          </div>
        </div>

        {news && <NewsNote className="mt-1">{issueNewsSentence(news, task.status)}</NewsNote>}

        {enableGitCodeViews && <MismatchChips labels={task.labels ?? []} />}

        {/* Compact metadata strip: status · priority · assignee · type */}
        <div data-tour="issue-facts" className="flex items-center gap-(--space-inline) flex-wrap mt-3">
          <StatusDropdown task={task} project={project ?? ""} />
          <span aria-hidden="true" className="text-(--color-fg-subtle) text-xs">·</span>
          <PrioritySelector task={task} project={project ?? ""} />
          <span aria-hidden="true" className="text-(--color-fg-subtle) text-xs">·</span>
          <AssigneePicker task={task} project={project ?? ""} />
          {task.task_type && (
            <>
              <span aria-hidden="true" className="text-(--color-fg-subtle) text-xs">·</span>
              <span className="text-xs text-(--color-fg-subtle) capitalize">
                {task.task_type}
              </span>
            </>
          )}
          <HumanQueueToggle task={task} project={project ?? ""} />
          {issueCost && (
            <>
              <span aria-hidden="true" className="text-(--color-fg-subtle) text-xs">·</span>
              <span
                data-testid="issue-cost-badge"
                title={formatWorkCostDetail(issueCost)}
                className="inline-flex items-center gap-1 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-2 py-0.5 font-mono text-xs text-(--color-fg-muted) tabular-nums"
              >
                <Icon name="Gauge" size="sm" className="text-(--color-fg-subtle)" />
                <span>{formatWorkCostBadge(issueCost)}</span>
              </span>
            </>
          )}
        </div>

        {/* Label chips with inline management */}
        <div className="mt-2">
          <LabelManager task={task} project={project ?? ""} />
        </div>

        {isViewOnly && (
          <p
            role="status"
            data-testid="issue-view-only-notice"
            className="mt-(--space-inline) flex items-center gap-(--space-inline) rounded-md border border-(--color-border) bg-(--color-surface) px-(--space-inline) py-(--space-tight) text-xs text-(--color-fg-muted)"
          >
            <Icon name="Eye" size="sm" className="shrink-0" />
            <span>{viewOnlyExplanation()}</span>
          </p>
        )}
      </div>

      <OutsideFilterIndicator visible={false} />

      {/* Tabs */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as TabId)}
        className="flex flex-1 min-h-0 flex-col"
      >
        {/* Half a window has room for all tabs only when they stand close together. */}
        <div className="@container flex-shrink-0">
          <Tabs.List className="flex-wrap gap-x-2 gap-y-0 px-2 @regular:gap-x-6 @regular:px-(--space-page-x)">
            {tabs.map((tab) => (
              <Tabs.Trigger key={tab.id} value={tab.id} data-tour="issue-tab" data-tour-item={tab.id} className="px-0.5 py-2 text-2xs @compact:text-xs @regular:px-1 @regular:py-3 @regular:text-sm" {...tabProps(tabKey("issue", tab.id), tab.label, tab.id === "details")}>
                {tab.id === "dependencies" ? `${tab.label} (${links})` : tab.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </div>
        {tabMenu}
        <HiddenTabNote tab={tabKey("issue", activeTab)} />

        {/* Tab content */}
        <Tabs.Content value="details" className="flex-1 min-h-0 overflow-y-auto">
          <ErrorBoundary key="details">
            <DetailsTab
              task={task}
              project={project ?? ""}
              enableGitnexus={enableGitnexus}
              rufloAvailable={rufloAvailable}
              paneId={paneId}
              scopeChangeChild={scopeChangeChild}
            />
          </ErrorBoundary>
        </Tabs.Content>

        <Tabs.Content value="dependencies" className="flex-1 min-h-0 overflow-hidden">
          <ErrorBoundary key="dependencies">
            <DependencyGraphTab
              key={task.id}
              task={task}
              project={project ?? ""}
            />
          </ErrorBoundary>
        </Tabs.Content>

        <Tabs.Content value="activity" className="flex-1 min-h-0 overflow-y-auto">
          <ErrorBoundary key="activity">
            <div className="px-(--space-page-x) py-(--space-page-y) flex flex-col gap-(--space-section)">
              <ActivityTimeline
                taskId={task.id}
                project={project ?? ""}
                activeTab="activity"
              />
              {rufloAvailable && <ReviewsSection project={project ?? ""} labels={task.labels ?? []} />}
            </div>
          </ErrorBoundary>
        </Tabs.Content>

        {enableGitCodeViews && (
          <Tabs.Content value="code" className="flex-1 min-h-0">
            <ErrorBoundary key="code">
              <CodeChanges key={`${project}:${task.id}`} project={project ?? ""} subject={{ kind: "issue", id: task.id }} />
            </ErrorBoundary>
          </Tabs.Content>
        )}

        {enableGitnexus && (
          <Tabs.Content value="impact" className="flex-1 min-h-0 overflow-y-auto">
            <ErrorBoundary key="impact">
              <ImpactPanel task={task} project={project ?? ""} />
            </ErrorBoundary>
          </Tabs.Content>
        )}
      </Tabs.Root>
    </div>
  );
}

function TaskHeaderActions({ task, project }: { task: TaskDetail; project: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { apply } = useIssueChanges();
  const isViewOnly = useIsViewOnly(project);
  const editor = useWebEditor(project);
  const [menuOpen, setMenuOpen] = useState(false);
  const taskKey = ["task", project, task.id] as const;

  const rollback = (previous: TaskDetail | undefined) => {
    if (previous) queryClient.setQueryData(taskKey, previous);
  };

  const invalidateTask = () => invalidateProjectData(queryClient, project);

  const claim = useMutation({
    mutationFn: () => claimTask(project, task.id),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: taskKey });
      const previous = queryClient.getQueryData<TaskDetail>(taskKey);
      queryClient.setQueryData<TaskDetail>(taskKey, (old) =>
        old ? { ...old, status: 'in_progress' } : old,
      );
      return { previous };
    },
    onError: (error, _variables, context) => {
      rollback(context?.previous);
      toast(`Claim failed: ${errorMessage(error, "Could not claim task.")}`);
    },
    onSettled: invalidateTask,
  });

  const menu = (
    <ActionMenu
      open={menuOpen}
      onOpenChange={setMenuOpen}
      issues={[task]}
      without={["issue.open"]}
      align="end"
      trigger={
        <IconButton size="sm" label="More actions">
          <Icon name="Ellipsis" size="sm" />
        </IconButton>
      }
    />
  );

  if (!project) return null;
  if (task.status === "closed") return menu;

  return (
    <>
      {task.status === "open" && !task.assignee && (
        <Button
          variant="primary"
          size="xs"
          data-tour="issue-claim"
          onClick={() => claim.mutate()}
          disabled={claim.isPending || isViewOnly}
          title={isViewOnly ? viewOnlyExplanation() : undefined}
        >
          Claim
        </Button>
      )}
      <Button
        variant="secondary"
        size="xs"
        data-tour="issue-close"
        disabled={isViewOnly && !editor}
        title={isViewOnly && !editor ? viewOnlyExplanation() : undefined}
        onClick={() => void apply(project, [task], statusChange("closed"))}
      >
        Close
      </Button>
      {menu}
    </>
  );
}

function DetailsTab({
  task,
  project,
  enableGitnexus,
  rufloAvailable,
  paneId,
  scopeChangeChild,
}: {
  task: TaskDetail;
  project: string;
  enableGitnexus: boolean;
  rufloAvailable: boolean;
  paneId: string;
  scopeChangeChild: { id: string; title: string } | null;
}) {
  const openspecEnabled = useFeatureFlag("openspec");
  const setInnerSubTab = useWorkspaceStore(s => s.setInnerSubTab);
  const setState = useSetAppState();

  // Extract openspec:<change-name> label (case-insensitive prefix check)
  const openspecChangeName: string | null = (() => {
    const label = (task.labels ?? []).find((l) =>
      l.toLowerCase().startsWith("openspec:"),
    );
    if (!label) return null;
    const idx = label.indexOf(":");
    return label.slice(idx + 1) || null;
  })();

  return (
    <div className="flex flex-col divide-y divide-(--color-border)">
      <OutsideIssueCard taskId={task.id} />

      <IssueBody
        key={`${project}:${task.id}`}
        task={task}
        project={project}
        onShowLinks={() => setInnerSubTab(paneId, task.id, "dependencies")}
        onOpenImpact={enableGitnexus ? (symbol) => {
          setInnerSubTab(paneId, task.id, "impact")
          setState({ impactSymbol: symbol })
        } : undefined}
      />

      {/* OpenSpec panel — shown for openspec:* labelled tasks when OpenSpec feature is enabled */}
      {openspecEnabled && openspecChangeName && (
        <OpenSpecPanel
          changeName={openspecChangeName}
          containerMode="section"
          projectRoot={project}
          taskTitle={task.title}
          taskStatus={task.status}
          taskLabels={task.labels ?? []}
          taskNotes={task.description}
          scopeChangeChild={scopeChangeChild}
          paneId={paneId}
          taskId={task.id}
        />
      )}

      {rufloAvailable && (
        <RufloMemoryPanel
          key={task.id}
          taskId={task.id}
          title={task.title}
          labels={task.labels ?? []}
        />
      )}

      <RelatedSessions key={`sessions:${task.id}`} project={project} name={task.id} what="issue" />

      {/* Comments section */}
      <div data-tour="issue-comments" className="px-(--space-page-x) py-(--space-page-y)">
        <CommentsSection taskId={task.id} project={project} />
      </div>
    </div>
  );
}

