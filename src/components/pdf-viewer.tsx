"use client";
import { Tooltip } from "./tooltip";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import type { CaptureInput, Feedback, PdfAnchor } from "../../shared/types";
import { encodeCapture, newCaptureId } from "../../shared/capture-canvas";
import { ADD_COMMENT_CURSOR, COMMENT_CURSOR } from "../../preview/cursor";
import { Spinner, ErrorBanner } from "./ui";
export function PdfViewer({
  token,
  mode,
  comments,
  draft,
  onAnchor,
  onCapture,
  onCover,
  selected,
  onSelect,
  focus,
  dockHost,
  onPage,
}: {
  token: string;
  mode: "browse" | "comment";
  comments: Feedback[];
  draft: PdfAnchor | null;
  onAnchor: (a: PdfAnchor, captureId: string | null) => void;
  onCapture: (captureId: string, capture: CaptureInput | null) => void;
  onCover?: (capture: CaptureInput) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  focus: Feedback | null;
  /** Floating review bar: pages and zoom. */
  dockHost: HTMLElement | null;
  onPage?: (page: number, count: number) => void;
}) {
  const t = useTranslations("pdf");
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<"loadFailed" | "renderFailed" | null>(null);
  const [completed, setCompleted] = useState<{
    pdf: PDFDocumentProxy;
    pageNumber: number;
    zoom: number;
  } | null>(null);
  const ready =
    !!pdf &&
    !error &&
    completed?.pdf === pdf &&
    completed.pageNumber === pageNumber &&
    completed.zoom === zoom;
  const rendering = !error && !ready;
  const canvas = useRef<HTMLCanvasElement>(null);
  const loadedToken = useRef<string | null>(null);
  const documentPage = useRef<HTMLDivElement>(null);
  const coverCallback = useRef(onCover);
  const coverAttempted = useRef<string | null>(null);
  const coverRequest = useRef<object | null>(null);
  const coverEnabled = !!onCover;
  useEffect(() => {
    coverCallback.current = onCover;
    if (!onCover) coverRequest.current = null;
  }, [onCover]);
  useEffect(
    () => () => {
      coverRequest.current = null;
    },
    [token],
  );
  const [size, setSize] = useState({ width: 680, height: 880 });
  useEffect(() => {
    let active = true;
    let destroy: (() => void) | undefined;
    async function load() {
      try {
        const pdfjs = await import("pdfjs-dist");
        const assets = `/pdfjs/${pdfjs.version}/`;
        pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
        const task = pdfjs.getDocument({
          url: `/api/reviews/${token}/file`,
          withCredentials: true,
          cMapUrl: `${assets}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${assets}standard_fonts/`,
          wasmUrl: `${assets}wasm/`,
          iccUrl: `${assets}iccs/`,
          useSystemFonts: true,
        });
        destroy = () => {
          void task.destroy();
        };
        const document = await task.promise;
        if (active) {
          loadedToken.current = token;
          setPdf(document);
        }
      } catch {
        if (active) {
          setError("loadFailed");
        }
      }
    }
    void load();
    return () => {
      active = false;
      destroy?.();
    };
  }, [token]);
  useEffect(() => {
    if (!pdf) return;
    const document = pdf;
    let cancelled = false;
    let cancelRender: (() => void) | undefined;
    async function render() {
      try {
        const page = await document.getPage(pageNumber);
        if (cancelled || !canvas.current) return;
        // Changing the bitmap invalidates its previous completion, even if the reader quickly returns to that page.
        setCompleted(null);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (680 / base.width) * zoom });
        const ratio = window.devicePixelRatio || 1;
        const element = canvas.current;
        element.width = Math.floor(viewport.width * ratio);
        element.height = Math.floor(viewport.height * ratio);
        setSize({ width: viewport.width, height: viewport.height });
        const task = page.render({
          canvas: element,
          viewport,
          transform: [ratio, 0, 0, ratio, 0, 0],
        });
        cancelRender = () => task.cancel();
        await task.promise;
        if (!cancelled) {
          setCompleted({ pdf: document, pageNumber, zoom });
          setError(null);
        }
      } catch (e) {
        if (!cancelled && !(e instanceof Error && e.name === "RenderingCancelledException")) {
          setError("renderFailed");
        }
      }
    }
    void render();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdf, pageNumber, zoom]);
  useEffect(() => {
    if (pdf) onPage?.(pageNumber, pdf.numPages);
  }, [pdf, pageNumber, onPage]);
  useEffect(() => {
    if (focus?.anchor.type === "pdf") {
      const page = focus.anchor.page;
      queueMicrotask(() => {
        setPageNumber(page);
      });
    }
  }, [focus]);
  useEffect(() => {
    if (
      !coverEnabled ||
      !ready ||
      loadedToken.current !== token ||
      coverAttempted.current === token
    )
      return;
    coverAttempted.current = token;
    if (pageNumber !== 1 || !canvas.current) return;
    const request = {};
    coverRequest.current = request;
    // encodeCapture copies immediately, before a page/zoom change can reuse this bitmap.
    void encodeCapture(canvas.current, {
      pointX: 0.5,
      pointY: 0.5,
      capturedAt: new Date().toISOString(),
    }).then(
      (capture) => {
        if (coverRequest.current !== request) return;
        coverRequest.current = null;
        coverCallback.current?.(capture);
      },
      () => {
        if (coverRequest.current === request) coverRequest.current = null;
      },
    );
  }, [coverEnabled, ready, pageNumber, token]);
  useEffect(() => {
    if (!ready || focus?.anchor.type !== "pdf" || focus.anchor.page !== pageNumber) return;
    documentPage.current
      ?.querySelector(`[data-comment-id="${CSS.escape(focus.id)}"]`)
      ?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  }, [focus, ready, pageNumber]);
  return (
    <div className="pdf-viewer">
      {dockHost &&
        createPortal(
          <div className="pdf-controls" role="group" aria-label={t("controls")}>
            <div className="pdf-pagination">
              <Tooltip content={t("previous")}>
                <button
                  className="icon-button"
                  aria-label={t("previous")}
                  disabled={pageNumber <= 1}
                  onClick={() => {
                    setPageNumber((p) => p - 1);
                  }}
                >
                  <ChevronLeft size={18} />
                </button>
              </Tooltip>
              <label>
                <span>{t("page")}</span>
                <input
                  aria-label={t("pageNumber")}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={pdf?.numPages || 1}
                  value={pageNumber}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isInteger(n) && n >= 1 && pdf && n <= pdf.numPages) {
                      setPageNumber(n);
                    }
                  }}
                />
                {t("pageCount", { count: pdf?.numPages || "…" })}
              </label>
              <Tooltip content={t("next")}>
                <button
                  className="icon-button"
                  aria-label={t("next")}
                  disabled={!pdf || pageNumber >= pdf.numPages}
                  onClick={() => {
                    setPageNumber((p) => p + 1);
                  }}
                >
                  <ChevronRight size={18} />
                </button>
              </Tooltip>
            </div>
            <span className="dock-divider" aria-hidden="true" />
            <div className="pdf-zoom">
              <Tooltip content={t("zoomOut")}>
                <button
                  className="icon-button"
                  aria-label={t("zoomOut")}
                  disabled={zoom <= 0.5}
                  onClick={() => {
                    setZoom((z) => Math.max(0.5, z - 0.25));
                  }}
                >
                  <Minus size={17} />
                </button>
              </Tooltip>
              <span>{Math.round(zoom * 100)} %</span>
              <Tooltip content={t("zoomIn")}>
                <button
                  className="icon-button"
                  aria-label={t("zoomIn")}
                  disabled={zoom >= 2}
                  onClick={() => {
                    setZoom((z) => Math.min(2, z + 0.25));
                  }}
                >
                  <Plus size={17} />
                </button>
              </Tooltip>
            </div>
          </div>,
          dockHost,
        )}
      <ErrorBanner message={error ? t(error) : ""} />
      <div className="pdf-scroll">
        <div
          ref={documentPage}
          className={`pdf-page ${mode === "comment" ? "is-commenting" : ""}`}
          aria-busy={rendering}
          style={{
            width: size.width,
            aspectRatio: `${size.width}/${size.height}`,
            // The same native cursor as website reviews; it becomes a plain bubble once placed.
            cursor:
              mode === "comment" && ready
                ? draft?.page === pageNumber
                  ? COMMENT_CURSOR
                  : ADD_COMMENT_CURSOR
                : undefined,
          }}
          onClick={(e) => {
            if (mode !== "comment" || !ready) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (!canvas.current) return;
            const point = {
              pointX: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
              pointY: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              capturedAt: new Date().toISOString(),
            };
            const captureId = newCaptureId();
            const capture = encodeCapture(canvas.current, point);
            onAnchor(
              { type: "pdf", page: pageNumber, x: point.pointX, y: point.pointY },
              captureId,
            );
            void capture.then(
              (value) => onCapture(captureId, value),
              () => onCapture(captureId, null),
            );
          }}
        >
          <canvas ref={canvas} aria-label={t("canvas", { number: pageNumber })} />
          {ready &&
            comments
              .filter((c) => c.anchor.type === "pdf" && c.anchor.page === pageNumber)
              .map((comment) => {
                const anchor = comment.anchor as PdfAnchor;
                return (
                  <button
                    key={comment.id}
                    className={`annotation-pin ${selected === comment.id ? "selected" : ""} ${comment.status === "resolved" ? "resolved" : ""}`}
                    aria-label={t("comment", { number: comment.number })}
                    data-comment-id={comment.id}
                    style={{ left: `${anchor.x * 100}%`, top: `${anchor.y * 100}%` }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(comment.id);
                    }}
                  >
                    {comment.number}
                  </button>
                );
              })}
          {ready && draft?.page === pageNumber && (
            <span
              className="annotation-pin is-draft"
              aria-hidden="true"
              style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}
            />
          )}
          {rendering && !error && (
            <div className="pdf-loading">
              <Spinner label={t("loading")} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
