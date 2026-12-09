"use client";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  MousePointer2,
  MessageCircle,
  MessageCirclePlus,
  Share2,
  Monitor,
  Smartphone,
  Check,
  CheckCircle2,
  Circle,
  X,
  ArrowUpRight,
  Send,
  Archive,
  RotateCcw,
  Copy,
  SlidersHorizontal,
  FileText,
  Globe,
  MoreHorizontal,
  CircleHelp,
  PanelRightClose,
  PanelRightOpen,
  Mail,
} from "lucide-react";
import type {
  Anchor,
  CaptureInput,
  Feedback,
  ReviewData,
  User,
  Workspace,
} from "../../shared/types";
import { api, relativeDate } from "@/lib/client";
import { markSeen } from "@/lib/activity";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo, Avatar, Modal, Spinner, ErrorBanner } from "./ui";
import { AuthForm } from "./auth";
import { WebsiteViewer } from "./website-viewer";
import { CopyPromptButton } from "./copy-prompt-button";
import { FeedbackActions } from "./feedback-actions";
import { Tooltip } from "./tooltip";
import { ReviewOnboarding } from "./review-onboarding";
import { ProjectCoverSettings } from "./project-cover-settings";
import "./review.css";

function PdfLoading() {
  const t = useTranslations("pdf");
  return (
    <div className="center-page">
      <Spinner label={t("loading")} />
    </div>
  );
}
const PdfViewer = dynamic(() => import("./pdf-viewer").then((m) => m.PdfViewer), {
  ssr: false,
  loading: PdfLoading,
});

type DraftCapture = {
  result: Promise<CaptureInput | null>;
  resolve: (value: CaptureInput | null) => void;
};

const SIDEBAR_PREFERENCE = "repere.feedback-panel.v1";
const COMPACT_LAYOUT = "(max-width: 700px)";

function initialSidebarVisibility() {
  if (typeof window === "undefined") return true;
  try {
    const preference = localStorage.getItem(SIDEBAR_PREFERENCE);
    if (preference === "open" || preference === "closed") return preference === "open";
  } catch {
    // The panel still works when browser storage is unavailable.
  }
  return window.matchMedia("(min-width: 701px)").matches;
}

const LETTER_SHORTCUT = "repere.letter-shortcut.v1";

function initialLetterShortcut() {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(LETTER_SHORTCUT) !== "off";
  } catch {
    // The shortcut stays available when browser storage is unavailable.
    return true;
  }
}

const noSubscription = () => () => {};
/** Apple keyboards use ⌘ for the publishing shortcut; other platforms use Ctrl. */
function useAppleKeyboard() {
  return useSyncExternalStore(
    noSubscription,
    () => /Mac|iPhone|iPad/i.test(navigator.platform),
    () => false,
  );
}

/** Ctrl+Enter or ⌘+Enter submits the surrounding comment or reply form. */
function submitOnShortcut(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing)
    return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

/** A short location for a comment: the website path or the PDF page. */
function anchorLocation(anchor: Anchor, page: (number: number) => string) {
  if (anchor.type === "pdf") return page(anchor.page);
  try {
    const url = new URL(anchor.url);
    return decodeURIComponent(url.pathname) + url.hash;
  } catch {
    return anchor.url;
  }
}

/** A readable page path for the header and comment groups. */
function locationPath(url: string) {
  try {
    const value = new URL(url);
    return decodeURIComponent(value.pathname) + value.search + value.hash;
  } catch {
    return url;
  }
}

type CommentGroup = {
  key: string;
  label: string;
  pdf: boolean;
  current: boolean;
  items: Feedback[];
};

