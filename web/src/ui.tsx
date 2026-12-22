import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BriefcaseBusiness,
  Check,
  CircleAlert,
  LoaderCircle,
  X,
} from "lucide-react";
import { api, message } from "./api";

export function useResource<T>(
  path: string,
  authenticated = false,
  enabled = true,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<T>(path, { signal: controller.signal }, authenticated)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((error) => {
        if (active) {
          setError(message(error));
          setData(undefined);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [path, authenticated, enabled, revision]);
  return {
    data,
    error,
    loading,
    refresh: () => setRevision((value) => value + 1),
    setData,
  };
}

export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = "modal-heading";
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "modal-wide" : ""}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="modal-top">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-button"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ErrorNotice({
  children,
  retry,
}: {
  children: ReactNode;
  retry?: () => void;
}) {
  return (
    <div className="error-notice" role="alert">
      <CircleAlert size={19} />
      <span>{children}</span>
      {retry && <button onClick={retry}>Try again</button>}
    </div>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle size={22} className="spin" />
      {text}
    </div>
  );
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <BriefcaseBusiness size={28} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

const palette = ["lilac", "peach", "mint", "blue"];
export function CompanyMark({
  name,
  large = false,
}: {
  name: string;
  large?: boolean;
}) {
  const letters = name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const shade =
    palette[
      [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) %
        palette.length
    ];
  return (
    <div
      aria-hidden="true"
      className={`company-mark ${shade} ${large ? "large" : ""}`}
    >
      {letters}
    </div>
  );
}

export const typeLabels: Record<string, string> = {
  full_time: "Full time",
  part_time: "Part time",
  contract: "Contract",
  internship: "Internship",
};
export const statusLabels: Record<string, string> = {
  applied: "Applied",
  shortlisted: "Shortlisted",
  rejected: "Not selected",
  hired: "Hired",
};
export function Status({ value }: { value: string }) {
  return (
    <span className={`status status-${value}`}>
      {value === "hired" && <Check size={13} />}
      {statusLabels[value] || value}
    </span>
  );
}
export function salary(min: number | null, max: number | null) {
  const number = (value: number) =>
    new Intl.NumberFormat("en-IN").format(value);
  if (min !== null && max !== null) return `${number(min)} – ${number(max)}`;
  if (min !== null) return `From ${number(min)}`;
  if (max !== null) return `Up to ${number(max)}`;
  return "Pay not listed";
}
export function date(value: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}
