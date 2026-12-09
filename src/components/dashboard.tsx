"use client";
import { Tooltip } from "./tooltip";
import {
  Suspense,
  useEffect,
  useEffectEvent,
  useState,
  useMemo,
  useRef,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { LanguageSwitcher } from "./language-switcher";
import Link from "next/link";
import {
  Plus,
  LayoutGrid,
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
import { Logo, Avatar, Modal, Spinner, ErrorBanner, OpenSourceFooter } from "./ui";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { ProjectCover } from "./project-cover";

export function CreateProject({
  workspaceId,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  onClose: () => void;
  onCreated: (p: Project) => void;
}) {
  const t = useTranslations("dashboard");
  const [type, setType] = useState<"website" | "pdf">("website");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    try {
      let body: FormData | string;
      if (type === "pdf") {
        if (!file) throw new Error(t("choosePdf"));
        if (file.size > 20 * 1024 * 1024) throw new Error(t("pdfTooLarge"));
        body = new FormData();
        body.set("name", name);
        body.set("type", type);
        body.set("file", file);
      } else {
        const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        body = JSON.stringify({ name, type, url: normalized });
      }
      const { project } = await api<{ project: Project }>(
        `/api/projects?workspaceId=${workspaceId}`,
        {
          method: "POST",
          body,
          signal: controller.signal,
        },
      );
      if (!controller.signal.aborted) onCreated(project);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t("createError"));
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <Modal title={t("newProjectTitle")} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset className="project-type-switch">
          <legend className="sr-only">{t("projectType")}</legend>
          <label>
            <input
              type="radio"
              name="project-type"
              value="website"
              checked={type === "website"}
              onChange={() => setType("website")}
            />
            <Globe size={20} aria-hidden="true" />
            <strong>{t("website")}</strong>
            <span>{t("websiteHint")}</span>
          </label>
          <label>
            <input
              type="radio"
              name="project-type"
              value="pdf"
              checked={type === "pdf"}
              onChange={() => setType("pdf")}
            />
            <FileText size={20} aria-hidden="true" />
            <strong>{t("pdf")}</strong>
            <span>{t("pdfHint")}</span>
          </label>
        </fieldset>
        {type === "website" ? (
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
                  if (name.trim() || !url.trim()) return;
                  try {
                    const host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).host;
                    setName(host.replace(/^www\./, ""));
                  } catch {
                    /* The server reports invalid addresses on submit. */
                  }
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
          </>
        ) : (
          <>
            <label htmlFor="project-file">{t("document")}</label>
            <label className="file-drop" htmlFor="project-file">
              <Upload size={24} aria-hidden="true" />
              <strong>{file ? file.name : t("chooseFile")}</strong>
              <span>{t("fileHelp")}</span>
              <input
                id="project-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const next = e.target.files?.[0] || null;
                  setFile(next);
                  if (next && !name) setName(next.name.replace(/\.pdf$/i, ""));
                }}
                required
              />
            </label>
          </>
        )}
        <label htmlFor="project-name">{t("projectName")}</label>
        <input
          id="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("projectPlaceholder")}
          maxLength={120}
          required
        />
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
  const [modal, setModal] = useState(false);
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"active" | "archived">("active");
  const [filter, setFilter] = useState<"all" | "website" | "pdf">("all");
  const [demoPending, setDemoPending] = useState(false);
  const [copiedId, setCopiedId] = useState("");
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
  const openCount = activeProjects.reduce((sum, p) => sum + p.commentCount - p.resolvedCount, 0);
  const resolvedCount = activeProjects.reduce((sum, p) => sum + p.resolvedCount, 0);
  const filtered = useMemo(
    () =>
      projects.filter(
        (p) =>
          p.archived === (view === "archived") &&
          (filter === "all" || p.type === filter) &&
          p.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [projects, view, filter, query],
  );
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
  return (
    <div className="dashboard-layout">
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
            <LayoutGrid size={18} aria-hidden="true" />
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
              <button className="button primary" onClick={() => setModal(true)}>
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
                    onClick={() => {
                      setQuery("");
                      searchInput.current?.focus();
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
          <ErrorBanner message={error} />
          {loading ? (
            <div className="project-grid workspace-projects-loading" role="status">
              <span className="sr-only">{t("loading")}</span>
              {[0, 1, 2].map((item) => (
                <div className="project-skeleton" key={item} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          ) : filtered.length ? (
            <div className="project-grid">
              {filtered.map((project, index) => {
                const pending = project.commentCount - project.resolvedCount;
                const origin = projectOrigin(project);
                return (
                  <article
                    className="project-card"
                    key={project.id}
                    style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
                  >
                    <div
                      className={`project-preview preview-${project.type} preview-color-${index % 4}`}
                      aria-hidden="true"
                    >
                      <span className="project-type-badge">
                        {project.type === "website" ? <Globe size={13} /> : <FileText size={13} />}
                        {project.type === "website" ? t("websiteBadge") : "PDF"}
                      </span>
                      <ProjectCover project={project} />
                      <span className="preview-open">
                        <ArrowUpRight size={18} />
                      </span>
                    </div>
                    <div className="project-card-info">
                      <div className="project-title-row">
                        <h2>
                          <Link
                            className="project-card-link"
                            href={`/r/${project.shareToken}`}
                            aria-label={t("openProject", { name: project.name })}
                          >
                            {project.name}
                          </Link>
                        </h2>
                        <Tooltip
                          content={
                            copiedId === project.id
                              ? t("linkCopied")
                              : t("copyProjectLink", { name: project.name })
                          }
                          asChild
                        >
                          <button
                            className="icon-button"
                            aria-label={t("copyProjectLink", { name: project.name })}
                            onClick={() => void copyLink(project)}
                          >
                            {copiedId === project.id ? (
                              <Check size={16} aria-hidden="true" />
                            ) : (
                              <Copy size={16} aria-hidden="true" />
                            )}
                          </button>
                        </Tooltip>
                      </div>
                      <p className="project-origin">
                        <span className="sr-only">
                          {project.type === "website" ? t("websiteBadge") : t("pdf")}
                          {origin ? " · " : ""}
                        </span>
                        {origin}
                      </p>
                      <div className="project-card-footer">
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
                        <time className="project-date" dateTime={project.updatedAt}>
                          {relativeDate(project.updatedAt, locale)}
                        </time>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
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
                  <button
                    className="button secondary"
                    onClick={() => {
                      setQuery("");
                      searchInput.current?.focus();
                    }}
                  >
                    <X size={16} aria-hidden="true" />
                    {t("clearSearch")}
                  </button>
                ) : emptyState === "archive" ? null : (
                  <button className="button primary" onClick={() => setModal(true)}>
                    <Plus size={17} aria-hidden="true" />
                    {t("addProject")}
                  </button>
                )}
                {emptyState === "empty" && (
                  <button className="button ghost" disabled={demoPending} onClick={demo}>
                    {demoPending ? (
                      <Spinner label={t("preparing")} />
                    ) : (
                      <>
                        <Sparkles size={16} aria-hidden="true" />
                        {t("tryExample")}
                      </>
                    )}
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
      {modal && (
        <CreateProject
          workspaceId={workspace.id}
          onClose={() => setModal(false)}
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
              setModal(true);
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
