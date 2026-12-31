import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { RiArrowDownSLine } from "react-icons/ri";

import * as baseStyles from "@/components/lobby/BaseScreen.css";
import { chevronIcon } from "@/styles/controls.css";
import { page } from "@/styles/theme.css";
import {
  formatFaultPath,
  formatFaultTimestamp,
  resolveSystemFaultInfo,
  type SystemFaultKind,
} from "@/utils/systemFault";

import * as styles from "./SystemFaultScreen.css";

export interface SystemFaultScreenProps {
  kind: SystemFaultKind;
  error?: unknown;
  code?: string;
  title?: string;
  description?: string;
  capturedAt?: Date;
  onReturnBase?: () => void;
  onReload?: () => void;
}

export function SystemFaultScreen({
  kind,
  error,
  code,
  title,
  description,
  capturedAt,
  onReturnBase,
  onReload,
}: SystemFaultScreenProps) {
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [defaultCapturedAt] = useState(() => new Date());
  const diagnosticsId = useId();

  const resolved = resolveSystemFaultInfo(kind, error);
  const faultCode = code ?? resolved.code;
  const faultTitle = title ?? resolved.title;
  const faultDescription = description ?? resolved.description;
  const faultPath =
    typeof window !== "undefined"
      ? formatFaultPath(window.location.hash, window.location.pathname)
      : "#/";
  const faultTimestamp = formatFaultTimestamp(capturedAt ?? defaultCapturedAt);

  const handleReturnBase = () => {
    if (onReturnBase) {
      onReturnBase();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.hash = "#/base";
    }
  };

  const handleReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const content = (
    <div className={styles.overlay} role="alert" aria-live="assertive">
      <main className={`${page} ${baseStyles.scrollPage} ${styles.column}`}>
        <div className={`${baseStyles.lobbyContainer} ${styles.container}`}>
          <header className={`${baseStyles.headerArea} ${styles.header}`}>
            <p className={`${baseStyles.subTitle} ${styles.eyebrow}`}>
              SYSTEM RECOVERY
            </p>
            <h1 className={`${baseStyles.mainTitle} ${styles.headerTitle}`}>
              시스템 복구
            </h1>
          </header>

          <div className={styles.body}>
            <section className={styles.faultSummary}>
              <div className={styles.codeBadge}>{faultCode}</div>
              <h2 className={styles.faultTitle}>{faultTitle}</h2>
              <p className={styles.faultDescription}>{faultDescription}</p>
            </section>

            <section className={styles.diagnosticDrawer}>
              <button
                type="button"
                className={styles.diagnosticToggle}
                aria-expanded={isDiagnosticsOpen}
                aria-controls={diagnosticsId}
                onClick={() => setIsDiagnosticsOpen((prev) => !prev)}
              >
                <span>진단 정보 보기</span>
                <RiArrowDownSLine
                  aria-hidden="true"
                  className={chevronIcon({ open: isDiagnosticsOpen })}
                />
              </button>
              {isDiagnosticsOpen && (
                <div id={diagnosticsId} className={styles.diagnosticDetails}>
                  <div>CODE: {faultCode}</div>
                  <div>PATH: {faultPath}</div>
                  <div>TIME: {faultTimestamp}</div>
                </div>
              )}
            </section>

            <section className={styles.actions}>
              <button
                type="button"
                className={styles.primaryAction}
                onClick={handleReturnBase}
              >
                거점으로 복귀
              </button>
              <button
                type="button"
                className={styles.secondaryAction}
                onClick={handleReload}
              >
                페이지 새로고침
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }

  return content;
}
