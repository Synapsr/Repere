"use client";
import { Tooltip } from "./tooltip";
import {
  Suspense,
  useEffect,
  useEffectEvent,
  useState,
  useMemo,
  useRef,
  type DragEvent,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { LanguageSwitcher } from "./language-switcher";
import Link from "next/link";
import {
  Plus,
  Folder,
  LayoutGrid,
  List,
  ArrowDownUp,
  Archive,
  Search,
  ArrowUpRight,
  Globe,
  FileText,
  MessageCircle,
  LogOut,
  ArrowRight,
  Upload,
  Link2,
  Sparkles,
  BookOpen,
  Copy,
  Check,
  X,
} from "lucide-react";
import type { Project, User, Workspace } from "../../shared/types";
import { api, relativeDate } from "@/lib/client";
import { hasNewActivity, readSeen } from "@/lib/activity";
import { Logo, Avatar, Modal, Spinner, ErrorBanner, OpenSourceFooter } from "./ui";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { ProjectCover } from "./project-cover";

const PDF_LIMIT = 20 * 1024 * 1024;
const VIEW_PREFERENCE = "repere.dashboard-view.v1";
const SORT_PREFERENCE = "repere.dashboard-sort.v1";

function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}
function websiteAddress(value: string) {
  return /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
}
/** A readable default name: the website host or the file name without its extension. */
function suggestedName(source: { url?: string; file?: File | null }) {
  if (source.file) return source.file.name.replace(/\.pdf$/i, "").slice(0, 120);
  try {
    return new URL(websiteAddress(source.url ?? "")).host.replace(/^www\./, "").slice(0, 120);
  } catch {
    return "";
  }
}
function fileSize(bytes: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: bytes >= 1024 * 1024 ? "megabyte" : "kilobyte",
    maximumFractionDigits: 1,
  }).format(bytes >= 1024 * 1024 ? bytes / 1024 / 1024 : Math.max(1, bytes / 1024));
}
function readPreference<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}
function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Optional preference only. */
  }
}

/** Creates a website or PDF project; the type follows the source the person provides. */
function useProjectCreation(workspaceId: string, onCreated: (project: Project) => void) {
  const t = useTranslations("dashboard");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function create(source: { name: string; url?: string; file?: File | null }) {
    if (request.current) return;
    setError("");
    if (source.file && !isPdf(source.file)) return setError(t("choosePdf"));
    if (source.file && source.file.size > PDF_LIMIT) return setError(t("pdfTooLarge"));
    if (!source.file && !source.url?.trim()) return setError(t("sourceRequired"));
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const name = source.name.trim() || suggestedName(source);
      let body: FormData | string;
      if (source.file) {
        body = new FormData();
        body.set("name", name);
        body.set("type", "pdf");
        body.set("file", source.file);
      } else {
        body = JSON.stringify({ name, type: "website", url: websiteAddress(source.url ?? "") });
      }
      const { project } = await api<{ project: Project }>(
        `/api/projects?workspaceId=${workspaceId}`,
        { method: "POST", body, signal: controller.signal },
      );
      if (!controller.signal.aborted) onCreated(project);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t("createError"));
    } finally {
      if (!controller.signal.aborted) setPending(false);
      if (request.current === controller) request.current = null;
    }
  }
  return { create, pending, error, setError };
}

/** Accepts a dropped PDF; other files are reported instead of silently ignored. */
function droppedPdf(event: DragEvent, onFile: (file: File) => void, onWrongFile: () => void) {
  event.preventDefault();
  const file = event.dataTransfer.files?.[0];
  if (!file) return;
  if (isPdf(file)) onFile(file);
  else onWrongFile();
}

