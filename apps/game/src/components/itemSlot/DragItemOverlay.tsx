import * as styles from "./DragItemOverlay.css";
import ItemSlotContent from "./ItemSlotContent";

interface DragItemOverlayProps {
  name: string;
  itemId?: string;
  iconKey?: string;
}

/** 끄는 동안 손끝을 따라다니는 아이템 그림과 이름. */
export default function DragItemOverlay({
  name,
  itemId,
  iconKey,
}: DragItemOverlayProps) {
  return (
    <div className={styles.container}>
      <span className={styles.tile}>
        <ItemSlotContent
          name={name}
          itemId={itemId}
          iconKey={iconKey}
          showCraftTags={false}
        />
      </span>
      <span className={styles.name}>{name}</span>
    </div>
  );
}
