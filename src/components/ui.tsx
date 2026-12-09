"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X, LoaderCircle, CircleAlert } from "lucide-react";
import Link from "next/link";
import { initials } from "@/lib/client";
import { useTranslations } from "next-intl";

/** The pin-shaped mark shared by the favicon, the app and the marketing website. */
export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="6" y="5" width="51" height="54" rx="19" fill="currentColor" />
      <path d="M6 36h20v23H6z" fill="currentColor" />
      <circle cx="31" cy="27" r="9" fill="none" stroke="#fff" strokeWidth="6" />
    </svg>
  );
}
export function Logo({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("common");
  return (
    <Link href="/" className="brand" aria-label={t("home")}>
      <BrandMark />
      {!compact && (
        <span>
          repère<span className="brand-dot">.</span>
        </span>
      )}
    </Link>
  );
}
export function Avatar({ name, size = "normal" }: { name: string; size?: "small" | "normal" }) {
  return (
    <span className={`avatar ${size === "small" ? "avatar-small" : ""}`} aria-label={name}>
      {initials(name)}
    </span>
  );
}
export function Spinner({ label }: { label?: string }) {
  const t = useTranslations("common");
  return (
    <span className="loading-inline">
      <LoaderCircle size={18} className="spin" aria-hidden="true" />
      {label ?? t("loading")}
    </span>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const t = useTranslations("common");
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`modal ${wide ? "modal-wide" : ""}`}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-content">
        <div className="modal-heading">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label={t("close")}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function ErrorBanner({ message }: { message: string }) {
  return message ? (
    <div className="error-banner" role="alert">
      <CircleAlert size={16} aria-hidden="true" />
      <span>{message}</span>
    </div>
  ) : null;
}
export function OpenSourceFooter() {
  const t = useTranslations("common");
  return (
    <span className="oss-label">
      <span className="status-dot" />
      {t("openSource")}
    </span>
  );
}