export function CreateProject({
  workspaceId,
  initialFile = null,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  initialFile?: File | null;
  onClose: () => void;
  onCreated: (p: Project) => void;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const [name, setName] = useState(initialFile ? suggestedName({ file: initialFile }) : "");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(initialFile);
  const [dragging, setDragging] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const { create, pending, error, setError } = useProjectCreation(workspaceId, onCreated);
  // Once a PDF is chosen, the address field disappears: continue with the name.
  useEffect(() => {
    if (file) nameInput.current?.focus();
  }, [file]);
  function chooseFile(next: File | null) {
    setError("");
    setFile(next);
    if (next && !name.trim()) setName(suggestedName({ file: next }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void create({ name, url, file });
  }
  return (
    <Modal title={t("newProjectTitle")} onClose={onClose}>
      <form onSubmit={submit} className="project-form">
        {file ? (
          <div className="file-chip" role="group" aria-label={t("document")}>
            <span className="file-chip-icon" aria-hidden="true">
              <FileText size={20} />
            </span>
            <span className="file-chip-text">
              <strong>{file.name}</strong>
              <span>
                {t("pdf")} · {fileSize(file.size, locale)}
              </span>
            </span>
            <button type="button" className="button ghost small" onClick={() => chooseFile(null)}>
              <X size={15} aria-hidden="true" />
              {t("removeFile")}
            </button>
          </div>
        ) : (
          <>
            <label htmlFor="project-url">{t("websiteUrl")}</label>
            <div className="input-with-icon">
              <Link2 size={17} aria-hidden="true" />
              <input
                id="project-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => {
                  // Suggest a name from the host; an existing name is never replaced.
                  if (!name.trim() && url.trim()) setName(suggestedName({ url }));
                }}
                placeholder={t("urlPlaceholder")}
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="project-url-hint"
                required
                autoFocus
              />
            </div>
            <p className="field-hint" id="project-url-hint">
              {t("websiteUrlHint")}
            </p>
            <div className="source-divider" aria-hidden="true">
              <span>{t("or")}</span>
            </div>
            <label
              className={`file-drop${dragging ? " is-dragging" : ""}`}
              htmlFor="project-file"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                setDragging(false);
                droppedPdf(event, chooseFile, () => setError(t("choosePdf")));
              }}
            >
              <Upload size={22} aria-hidden="true" />
              <strong>{t("chooseFile")}</strong>
              <span>{t("fileHelp")}</span>
              <input
                id="project-file"
                className="sr-only"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => chooseFile(e.target.files?.[0] || null)}
              />
            </label>
          </>
        )}
        <label htmlFor="project-name">{t("projectName")}</label>
        <input
          ref={nameInput}
          id="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("projectPlaceholder")}
          maxLength={120}
          aria-describedby="project-name-hint"
        />
        <p className="field-hint" id="project-name-hint">
          {t("projectNameHint")}
        </p>
        <ErrorBanner message={error} />
        <div className="modal-footer">
          <button className="button secondary" type="button" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary" disabled={pending}>
            {pending ? (
              <Spinner label={t("creating")} />
            ) : (
              <>
                {t("createProject")}
                <ArrowRight size={17} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** First-run creation without a dialog: one field for a website, one button for a PDF. */
function QuickStart({
  workspaceId,
  onCreated,
  onDemo,
  demoPending,
}: {
  workspaceId: string;
  onCreated: (project: Project) => void;
  onDemo: () => void;
  demoPending: boolean;
}) {
  const t = useTranslations("dashboard");
  const [url, setUrl] = useState("");
  const { create, pending, error, setError } = useProjectCreation(workspaceId, onCreated);
  return (
    <div className="quick-start">
      <form
        className="quick-start-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create({ name: "", url });
        }}
      >
        <div className="input-with-icon">
          <Link2 size={17} aria-hidden="true" />
          <input
            aria-label={t("quickStartUrl")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t("urlPlaceholder")}
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>
        <button className="button primary" disabled={pending}>
          {pending ? (
            <Spinner label={t("creating")} />
          ) : (
            <>
              {t("quickStartCreate")}
              <ArrowRight size={17} aria-hidden="true" />
            </>
          )}
        </button>
      </form>
      <div className="quick-start-actions">
        <label className="button secondary" htmlFor="quick-start-file">
          <Upload size={16} aria-hidden="true" />
          {t("importPdf")}
          <input
            id="quick-start-file"
            className="sr-only"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void create({ name: "", file });
            }}
          />
        </label>
        <button className="button ghost" disabled={demoPending} onClick={onDemo}>
          {demoPending ? (
            <Spinner label={t("preparing")} />
          ) : (
            <>
              <Sparkles size={16} aria-hidden="true" />
              {t("tryExample")}
            </>
          )}
        </button>
      </div>
      <p className="quick-start-hint">{t("dropHint")}</p>
      {error && (
        <div className="quick-start-error">
          <ErrorBanner message={error} />
          <button className="text-button" onClick={() => setError("")}>
            {t("dismiss")}
          </button>
        </div>
      )}
    </div>
  );
}

