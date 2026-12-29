import type { ItemVisualTier } from "@webgame/types";

import * as styles from "./ItemSlot.css";

interface TierMarkProps {
  tier: ItemVisualTier;
  /** 왼쪽 아래에 다른 표시가 있는 칸에서는 위에 둔다. */
  placement?: "top" | "bottom";
}

/** T1은 막대 1개, T2는 2개, 유니크는 마름모, 소모품은 고리로 표시한다. 재료는 표시하지 않는다. */
export default function TierMark({
  tier,
  placement = "bottom",
}: TierMarkProps) {
  if (tier === "MATERIAL") return null;

  return (
    <span
      className={styles.tierMark({ placement })}
      data-testid="tier-mark"
      data-tier={tier}
      aria-hidden="true"
    >
      {tier === "UNIQUE" && <span className={styles.tierDiamond} />}
      {tier === "CONSUMABLE" && <span className={styles.tierRing} />}
      {(tier === "T1" || tier === "T2") && <span className={styles.tierBar} />}
      {tier === "T2" && <span className={styles.tierBar} />}
    </span>
  );
}
