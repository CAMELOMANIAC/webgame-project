import * as styles from "./SurvivorPortraitFallback.css";

interface SurvivorPortraitFallbackProps {
  monogram: string;
  code: string;
  variantKey: string;
  tone?: "dark" | "light";
  state?: "default" | "selected" | "idle" | "raiding";
  dead?: boolean;
  compact?: boolean;
}

export function SurvivorPortraitFallback({
  monogram,
  code,
  variantKey,
  tone = "dark",
  state = "default",
  dead = false,
  compact = false,
}: SurvivorPortraitFallbackProps) {
  return (
    <div
      className={styles.root({ tone, state, dead })}
      data-portrait-fallback={variantKey}
    >
      <svg
        viewBox="0 0 100 120"
        preserveAspectRatio="xMidYMin slice"
        className={styles.silhouette({ tone })}
        aria-hidden="true"
      >
        <circle cx="50" cy="36" r="18" fill="currentColor" />
        <path
          d="M18 112 C20 79, 34 64, 50 64 C66 64, 80 79, 82 112 Z"
          fill="currentColor"
        />
      </svg>
      <div className={styles.badge({ tone })}>
        <span className={styles.monogram}>{monogram}</span>
        {!compact && <span className={styles.code({ tone })}>{code}</span>}
      </div>
    </div>
  );
}
