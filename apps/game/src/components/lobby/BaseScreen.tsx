import { type ReactNode, useState } from "react";

import { page } from "@/styles/theme.css";

import * as styles from "./BaseScreen.css";

export function BaseScreen({
  title,
  description,
  portraitSrc,
  headerExtra,
  compactHeader = false,
  children,
}: {
  title: string;
  description?: string;
  portraitSrc?: string;
  headerExtra?: ReactNode;
  compactHeader?: boolean;
  children?: ReactNode;
}) {
  const [isScrolled, setIsScrolled] = useState(false);

  return (
    <div
      className={`${page} ${styles.scrollPage}`}
      onScroll={(event) => {
        if (compactHeader) return;
        const nextScrolled = event.currentTarget.scrollTop > 8;
        if (nextScrolled !== isScrolled) {
          setIsScrolled(nextScrolled);
        }
      }}
    >
      <div className={styles.lobbyContainer}>
        <header
          className={`${styles.headerArea} ${compactHeader ? styles.headerAreaCompact : isScrolled ? styles.headerAreaScrolled : ""}`}
        >
          {portraitSrc && (
            <div
              className={styles.headerPortraitWrap({
                hidden: !compactHeader && isScrolled,
                compact: compactHeader,
              })}
              aria-hidden="true"
            >
              <img
                src={portraitSrc}
                alt=""
                className={styles.headerPortraitImage}
              />
            </div>
          )}
          <div
            className={styles.headerContent({
              withPortrait:
                Boolean(portraitSrc) && (compactHeader || !isScrolled),
              compact: compactHeader,
            })}
          >
            <h1
              className={`${styles.mainTitle} ${compactHeader || isScrolled ? styles.mainTitleCompact : ""}`}
            >
              {title}
            </h1>
            {headerExtra && (
              <div className={styles.headerChipRow}>{headerExtra}</div>
            )}
            {description && <p className={styles.leadText}>{description}</p>}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
