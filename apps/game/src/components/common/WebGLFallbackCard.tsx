import { useId, useState } from "react";
import { RiAlertLine, RiArrowDownSLine } from "react-icons/ri";

import { chevronIcon } from "@/styles/controls.css";
import type { WebGLFaultReason } from "@/utils/webglRenderer";

import * as styles from "./WebGLFallbackCard.css";

export type WebGLFallbackVariant = "map" | "combat";

export interface WebGLFallbackCardProps {
  variant: WebGLFallbackVariant;
  reason: WebGLFaultReason;
  onRetry: () => void;
}

interface FallbackCopy {
  title: string;
  description: string;
  retryLabel: string;
  helpText: string;
}

function resolveFallbackCopy(
  variant: WebGLFallbackVariant,
  reason: WebGLFaultReason,
): FallbackCopy {
  const isCombat = variant === "combat";
  const retryLabel = isCombat
    ? "3D 전투 화면 다시 불러오기"
    : "3D 지도 다시 불러오기";
  const continuityHint = isCombat
    ? "상단 전투 로그와 조작은 계속 사용할 수 있습니다."
    : "가방과 임무통신은 계속 사용할 수 있습니다.";
  const helpText =
    "브라우저 설정에서 하드웨어 가속을 활성화한 뒤 페이지를 새로고침하거나, 다른 그래픽 탭을 닫고 다시 시도해 주세요.";

  if (reason === "context-lost") {
    return {
      title: isCombat
        ? "3D 전투 화면을 복구하는 중입니다"
        : "3D 지도 화면을 복구하는 중입니다",
      description: `그래픽 연결이 일시적으로 중단되어 복구를 기다리고 있습니다. ${continuityHint}`,
      retryLabel,
      helpText,
    };
  }

  if (reason === "unsupported") {
    return {
      title: isCombat
        ? "3D 전투 화면을 불러올 수 없습니다"
        : "3D 지도를 불러올 수 없습니다",
      description: `현재 브라우저 환경에서 3D 그래픽을 사용할 수 없습니다. ${continuityHint}`,
      retryLabel,
      helpText,
    };
  }

  return {
    title: isCombat
      ? "3D 전투 화면을 불러올 수 없습니다"
      : "3D 지도를 불러올 수 없습니다",
    description: `브라우저 그래픽 가속이 꺼져 있거나 일시적인 연결이 끊어졌습니다. ${continuityHint}`,
    retryLabel,
    helpText,
  };
}

export function WebGLFallbackCard({
  variant,
  reason,
  onRetry,
}: WebGLFallbackCardProps) {
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const helpContentId = useId();
  const copy = resolveFallbackCopy(variant, reason);

  return (
    <div
      className={styles.overlay({ variant })}
      role="status"
      aria-live="polite"
      data-testid={`webgl-fallback-${variant}`}
      data-fault-reason={reason}
    >
      <section className={styles.card}>
        <div className={styles.headerRow}>
          <div className={styles.iconBadge} aria-hidden="true">
            <RiAlertLine />
          </div>
          <h2 className={styles.title}>{copy.title}</h2>
        </div>

        <p className={styles.description}>{copy.description}</p>

        <button type="button" className={styles.retryButton} onClick={onRetry}>
          {copy.retryLabel}
        </button>

        <div className={styles.helpSection}>
          <button
            type="button"
            className={styles.helpToggle}
            aria-expanded={isHelpOpen}
            aria-controls={helpContentId}
            onClick={() => setIsHelpOpen((prev) => !prev)}
          >
            <span>그래픽 도움말 보기</span>
            <RiArrowDownSLine
              aria-hidden="true"
              className={chevronIcon({ open: isHelpOpen })}
            />
          </button>
          {isHelpOpen && (
            <p id={helpContentId} className={styles.helpContent}>
              {copy.helpText}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
