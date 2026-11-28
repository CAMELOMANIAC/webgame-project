import { createFileRoute, Link } from "@tanstack/react-router";

import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as styles from "@/components/lobby/BaseScreen.css";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { useGetStash } from "@/utils/hooks/useGetStash";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";

export const Route = createFileRoute("/field/user/")({
  component: BasePreview,
});

function BasePreview() {
  const stash = useGetStash();
  useQueryErrorToast(stash.error, {
    key: "field-user-stash-error",
    onRetry: () => void stash.refetch(),
  });

  return (
    <BaseScreen title="거점 미리보기">
      <Link to="/field" className={styles.missionLink}>
        탐사로 돌아가기 →
      </Link>
      <CharacterCollection readOnly />
      <section className={styles.sectionPanel}>
        <h2 className={styles.sectionHeader}>거점 공용 창고</h2>
        {stash.isLoading && <p>창고를 불러오는 중입니다.</p>}
        {stash.isSuccess &&
          (stash.data.length ? (
            <ul className={styles.itemGrid}>
              {stash.data.map((item) => (
                <li key={item.id} className={styles.previewItem}>
                  <span className={styles.itemName}>
                    {item.weaponMaster.name}
                  </span>
                  <span className={styles.quantityBadge}>×{item.quantity}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.emptyMessage}>보관 중인 물품이 없습니다.</p>
          ))}
      </section>
    </BaseScreen>
  );
}