/** Groups comments by website page or PDF page, with the page on screen first. */
function groupComments(
  list: Feedback[],
  currentKey: string | null,
  page: (number: number) => string,
): CommentGroup[] {
  const groups = new Map<string, CommentGroup>();
  for (const comment of list) {
    const pdf = comment.anchor.type === "pdf";
    const key =
      comment.anchor.type === "pdf" ? `pdf:${comment.anchor.page}` : `web:${comment.anchor.url}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        label: anchorLocation(comment.anchor, page),
        pdf,
        current: key === currentKey,
        items: [],
      };
      groups.set(key, group);
    }
    group.items.push(comment);
  }
  const order = (group: CommentGroup) =>
    group.pdf ? Number(group.key.slice(4)) : Math.min(...group.items.map((item) => item.number));
  return [...groups.values()].sort(
    (a, b) => Number(b.current) - Number(a.current) || order(a) - order(b),
  );
}

/** Everyone who wrote a comment or a reply, in order of first contribution. */
function contributors(list: Feedback[]) {
  const people = new Map<string, User>();
  for (const comment of list) {
    if (!people.has(comment.author.id)) people.set(comment.author.id, comment.author);
    for (const reply of comment.replies)
      if (!people.has(reply.author.id)) people.set(reply.author.id, reply.author);
  }
  return [...people.values()];
}

function editableTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")
  );
}

export function Review({ token }: { token: string }) {
  const t = useTranslations("review");
  const [data, setData] = useState<ReviewData | null>(null);
  const coverRequest = useRef<AbortController | null>(null);
  const coverProject = useRef<string | null>(null);
  useEffect(
    () => () => {
      coverRequest.current?.abort();
      coverProject.current = null;
    },
    [token],
  );
  const saveAutomaticCover = useCallback(
    (capture: CaptureInput) => {
      if (!data?.canManage || data.project.archived || data.project.cover) return;
      const id = data.project.id;
      if (coverProject.current === id) return;
      coverProject.current = id;
      const controller = new AbortController();
      coverRequest.current = controller;
      const bytes = Uint8Array.from(atob(capture.dataUrl.split(",")[1]), (char) =>
        char.charCodeAt(0),
      );
      const body = new FormData();
      body.set("source", "automatic");
      body.set("file", new Blob([bytes], { type: "image/jpeg" }), "preview.jpg");
      void api<{ cover: ReviewData["project"]["cover"] }>(`/api/projects/${id}/cover`, {
        method: "POST",
        body,
        signal: controller.signal,
      })
        .then(({ cover }) => {
          if (controller.signal.aborted) return;
          // Never replace a custom cover chosen while the automatic upload was pending.
          setData((current) =>
            current?.project.id === id && current.canManage && !current.project.cover
              ? { ...current, project: { ...current.project, cover } }
              : current,
          );
        })
        .catch(() => {
          /* Best effort: creating a cover must not interrupt the review. */
        });
    },
    [data],
  );
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"browse" | "comment">("browse");
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<Feedback | null>(null);
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [pendingAnchor, setPendingAnchor] = useState<Anchor | null>(null);
  const capture = useRef<DraftCapture | null>(null);
  const captureId = useRef<string | null>(null);
  const captureTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitting = useRef(false);
  const appleKeyboard = useAppleKeyboard();
  const clearDraft = useCallback(() => {
    captureId.current = null;
    if (captureTimer.current) clearTimeout(captureTimer.current);
    captureTimer.current = null;
    setPendingAnchor(null);
    capture.current?.resolve(null);
    capture.current = null;
  }, []);
  useEffect(
    () => () => {
      captureId.current = null;
      capture.current?.resolve(null);
      capture.current = null;
      if (captureTimer.current) clearTimeout(captureTimer.current);
    },
    [],
  );
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(false);
  const [settings, setSettings] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  // Single-letter shortcuts can be turned off (WCAG 2.1.4), for example with speech input.
  const [letterShortcut, setLetterShortcut] = useState(initialLetterShortcut);
  const [showSidebar, setShowSidebar] = useState(initialSidebarVisibility);
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  function toggleSidebar(visible: boolean) {
    if (!visible) sidebarToggle.current?.focus();
    setShowSidebar(visible);
    try {
      localStorage.setItem(SIDEBAR_PREFERENCE, visible ? "open" : "closed");
    } catch {
      // Saving this optional preference must never interrupt a review.
    }
  }
  const [shareCopied, setShareCopied] = useState(false);
  const [controlsHost, setControlsHost] = useState<HTMLDivElement | null>(null);
  const [dockHost, setDockHost] = useState<HTMLDivElement | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [pdfPage, setPdfPage] = useState<{ page: number; count: number } | null>(null);
  const reportPdfPage = useCallback(
    (page: number, count: number) => setPdfPage({ page, count }),
    [],
  );
  const options = useRef<HTMLDetailsElement>(null);
  const loadFailure = useEffectEvent(() => t("notFound"));
  const refresh = useCallback(async () => {
    const next = await api<ReviewData>(`/api/reviews/${token}`);
    setData(next);
    if (next.project.archived) {
      setMode("browse");
      clearDraft();
      setBody("");
    }
    return next;
  }, [token, clearDraft]);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const next = await api<ReviewData>(`/api/reviews/${token}`);
        if (active) setData(next);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : loadFailure());
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [token]);
  useEffect(() => {
    if (!data?.user?.id) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh().catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [data?.user?.id, refresh]);
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !options.current?.contains(event.target) &&
        options.current
      )
        options.current.open = false;
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && options.current?.open) {
        event.preventDefault();
        options.current.open = false;
        options.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const readOnlyProject = !!data?.project.archived;
  function changeLetterShortcut(enabled: boolean) {
    setLetterShortcut(enabled);
    try {
      localStorage.setItem(LETTER_SHORTCUT, enabled ? "on" : "off");
    } catch {
      /* Optional preference only. */
    }
  }
  /** C starts commenting and Escape returns to browsing, from the app or the website bridge. */
  function shortcut(action: "comment" | "browse") {
    if (busy || readOnlyProject || document.querySelector("dialog[open]")) return;
    if (action === "comment") {
      if (letterShortcut) setMode("comment");
    }
    // Escape never discards a comment that is being written.
    else if (mode === "comment" && !body.trim()) {
      setMode("browse");
      clearDraft();
    }
  }
  const keyShortcut = useEffectEvent(shortcut);
  useEffect(() => {
    function keydown(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat || editableTarget(event.target)) return;
      if (event.key === "c" || event.key === "C") keyShortcut("comment");
      else if (event.key === "Escape") keyShortcut("browse");
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  const seenUser = data?.user?.id;
  const seenProject = data?.project.id;
  const seenVersion = data?.project.updatedAt;
  useEffect(() => {
    if (seenUser && seenProject && seenVersion) markSeen(seenUser, seenProject, seenVersion);
  }, [seenUser, seenProject, seenVersion]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || data?.project.archived || !pendingAnchor || !body.trim()) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const draftCapture = capture.current;
    try {
      const image = await draftCapture?.result;
      // A cancelled or archived draft must not publish after its capture settles.
      if (capture.current !== draftCapture) return;
      const { comment } = await api<{ comment: Feedback }>(`/api/reviews/${token}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body: body.trim(),
          anchor: pendingAnchor,
          ...(image ? { capture: image } : {}),
        }),
      });
      // The POST committed both records. A later refresh failure must not leave a
      // publishable draft that would duplicate the comment and its image.
      setData((current) =>
        current
          ? {
              ...current,
              comments: [...current.comments.filter((item) => item.id !== comment.id), comment],
            }
          : current,
      );
      setSelected(comment.id);
      setBody("");
      clearDraft();
      setFilter("open");
      void refresh().catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : t("sendFailed"));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function updateStatus(comment: Feedback) {
    if (data?.project.archived) return;
    setError("");
    try {
      await api(`/api/reviews/${token}/comments/${comment.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: comment.status === "open" ? "resolved" : "open" }),
      });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("updateFailed"));
    }
  }
  function choose(id: string) {
    setSelected(id);
    setShowSidebar(true);
    const comment = data?.comments.find((c) => c.id === id);
    if (comment) {
      setFocus({ ...comment });
      if (filter !== "all" && filter !== comment.status) setFilter(comment.status);
    }
  }
  function receivedCapture(id: string, value: CaptureInput | null) {
    if (captureId.current !== id) return;
    captureId.current = null;
    if (captureTimer.current) clearTimeout(captureTimer.current);
    captureTimer.current = null;
    capture.current?.resolve(value);
  }
  function anchor(value: Anchor, id: string | null) {
    if (data?.project.archived || submitting.current) return false;
    if (captureTimer.current) clearTimeout(captureTimer.current);
    captureId.current = id;
    capture.current?.resolve(null);
    let resolve!: DraftCapture["resolve"];
    const result = new Promise<CaptureInput | null>((complete) => {
      resolve = complete;
    });
    capture.current = { result, resolve };
    if (!id) resolve(null);
    if (id) captureTimer.current = setTimeout(() => receivedCapture(id, null), 15_000);
    setPendingAnchor(value);
    setShowSidebar(true);
    setSelected(null);
    setError("");
    return true;
  }
  if (!data)
    return (
      <main className="center-page">
        <Logo />
        {error ? (
          <>
            <ErrorBanner message={error} />
            <Link className="button secondary" href="/">
              {t("home")}
            </Link>
          </>
        ) : (
          <Spinner label={t("loading")} />
        )}
      </main>
    );
  if (!data.user)
    return (
      <main className="review-auth">
        <header>
          <Logo />
          <span className="pill accent">{t("invitation")}</span>
          <LanguageSwitcher />
        </header>
        <div className="review-auth-content">
          <div className="invited-project">
            <span className="invited-icon" aria-hidden="true">
              {data.project.type === "website" ? <Globe size={22} /> : <FileText size={22} />}
            </span>
            <span>{t("welcome")}</span>
            <h2>{data.project.name}</h2>
            <p>{t("inviteDescription")}</p>
            <div className="invite-decoration" aria-hidden="true">
              <span>1</span>
              <span>2</span>
              <span>3</span>
            </div>
          </div>
          <AuthForm
            compact
            onSuccess={async () => {
              try {
                await refresh();
              } catch (e) {
                setError(e instanceof Error ? e.message : t("loadFailed"));
              }
            }}
          />
        </div>
        <ErrorBanner message={error} />
      </main>
    );
  const project = data.project;
  const readOnly = project.archived;
  const effectiveMode = readOnly ? "browse" : mode;
  const comments = data.comments.filter((c) => filter === "all" || c.status === filter);
  const openCount = data.comments.filter((c) => c.status === "open").length;
  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/r/${project.shareToken}` : "";
  const page = (number: number) => t("page", { number });
  const currentKey =
    project.type === "website"
      ? location
        ? `web:${location}`
        : null
      : pdfPage
        ? `pdf:${pdfPage.page}`
        : null;
  const groups = groupComments(comments, currentKey, page);
  const locationLabel =
    project.type === "website"
      ? location
        ? locationPath(location)
        : null
      : pdfPage
        ? t("pageOf", { number: pdfPage.page, count: pdfPage.count })
        : null;
  const people = contributors(data.comments);
  function startCommenting() {
    setMode("comment");
    // On narrow screens the panel covers the project: hide it so the next tap places a point.
    if (window.matchMedia(COMPACT_LAYOUT).matches) setShowSidebar(false);
  }
  function openShare() {
    setShareCopied(false);
    setShare(true);
  }
  return (
    <div className={`review-layout${effectiveMode === "comment" ? " is-comment-mode" : ""}`}>
      <header className="review-header">
        <div className="review-project-heading">
          <Tooltip content={t("back")} side="bottom" asChild>
            <Link
              href={data.canManage ? `/?workspace=${project.workspaceId}` : "/"}
              className="icon-button"
              aria-label={t("back")}
            >
              <ArrowLeft size={19} />
            </Link>
          </Tooltip>
          <span className="review-type" aria-hidden="true">
            {project.type === "website" ? <Globe size={17} /> : <FileText size={17} />}
          </span>
          <div className="review-title">
            <Tooltip content={project.name} side="bottom" asChild>
              <h1>{project.name}</h1>
            </Tooltip>
            {locationLabel && (
              <p className="review-location">
                <span className="sr-only">{t("currentLocation")} </span>
                {locationLabel}
              </p>
            )}
          </div>
          {readOnly && (
            <span className="pill review-archived">
              <Archive size={13} aria-hidden="true" />
              <span>{t("archived")}</span>
            </span>
          )}
        </div>
        <p className="sr-only" role="status">
          {effectiveMode === "comment" ? t("commentModeHint") : ""}
        </p>
        <div className="review-header-actions">
          {people.length > 0 && (
            <Tooltip content={people.map((person) => person.name).join(", ")} side="bottom">
              <span
                className="participants"
                role="img"
                aria-label={t("participants", { count: people.length })}
              >
                {people.slice(0, 3).map((person) => (
                  <Avatar key={person.id} name={person.name} size="small" />
                ))}
                {people.length > 3 && (
                  <span className="participants-more">+{people.length - 3}</span>
                )}
              </span>
            </Tooltip>
          )}
          <Tooltip content={t(showSidebar ? "hideFeedback" : "showFeedback")} side="bottom" asChild>
            <button
              ref={sidebarToggle}
              className="icon-button review-sidebar-toggle"
              aria-label={t(showSidebar ? "hideFeedback" : "showFeedback")}
              aria-expanded={showSidebar}
              aria-controls="review-feedback"
              onClick={() => toggleSidebar(!showSidebar)}
            >
              {showSidebar ? <PanelRightClose size={19} /> : <PanelRightOpen size={19} />}
              {!showSidebar && openCount > 0 && (
                <span className="toggle-badge" aria-hidden="true">
                  {openCount > 99 ? "99+" : openCount}
                </span>
              )}
            </button>
          </Tooltip>
          <Tooltip content={t(readOnly ? "shareArchived" : "share")} side="bottom">
            <button
              className="button primary share-button"
              onClick={openShare}
              disabled={readOnly}
              aria-label={t("share")}
            >
              <Share2 size={16} aria-hidden="true" />
              <span>{t("share")}</span>
            </button>
          </Tooltip>
          <details className="review-options" ref={options}>
            <Tooltip content={t("options")} side="bottom" asChild>
              <summary className="icon-button" aria-label={t("options")}>
                <MoreHorizontal size={20} />
              </summary>
            </Tooltip>
            <div className="review-options-panel">
              <div ref={setControlsHost} />
              <div className="review-option-row">
                <span>{t("language")}</span>
                <LanguageSwitcher />
              </div>
              {!readOnly && (
                <label className="review-option-row review-option-switch">
                  <span>{t("letterShortcut")}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={letterShortcut}
                    onChange={(event) => changeLetterShortcut(event.target.checked)}
                  />
                </label>
              )}
              {((project.type === "website" && !readOnly) || data.canManage) && (
                <div className="review-option-actions">
                  {project.type === "website" && !readOnly && (
                    <button
                      className="review-option-action"
                      onClick={() => {
                        if (options.current) options.current.open = false;
                        setOnboardingOpen(true);
                      }}
                    >
                      <CircleHelp size={17} aria-hidden="true" />
                      {t("onboardingReplay")}
                    </button>
                  )}
                  {data.canManage && (
                    <button
                      className="review-option-action"
                      onClick={() => {
                        if (options.current) options.current.open = false;
                        setSettings(true);
                      }}
                    >
                      <SlidersHorizontal size={17} aria-hidden="true" />
                      {t("settings")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </details>
        </div>
      </header>
      <div className={`review-body ${showSidebar ? "sidebar-open" : ""}`}>
        <main className="review-canvas">
          {project.type === "website" && readOnly ? (
            <div className="viewer-archived" role="status">
              <span className="viewer-state-icon" aria-hidden="true">
                <Archive size={24} />
              </span>
              <h2>{t("archivedTitle")}</h2>
              <p>{t("archivedDescription")}</p>
              {data.canManage && (
                <button className="button secondary" onClick={() => setSettings(true)}>
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  {t("settings")}
                </button>
              )}
            </div>
          ) : project.type === "website" && project.url ? (
            <WebsiteViewer
              token={token}
              url={project.url}
              mode={effectiveMode}
              comments={comments}
              draft={pendingAnchor?.type === "website" ? pendingAnchor : null}
              onAnchor={anchor}
              onCapture={receivedCapture}
              onCover={
                data.canManage && !project.cover && !readOnly ? saveAutomaticCover : undefined
              }
              selected={selected}
              onSelect={choose}
              focus={focus}
              viewport={viewport}
              controlsHost={controlsHost}
              dockHost={dockHost}
              onLocation={setLocation}
              onShortcut={shortcut}
            />
          ) : (
            <PdfViewer
              token={token}
              mode={effectiveMode}
              comments={comments}
              draft={pendingAnchor?.type === "pdf" ? pendingAnchor : null}
              onAnchor={anchor}
              onCapture={receivedCapture}
              onCover={
                data.canManage && !project.cover && !readOnly ? saveAutomaticCover : undefined
              }
              selected={selected}
              onSelect={choose}
              focus={focus}
              dockHost={dockHost}
              onPage={reportPdfPage}
            />
          )}
          <div className="review-dock">
            <div className="mode-switch" role="group" aria-label={t("mode")}>
              <Tooltip content={t("browseShortcut")} asChild>
                <button
                  className="mode-browse"
                  aria-label={t("browse")}
                  aria-pressed={effectiveMode === "browse"}
                  aria-keyshortcuts="Escape"
                  disabled={busy}
                  onClick={() => {
                    setMode("browse");
                    clearDraft();
                  }}
                >
                  <MousePointer2 size={16} aria-hidden="true" />
                  <span>{t("browse")}</span>
                </button>
              </Tooltip>
              <Tooltip content={letterShortcut ? t("commentShortcut") : t("comment")} asChild>
                <button
                  className="mode-comment"
                  aria-label={t("comment")}
                  aria-pressed={effectiveMode === "comment"}
                  aria-keyshortcuts={letterShortcut ? "C" : undefined}
                  onClick={() => setMode("comment")}
                  disabled={busy || readOnly}
                >
                  <MessageCirclePlus size={16} aria-hidden="true" />
                  <span>{t("comment")}</span>
                  {letterShortcut && <kbd aria-hidden="true">C</kbd>}
                </button>
              </Tooltip>
            </div>
            <div className="dock-controls" ref={setDockHost} />
            {project.type === "website" && !readOnly && (
              <div className="segmented viewport-switch" role="group" aria-label={t("viewport")}>
                <Tooltip content={t("desktop")} asChild>
                  <button
                    aria-label={t("desktop")}
                    aria-pressed={viewport === "desktop"}
                    onClick={() => setViewport("desktop")}
                  >
                    <Monitor size={16} />
                  </button>
                </Tooltip>
                <Tooltip content={t("mobile")} asChild>
                  <button
                    aria-label={t("mobile")}
                    aria-pressed={viewport === "mobile"}
                    onClick={() => setViewport("mobile")}
                  >
                    <Smartphone size={16} />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </main>
        <aside
          id="review-feedback"
          className="feedback-sidebar"
          aria-label={t("feedback")}
          inert={!showSidebar}
          aria-hidden={!showSidebar}
        >
          <div className="feedback-heading">
            <h2>{t("feedback")}</h2>
            <div className="feedback-heading-actions">
              {data.canManage && openCount > 0 && filter !== "resolved" && (
                <CopyPromptButton projectId={project.id} onError={setError} />
              )}
              <Tooltip content={t("hideFeedback")} asChild>
                <button
                  className="icon-button feedback-collapse"
                  aria-label={t("hideFeedback")}
                  onClick={() => toggleSidebar(false)}
                >
                  <PanelRightClose size={18} />
                </button>
              </Tooltip>
            </div>
          </div>
          <div className="segmented feedback-filters" role="group" aria-label={t("filters")}>
            <button aria-pressed={filter === "open"} onClick={() => setFilter("open")}>
              {t("open")}
              <span className="count">{openCount}</span>
            </button>
            <button aria-pressed={filter === "resolved"} onClick={() => setFilter("resolved")}>
              {t("resolved")}
              <span className="count">{data.comments.length - openCount}</span>
            </button>
            <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              {t("all")}
              <span className="count">{data.comments.length}</span>
            </button>
          </div>
          <ErrorBanner message={error} />
          <div className="feedback-scroll">
            {pendingAnchor && !readOnly && (
              <form className="new-feedback" onSubmit={submit}>
                <div className="new-feedback-title">
                  <span className="draft-pin" aria-hidden="true" />
                  <strong>{t("newComment")}</strong>
                  <span className="anchor-location">{anchorLocation(pendingAnchor, page)}</span>
                  <Tooltip content={t("cancelComment")} asChild>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={t("cancelComment")}
                      onClick={clearDraft}
                      disabled={busy}
                    >
                      <X size={16} />
                    </button>
                  </Tooltip>
                </div>
                <textarea
                  aria-label={t("yourComment")}
                  aria-describedby="new-feedback-shortcut"
                  placeholder={t("commentPlaceholder")}
                  value={body}
                  maxLength={10000}
                  disabled={busy}
                  onChange={(e) => setBody(e.target.value)}
                  onKeyDown={submitOnShortcut}
                  rows={4}
                  autoFocus
                  required
                />
                <div className="new-feedback-footer">
                  <span className="shortcut-hint" id="new-feedback-shortcut">
                    {t(appleKeyboard ? "shortcutHintMac" : "shortcutHint")}
                  </span>
                  <button className="button primary small" disabled={busy || !body.trim()}>
                    {busy ? (
                      <Spinner label={t("sending")} />
                    ) : (
                      <>
                        {t("publish")}
                        <Send size={14} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
            {comments.length
              ? groups.map((group) => (
                  <div className="feedback-group" key={group.key}>
                    <h3 className="feedback-group-title">
                      {group.pdf ? (
                        <FileText size={14} aria-hidden="true" />
                      ) : (
                        <Globe size={14} aria-hidden="true" />
                      )}
                      <span className="feedback-group-label">{group.label}</span>
                      {group.current && (
                        <span className="feedback-group-current">{t("thisPage")}</span>
                      )}
                      <span className="count">{group.items.length}</span>
                    </h3>
                    {group.items.map((comment) => (
                      <FeedbackCard
                        key={comment.id}
                        comment={comment}
                        selected={selected === comment.id}
                        onSelect={() => choose(comment.id)}
                        onStatus={() => updateStatus(comment)}
                        canResolve={
                          !readOnly && (data.canManage || data.user?.id === comment.author.id)
                        }
                        canCopyPrompt={data.canManage && comment.status === "open"}
                        onPromptError={setError}
                        readOnly={readOnly}
                        token={token}
                        onReply={refresh}
                      />
                    ))}
                  </div>
                ))
              : (!pendingAnchor || readOnly) && (
                  <div className="feedback-empty">
                    <span className="feedback-empty-icon" aria-hidden="true">
                      {filter === "open" && data.comments.length ? (
                        <CheckCircle2 size={22} />
                      ) : (
                        <MessageCircle size={22} />
                      )}
                    </span>
                    <h3>
                      {filter === "resolved"
                        ? t("emptyResolved")
                        : data.comments.length
                          ? t("emptyOpen")
                          : t("empty")}
                    </h3>
                    {!readOnly && (filter === "resolved" || !data.comments.length) && (
                      <p>
                        {filter === "resolved"
                          ? t("emptyResolvedHint")
                          : data.canManage
                            ? t("emptyManagerHint")
                            : t("emptyHint")}
                      </p>
                    )}
                    {!readOnly && filter !== "resolved" && !data.comments.length && (
                      <div className="feedback-empty-actions">
                        {effectiveMode === "browse" && (
                          <button className="button secondary small" onClick={startCommenting}>
                            <MessageCirclePlus size={16} aria-hidden="true" />
                            {t("startCommenting")}
                          </button>
                        )}
                        {data.canManage && (
                          <button className="button ghost small" onClick={openShare}>
                            <Share2 size={15} aria-hidden="true" />
                            {t("shareLinkAction")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
          </div>
        </aside>
      </div>
      {project.type === "website" && !readOnly && (
        <ReviewOnboarding
          autoShow={!data.canManage}
          open={onboardingOpen}
          onClose={() => setOnboardingOpen(false)}
        />
      )}
      {share && (
        <Modal title={t("shareTitle")} onClose={() => setShare(false)}>
          <p className="modal-description">
            {readOnly ? t("shareArchivedDescription") : t("shareDescription")}
          </p>
          <label htmlFor="share-url">{t("shareLink")}</label>
          <div className="share-input">
            <input id="share-url" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
            <button
              className="button primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  setShareCopied(true);
                } catch {
                  document.getElementById("share-url")?.focus();
                }
              }}
            >
              {shareCopied ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Copy size={16} aria-hidden="true" />
              )}
              {shareCopied ? t("copied") : t("copy")}
            </button>
          </div>
          <div className="share-steps">
            <p className="field-hint share-hint">{t("shareHint")}</p>
            <a
              className="button secondary"
              href={`mailto:?subject=${encodeURIComponent(
                t("shareEmailSubject", { name: project.name }),
              )}&body=${encodeURIComponent(
                `${t("shareEmailBody", { name: project.name })}\n\n${shareUrl}`,
              )}`}
            >
              <Mail size={16} aria-hidden="true" />
              {t("shareByEmail")}
            </a>
          </div>
          <span className="sr-only" role="status">
            {shareCopied ? t("copied") : ""}
          </span>
        </Modal>
      )}
      {settings && (
        <ProjectSettings data={data} onClose={() => setSettings(false)} onUpdated={refresh} />
      )}
    </div>
  );
}

function FeedbackCard({
  comment,
  selected,
  onSelect,
  onStatus,
  canResolve,
  canCopyPrompt,
  onPromptError,
  readOnly,
  token,
  onReply,
}: {
  comment: Feedback;
  selected: boolean;
  onSelect: () => void;
  onStatus: () => void;
  canResolve: boolean;
  canCopyPrompt: boolean;
  onPromptError: (message: string) => void;
  readOnly: boolean;
  token: string;
  onReply: () => Promise<unknown>;
}) {
  const t = useTranslations("review");
  const locale = useLocale();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const focusReply = useRef(false);
  const resolved = comment.status === "resolved";
  useEffect(() => {
    if (selected && focusReply.current) replyInput.current?.focus();
    focusReply.current = false;
  }, [selected]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (readOnly || !reply.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/reviews/${token}/comments/${comment.id}/replies`, {
        method: "POST",
        body: JSON.stringify({ body: reply.trim() }),
      });
      setReply("");
      await onReply();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("sendFailed"));
    } finally {
      setBusy(false);
    }
  }
  /** Clicking the comment text is a pointer shortcut; keyboard users use the open button. */
  function selectFromCard(event: MouseEvent<HTMLDivElement>) {
    // Portaled menus and dialogs bubble through React; only direct card content selects.
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    if (event.target.closest("button, a, input, textarea, select")) return;
    if (window.getSelection()?.toString()) return;
    onSelect();
  }
  return (
    <article
      className={`feedback-card${selected ? " selected" : ""}${resolved ? " is-resolved" : ""}`}
    >
      <div className="feedback-card-main" onClick={selectFromCard}>
        <div className="feedback-card-heading">
          <button
            className="feedback-select"
            onClick={onSelect}
            aria-label={t("openComment", { number: comment.number })}
          >
            <span className={`feedback-number${resolved ? " resolved" : ""}`}>
              {comment.number}
            </span>
            <span className="feedback-author-name">{comment.author.name}</span>
          </button>
          <time className="feedback-time" dateTime={comment.createdAt}>
            {relativeDate(comment.createdAt, locale)}
          </time>
          <FeedbackActions
            comment={comment}
            token={token}
            canResolve={canResolve}
            canCopyPrompt={canCopyPrompt}
            onStatus={onStatus}
            onSelect={onSelect}
            onPromptError={onPromptError}
          />
        </div>
        <p className="feedback-text">{comment.body}</p>
        <div className="feedback-card-meta">
          {resolved && (
            <span className="feedback-status">
              <CheckCircle2 size={13} aria-hidden="true" />
              {t("resolvedStatus")}
            </span>
          )}
          <button
            className="reply-expand"
            onClick={() => {
              focusReply.current = !readOnly;
              if (selected) replyInput.current?.focus();
              onSelect();
            }}
          >
            <MessageCircle size={13} aria-hidden="true" />
            {comment.replies.length
              ? t("replyCount", { count: comment.replies.length })
              : readOnly
                ? t("readOnly")
                : t("reply")}
          </button>
        </div>
      </div>
      {selected && (
        <div className="replies">
          {comment.replies.map((item) => (
            <div className="reply" key={item.id}>
              <div className="comment-author">
                <Avatar name={item.author.name} size="small" />
                <div>
                  <strong>{item.author.name}</strong>
                  <span>{relativeDate(item.createdAt, locale)}</span>
                </div>
              </div>
              <p>{item.body}</p>
            </div>
          ))}
          {readOnly ? (
            <p className="field-help">{t("conversationReadOnly")}</p>
          ) : (
            <form onSubmit={submit}>
              <textarea
                ref={replyInput}
                aria-label={t("replyTo", { number: comment.number })}
                rows={2}
                placeholder={t("replyPlaceholder")}
                maxLength={10000}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={submitOnShortcut}
                required
              />
              <ErrorBanner message={error} />
              <div className="reply-actions">
                {canResolve && (
                  <button
                    type="button"
                    className="button ghost small"
                    aria-label={t(resolved ? "reopenComment" : "resolveComment", {
                      number: comment.number,
                    })}
                    onClick={onStatus}
                  >
                    {resolved ? (
                      <Circle size={15} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={15} aria-hidden="true" />
                    )}
                    {t(resolved ? "reopen" : "resolve")}
                  </button>
                )}
                <button
                  className="button primary small reply-submit"
                  disabled={busy || !reply.trim()}
                >
                  {busy ? t("sending") : t("reply")}
                  <Send size={13} aria-hidden="true" />
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function ProjectSettings({
  data,
  onClose,
  onUpdated,
}: {
  data: ReviewData;
  onClose: () => void;
  onUpdated: () => Promise<unknown>;
}) {
  const t = useTranslations("review");
  const router = useRouter();
  const [name, setName] = useState(data.project.name);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rotate, setRotate] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState(data.project.workspaceId);
  const [workspaceError, setWorkspaceError] = useState("");
  const workspaceFailure = useEffectEvent(() => t("workspaceLoadError"));
  useEffect(() => {
    const controller = new AbortController();
    api<{ workspaces: Workspace[] }>("/api/workspaces", { signal: controller.signal })
      .then(({ workspaces }) => {
        if (!controller.signal.aborted) setWorkspaces(workspaces);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setWorkspaceError(error instanceof Error ? error.message : workspaceFailure());
      });
    return () => controller.abort();
  }, []);
  async function update(values: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ project: ReviewData["project"] }>(
        `/api/projects/${data.project.id}`,
        { method: "PATCH", body: JSON.stringify(values) },
      );
      if (values.rotateShareToken) {
        router.replace(`/r/${result.project.shareToken}`);
        return;
      }
      await onUpdated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("updateFailed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={t("settings")} onClose={onClose}>
      <form
        className="settings-name"
        onSubmit={(e) => {
          e.preventDefault();
          void update({ name });
        }}
      >
        <label htmlFor="settings-name">{t("projectName")}</label>
        <div className="settings-inline">
          <input
            id="settings-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
          />
          <button
            className="button primary settings-save"
            disabled={busy || !name.trim() || name === data.project.name}
          >
            <Check size={16} aria-hidden="true" />
            {t("save")}
          </button>
        </div>
      </form>
      <ProjectCoverSettings project={data.project} onUpdated={onUpdated} />
      {(workspaces.length > 1 || workspaceError) && (
        <div className="settings-section">
          <h3>{t("moveTitle")}</h3>
          <p>{t("moveDescription")}</p>
          <ErrorBanner message={workspaceError} />
          {workspaces.length > 1 && (
            <form
              className="workspace-move-form"
              onSubmit={(event) => {
                event.preventDefault();
                void update({ workspaceId });
              }}
            >
              <label htmlFor="project-workspace" className="sr-only">
                {t("destinationWorkspace")}
              </label>
              <div className="settings-inline">
                <select
                  id="project-workspace"
                  value={workspaceId}
                  onChange={(event) => setWorkspaceId(event.target.value)}
                  disabled={busy}
                >
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
                <button
                  className="button secondary"
                  disabled={busy || workspaceId === data.project.workspaceId}
                >
                  {t("moveProject")}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      <div className="settings-section">
        <h3>{t(data.project.archived ? "unarchiveTitle" : "archiveTitle")}</h3>
        <p>{t(data.project.archived ? "unarchiveDescription" : "archiveDescription")}</p>
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => update({ archived: !data.project.archived })}
        >
          <Archive size={16} aria-hidden="true" />
          {t(data.project.archived ? "unarchiveAction" : "archiveAction")}
        </button>
      </div>
      <div className="settings-section">
        <h3>{t("renewTitle")}</h3>
        <p>{t(rotate ? "renewConfirmDescription" : "renewDescription")}</p>
        <div className="settings-actions">
          <button
            className={rotate ? "button danger" : "button secondary"}
            disabled={busy}
            onClick={() => (rotate ? update({ rotateShareToken: true }) : setRotate(true))}
          >
            <RotateCcw size={15} aria-hidden="true" />
            {t(rotate ? "renewConfirm" : "renew")}
          </button>
          {rotate && (
            <button className="button ghost" disabled={busy} onClick={() => setRotate(false)}>
              {t("cancel")}
            </button>
          )}
        </div>
      </div>
      <ErrorBanner message={error} />
    </Modal>
  );
}