export function Dashboard() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardEntry />
    </Suspense>
  );
}

function DashboardLoading() {
  const t = useTranslations("dashboard");
  return (
    <main className="center-page">
      <Logo />
      <Spinner label={t("loading")} />
    </main>
  );
}

function DashboardEntry() {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const search = useSearchParams();
  const [account, setAccount] = useState<{
    user: User;
    workspaces: Workspace[];
    preferred: string | null;
  } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [focusSwitcher, setFocusSwitcher] = useState(false);
  const loadFailure = useEffectEvent(() => t("loadError"));
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { user } = await api<{ user: User | null }>("/api/auth/me", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!user) {
          router.replace("/login");
          return;
        }
        const { workspaces } = await api<{ workspaces: Workspace[] }>("/api/workspaces", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!workspaces.length) throw new Error(loadFailure());
        let preferred: string | null = null;
        try {
          preferred = localStorage.getItem(`repere.workspace.v1:${user.id}`);
        } catch {
          /* Storage can be disabled. The URL still remembers the workspace. */
        }
        setAccount({ user, workspaces, preferred });
      } catch (error) {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : loadFailure());
      }
    }
    void load();
    return () => controller.abort();
  }, [router, retry]);

  const requested = search.get("workspace");
  const workspace =
    account?.workspaces.find((item) => item.id === requested) ??
    account?.workspaces.find((item) => item.id === account.preferred) ??
    account?.workspaces[0];
  const workspaceId = workspace?.id;
  const userId = account?.user.id;
  useEffect(() => {
    if (!workspaceId || !userId) return;
    const next = new URL(window.location.href);
    if (next.searchParams.get("workspace") !== workspaceId) {
      next.searchParams.set("workspace", workspaceId);
      window.history.replaceState(null, "", `${next.pathname}${next.search}${next.hash}`);
    }
    try {
      localStorage.setItem(`repere.workspace.v1:${userId}`, workspaceId);
    } catch {
      /* Optional preference only. */
    }
  }, [workspaceId, userId, requested]);

  function select(nextWorkspace: Workspace) {
    setFocusSwitcher(true);
    setAccount((current) => (current ? { ...current, preferred: nextWorkspace.id } : current));
    const next = new URL(window.location.href);
    next.searchParams.set("workspace", nextWorkspace.id);
    window.history.pushState(null, "", `${next.pathname}${next.search}${next.hash}`);
  }
  if (!account || !workspace) {
    if (!error) return <DashboardLoading />;
    return (
      <main className="center-page workspace-bootstrap-error">
        <Logo />
        <ErrorBanner message={error} />
        <button
          className="button primary"
          onClick={() => {
            setError("");
            setRetry((value) => value + 1);
          }}
        >
          {t("retry")}
        </button>
      </main>
    );
  }
  return (
    <WorkspaceDashboard
      key={workspace.id}
      user={account.user}
      workspace={workspace}
      workspaces={account.workspaces}
      onSelectWorkspace={select}
      focusSwitcher={focusSwitcher}
      onCreatedWorkspace={(created) => {
        setAccount((current) =>
          current ? { ...current, workspaces: [...current.workspaces, created] } : current,
        );
        select(created);
      }}
    />
  );
}

/** A short, recognizable origin: the website host or the uploaded file name. */
function projectOrigin(project: Project) {
  if (project.type === "pdf") return project.fileName ?? "";
  try {
    return project.url ? new URL(project.url).host : "";
  } catch {
    return project.url ?? "";
  }
}
function openComments(project: Project) {
  return project.commentCount - project.resolvedCount;
}

const LAYOUTS = ["grid", "list"] as const;
const SORTS = ["recent", "open", "name"] as const;
type Layout = (typeof LAYOUTS)[number];
type Sort = (typeof SORTS)[number];

function ProjectStatus({ project }: { project: Project }) {
  const t = useTranslations("dashboard");
  const pending = openComments(project);
  return (
    <>
      <span className={pending ? "feedback-count" : "feedback-count muted"}>
        <MessageCircle size={15} aria-hidden="true" />
        {pending
          ? t("pendingComments", { count: pending })
          : project.commentCount
            ? t("allResolved")
            : t("noComments")}
      </span>
      {project.resolvedCount > 0 && (
        <span
          className="resolved-count"
          aria-label={t("resolvedCount", { count: project.resolvedCount })}
        >
          <Check size={14} aria-hidden="true" />
          {project.resolvedCount}
        </span>
      )}
    </>
  );
}

function ProjectItem({
  project,
  index,
  layout,
  isNew,
  copied,
  onCopy,
}: {
  project: Project;
  index: number;
  layout: Layout;
  isNew: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const origin = projectOrigin(project);
  const describedBy = `project-${project.id}-status`;
  const typeIcon =
    project.type === "website" ? (
      <Globe size={layout === "grid" ? 13 : 18} aria-hidden="true" />
    ) : (
      <FileText size={layout === "grid" ? 13 : 18} aria-hidden="true" />
    );
  const link = (
    <Link
      className="project-card-link"
      href={`/r/${project.shareToken}`}
      aria-label={t("openProject", { name: project.name })}
      aria-describedby={describedBy}
    >
      {project.name}
    </Link>
  );
  const copy = (
    <Tooltip
      content={copied ? t("linkCopied") : t("copyProjectLink", { name: project.name })}
      asChild
    >
      <button
        className="icon-button project-copy"
        aria-label={t("copyProjectLink", { name: project.name })}
        onClick={onCopy}
      >
        {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      </button>
    </Tooltip>
  );
  const originText = (
    <p className="project-origin">
      <span className="sr-only">
        {project.type === "website" ? t("websiteBadge") : t("pdf")}
        {origin ? " · " : ""}
      </span>
      {origin}
    </p>
  );
  const news = isNew && (
    <span className="news-badge">
      <span className="news-dot" aria-hidden="true" />
      {t("newActivity")}
    </span>
  );
  const date = (
    <time className="project-date" dateTime={project.updatedAt}>
      {relativeDate(project.updatedAt, locale)}
    </time>
  );
  if (layout === "list")
    return (
      <li className={`project-row${isNew ? " has-news" : ""}`}>
        <span className={`project-row-icon is-${project.type}`}>{typeIcon}</span>
        <div className="project-row-main">
          <h2>{link}</h2>
          {originText}
        </div>
        <div className="project-row-status" id={describedBy}>
          {news}
          <ProjectStatus project={project} />
        </div>
        {date}
        {copy}
      </li>
    );
  return (
    <li
      className={`project-card${isNew ? " has-news" : ""}`}
      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
    >
      <div
        className={`project-preview preview-${project.type} preview-color-${index % 4}`}
        aria-hidden="true"
      >
        <span className="project-type-badge">
          {typeIcon}
          {project.type === "website" ? t("websiteBadge") : "PDF"}
        </span>
        <ProjectCover project={project} />
        <span className="preview-open">
          <ArrowUpRight size={18} />
        </span>
      </div>
      <div className="project-card-info">
        <div className="project-title-row">
          <h2>{link}</h2>
          {copy}
        </div>
        {originText}
        <div className="project-card-footer" id={describedBy}>
          <ProjectStatus project={project} />
          {news}
          {date}
        </div>
      </div>
    </li>
  );
}

function WorkspaceDashboard({
  user,
  workspace,
  workspaces,
  onSelectWorkspace,
  onCreatedWorkspace,
  focusSwitcher,
}: {
  user: User;
  workspace: Workspace;
  workspaces: Workspace[];
  onSelectWorkspace: (workspace: Workspace) => void;
  onCreatedWorkspace: (workspace: Workspace) => void;
  focusSwitcher: boolean;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<{ file: File | null } | null>(null);
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"active" | "archived">("active");
  const [filter, setFilter] = useState<"all" | "website" | "pdf">("all");
  const [layout, setLayout] = useState<Layout>(() =>
    readPreference(VIEW_PREFERENCE, LAYOUTS, "grid"),
  );
  const [sort, setSort] = useState<Sort>(() => readPreference(SORT_PREFERENCE, SORTS, "recent"));
  const [seen] = useState(() => readSeen(user.id));
  const [demoPending, setDemoPending] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const demoRequest = useRef<AbortController | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const loadFailure = useEffectEvent(() => t("loadError"));
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await api<{ projects: Project[] }>(
          `/api/projects?workspaceId=${workspace.id}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) setProjects(data.projects);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : loadFailure());
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => {
      controller.abort();
      demoRequest.current?.abort();
    };
  }, [workspace.id]);
  const activeProjects = projects.filter((p) => !p.archived);
  const viewProjects = projects.filter((p) => p.archived === (view === "archived"));
  const openCount = activeProjects.reduce((sum, p) => sum + openComments(p), 0);
  const resolvedCount = activeProjects.reduce((sum, p) => sum + p.resolvedCount, 0);
  const visible = useMemo(() => {
    const words = query.trim().toLocaleLowerCase(locale);
    const list = projects.filter(
      (p) =>
        p.archived === (view === "archived") &&
        (filter === "all" || p.type === filter) &&
        (p.name.toLocaleLowerCase(locale).includes(words) ||
          projectOrigin(p).toLocaleLowerCase(locale).includes(words)),
    );
    const recent = (a: Project, b: Project) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (sort === "name")
      return list.sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base" }));
    if (sort === "open")
      return list.sort((a, b) => openComments(b) - openComments(a) || recent(a, b));
    return list.sort(recent);
  }, [projects, view, filter, query, sort, locale]);
  async function demo() {
    setDemoPending(true);
    setError("");
    const controller = new AbortController();
    demoRequest.current = controller;
    try {
      const { project } = await api<{ project: Project }>(
        `/api/projects?workspaceId=${workspace.id}`,
        {
          method: "POST",
          signal: controller.signal,
          body: JSON.stringify({
            name: t("demoName"),
            type: "website",
            url: `${window.location.origin}/demo-site`,
          }),
        },
      );
      if (!controller.signal.aborted) router.push(`/r/${project.shareToken}`);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t("createError"));
    } finally {
      if (!controller.signal.aborted) setDemoPending(false);
    }
  }
  async function copyLink(project: Project) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/r/${project.shareToken}`);
      setCopiedId(project.id);
      setTimeout(() => setCopiedId((current) => (current === project.id ? "" : current)), 2000);
    } catch {
      setError(t("copyError"));
    }
  }
  function changeLayout(next: Layout) {
    setLayout(next);
    savePreference(VIEW_PREFERENCE, next);
  }
  function changeSort(next: Sort) {
    setSort(next);
    savePreference(SORT_PREFERENCE, next);
  }
  function clearSearch() {
    setQuery("");
    searchInput.current?.focus();
  }
  // A PDF dropped anywhere on the page opens the creation dialog with that file.
  // While the dialog is open, its own drop zone handles files.
  function carriesFiles(event: DragEvent) {
    return !modal && event.dataTransfer.types.includes("Files");
  }
  // A drag cancelled outside the window may not report dragleave: the next pointer
  // movement, which browsers do not send during a drag, hides the overlay.
  useEffect(() => {
    if (!dragging) return;
    function stop() {
      dragDepth.current = 0;
      setDragging(false);
    }
    window.addEventListener("mousemove", stop);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("mousemove", stop);
      window.removeEventListener("blur", stop);
    };
  }, [dragging]);
  const filters = [
    { value: "all", label: t("allProjects"), count: viewProjects.length },
    {
      value: "website",
      label: t("websites"),
      icon: <Globe size={15} aria-hidden="true" />,
      count: viewProjects.filter((p) => p.type === "website").length,
    },
    {
      value: "pdf",
      label: "PDF",
      icon: <FileText size={15} aria-hidden="true" />,
      count: viewProjects.filter((p) => p.type === "pdf").length,
    },
  ] as const;
  const emptyState = query.trim()
    ? "search"
    : view === "archived"
      ? "archive"
      : filter !== "all"
        ? "filter"
        : "empty";
  const firstRun = view === "active" && !loading && !projects.length && !error;
  return (
    <div
      className="dashboard-layout"
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(event) => {
        // Text dropped into a field keeps its native behavior.
        if (!event.dataTransfer.types.includes("Files")) return;
        // Never let the browser navigate away to a dropped file. While the dialog is
        // open, its own drop zone has already handled the file.
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        if (modal) return;
        droppedPdf(
          event,
          (file) => {
            setError("");
            setModal({ file });
          },
          () => setError(t("choosePdf")),
        );
      }}
    >
      <aside className="sidebar">
        <Logo />
        <WorkspaceSwitcher
          workspace={workspace}
          workspaces={workspaces}
          currentUserId={user.id}
          onSelect={onSelectWorkspace}
          onCreated={onCreatedWorkspace}
          autoFocus={focusSwitcher}
        />
        <nav aria-label={t("navigation")} className="sidebar-nav">
          <button
            className="nav-item"
            aria-current={view === "active" ? "page" : undefined}
            onClick={() => setView("active")}
          >
            <Folder size={18} aria-hidden="true" />
            <span>{t("projects")}</span>
            <span className="nav-count">{activeProjects.length}</span>
          </button>
          <button
            className="nav-item"
            aria-current={view === "archived" ? "page" : undefined}
            onClick={() => setView("archived")}
          >
            <Archive size={18} aria-hidden="true" />
            <span>{t("archives")}</span>
            <span className="nav-count">{projects.length - activeProjects.length}</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setHelp(true)}>
            <BookOpen size={18} aria-hidden="true" />
            <span>{t("guide")}</span>
          </button>
          <LanguageSwitcher />
          <div className="sidebar-user">
            <Avatar name={user.name} />
            <div>
              <strong>{user.name}</strong>
              <Tooltip content={user.email} asChild>
                <span>{user.email}</span>
              </Tooltip>
            </div>
            <Tooltip content={t("signOut")} asChild>
              <button
                className="icon-button"
                aria-label={t("signOut")}
                onClick={async () => {
                  try {
                    await api("/api/auth/logout", { method: "POST" });
                    router.replace("/login");
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("logoutError"));
                  }
                }}
              >
                <LogOut size={18} />
              </button>
            </Tooltip>
          </div>
        </div>
      </aside>
      <div className="dashboard-main">
        <main className="dashboard-content">
          <div className="page-heading">
            <h1>{view === "active" ? t("projects") : t("archives")}</h1>
            <p className="project-summary">
              {view === "active" ? (
                <>
                  <span>{t("activeCount", { count: activeProjects.length })}</span>
                  <span>{t("openCount", { count: openCount })}</span>
                  {resolvedCount > 0 && <span>{t("resolvedCount", { count: resolvedCount })}</span>}
                </>
              ) : (
                <span>{t("archivedCount", { count: viewProjects.length })}</span>
              )}
            </p>
            <div className="page-actions">
              <button className="button primary" onClick={() => setModal({ file: null })}>
                <Plus size={18} aria-hidden="true" />
                {t("newProject")}
              </button>
            </div>
          </div>
          {(loading || projects.length > 0) && (
            <div className="project-toolbar">
              <div className="segmented filter-tabs" role="group" aria-label={t("projectType")}>
                {filters.map((item) => (
                  <button
                    key={item.value}
                    aria-pressed={filter === item.value}
                    onClick={() => setFilter(item.value)}
                  >
                    {"icon" in item && item.icon}
                    {item.label}
                    <span className="count">{item.count}</span>
                  </button>
                ))}
              </div>
              <div className="toolbar-end">
                <div className="search-input">
                  <Search size={16} aria-hidden="true" />
                  <input
                    ref={searchInput}
                    type="search"
                    aria-label={t("search")}
                    placeholder={t("searchPlaceholder")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && query) {
                        e.preventDefault();
                        setQuery("");
                      }
                    }}
                  />
                  {query && (
                    <button
                      className="icon-button"
                      aria-label={t("clearSearch")}
                      onClick={clearSearch}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                <label className="sort-select">
                  <ArrowDownUp size={15} aria-hidden="true" />
                  <span className="sr-only">{t("sortLabel")}</span>
                  <select value={sort} onChange={(e) => changeSort(e.target.value as Sort)}>
                    <option value="recent">{t("sortRecent")}</option>
                    <option value="open">{t("sortOpen")}</option>
                    <option value="name">{t("sortName")}</option>
                  </select>
                </label>
                <div className="segmented layout-switch" role="group" aria-label={t("viewLabel")}>
                  {LAYOUTS.map((item) => (
                    <Tooltip
                      key={item}
                      content={item === "grid" ? t("viewGrid") : t("viewList")}
                      asChild
                    >
                      <button
                        aria-pressed={layout === item}
                        aria-label={item === "grid" ? t("viewGrid") : t("viewList")}
                        onClick={() => changeLayout(item)}
                      >
                        {item === "grid" ? (
                          <LayoutGrid size={16} aria-hidden="true" />
                        ) : (
                          <List size={16} aria-hidden="true" />
                        )}
                      </button>
                    </Tooltip>
                  ))}
                </div>
              </div>
            </div>
          )}
          <ErrorBanner message={error} />
          {loading ? (
            <div
              className={`project-${layout === "list" ? "list" : "grid"} workspace-projects-loading`}
              role="status"
            >
              <span className="sr-only">{t("loading")}</span>
              {[0, 1, 2].map((item) => (
                <div className="project-skeleton" key={item} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          ) : visible.length ? (
            <ul className={layout === "list" ? "project-list" : "project-grid"}>
              {visible.map((project, index) => (
                <ProjectItem
                  key={project.id}
                  project={project}
                  index={index}
                  layout={layout}
                  isNew={hasNewActivity(seen, project)}
                  copied={copiedId === project.id}
                  onCopy={() => void copyLink(project)}
                />
              ))}
            </ul>
          ) : firstRun ? (
            <section className="welcome" aria-labelledby="welcome-title">
              <div className="welcome-intro">
                <h2 id="welcome-title">{t("empty")}</h2>
                <p>{t("emptyHelp")}</p>
              </div>
              <QuickStart
                workspaceId={workspace.id}
                onCreated={(p) => router.push(`/r/${p.shareToken}`)}
                onDemo={demo}
                demoPending={demoPending}
              />
              <ol className="welcome-steps" aria-label={t("howItWorks")}>
                <li>
                  <b aria-hidden="true">1</b>
                  <strong>{t("guideAddTitle")}</strong>
                  <span>{t("guideAdd")}</span>
                </li>
                <li>
                  <b aria-hidden="true">2</b>
                  <strong>{t("guideShareTitle")}</strong>
                  <span>{t("guideShare")}</span>
                </li>
                <li>
                  <b aria-hidden="true">3</b>
                  <strong>{t("guideCommentTitle")}</strong>
                  <span>{t("guideComment")}</span>
                </li>
              </ol>
            </section>
          ) : (
            <div className="projects-empty">
              <div className="empty-illustration" aria-hidden="true">
                <div className="empty-sheet">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="empty-pin">1</span>
                <MessageCircle size={22} />
              </div>
              <h2>
                {emptyState === "search"
                  ? t("searchEmpty")
                  : emptyState === "archive"
                    ? t("archiveEmpty")
                    : emptyState === "filter"
                      ? t("filterEmpty")
                      : t("empty")}
              </h2>
              <p>
                {emptyState === "search"
                  ? t("searchEmptyHelp")
                  : emptyState === "archive"
                    ? t("archiveEmptyHelp")
                    : t("emptyHelp")}
              </p>
              <div className="projects-empty-actions">
                {emptyState === "search" ? (
                  <button className="button secondary" onClick={clearSearch}>
                    <X size={16} aria-hidden="true" />
                    {t("clearSearch")}
                  </button>
                ) : emptyState === "archive" ? null : (
                  <button className="button primary" onClick={() => setModal({ file: null })}>
                    <Plus size={17} aria-hidden="true" />
                    {t("addProject")}
                  </button>
                )}
              </div>
            </div>
          )}
          <footer className="dashboard-footer">
            <OpenSourceFooter />
          </footer>
        </main>
      </div>
      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div>
            <Upload size={28} />
            <strong>{t("dropTitle")}</strong>
            <span>{t("dropHelp")}</span>
          </div>
        </div>
      )}
      {modal && (
        <CreateProject
          workspaceId={workspace.id}
          initialFile={modal.file}
          onClose={() => setModal(null)}
          onCreated={(p) => router.push(`/r/${p.shareToken}`)}
        />
      )}
      {help && (
        <Modal title={t("guideTitle")} onClose={() => setHelp(false)}>
          <ol className="guide-steps">
            <li>
              <b aria-hidden="true">1</b>
              <section>
                <h3>{t("guideAddTitle")}</h3>
                <p>{t("guideAdd")}</p>
              </section>
            </li>
            <li>
              <b aria-hidden="true">2</b>
              <section>
                <h3>{t("guideShareTitle")}</h3>
                <p>{t("guideShare")}</p>
              </section>
            </li>
            <li>
              <b aria-hidden="true">3</b>
              <section>
                <h3>{t("guideCommentTitle")}</h3>
                <p>{t("guideComment")}</p>
              </section>
            </li>
          </ol>
          <button
            className="button primary full"
            onClick={() => {
              setHelp(false);
              setModal({ file: null });
            }}
          >
            {t("addProject")}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </Modal>
      )}
    </div>
  );
}
