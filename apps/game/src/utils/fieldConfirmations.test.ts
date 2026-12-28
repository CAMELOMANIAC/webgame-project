import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createFieldDiscardKey,
  formatExtractionLootLossWarning,
  formatFieldDiscardNotice,
  isFieldDiscardConfirmationActive,
  isFieldExtractionConfirmationActive,
  shouldConfirmFieldExtraction,
} from "./fieldConfirmations.ts";

describe("fieldConfirmations utilities", () => {
  describe("discard confirmation", () => {
    it("creates distinct keys per source, itemId, and slotIndex", () => {
      const equipKey = createFieldDiscardKey("equipment", "item-1", 0);
      const bagKey = createFieldDiscardKey("backpack", "item-1", 0);
      const otherSlotKey = createFieldDiscardKey("backpack", "item-1", 1);

      assert.notEqual(equipKey, bagKey);
      assert.notEqual(bagKey, otherSlotKey);
    });

    it("activates only when armed key matches and player is raiding out of combat/navigation", () => {
      const key = createFieldDiscardKey("equipment", "rifle-1", 0);

      assert.equal(
        isFieldDiscardConfirmationActive({
          armedKey: key,
          currentKey: key,
          isCombat: false,
          isNavigating: false,
          isRaiding: true,
        }),
        true,
      );

      assert.equal(
        isFieldDiscardConfirmationActive({
          armedKey: key,
          currentKey: createFieldDiscardKey("backpack", "medkit-1", 2),
          isCombat: false,
          isNavigating: false,
          isRaiding: true,
        }),
        false,
      );

      assert.equal(
        isFieldDiscardConfirmationActive({
          armedKey: key,
          currentKey: key,
          isCombat: true,
          isNavigating: false,
          isRaiding: true,
        }),
        false,
      );

      assert.equal(
        isFieldDiscardConfirmationActive({
          armedKey: key,
          currentKey: key,
          isCombat: false,
          isNavigating: true,
          isRaiding: true,
        }),
        false,
      );

      assert.equal(
        isFieldDiscardConfirmationActive({
          armedKey: key,
          currentKey: key,
          isCombat: false,
          isNavigating: false,
          isRaiding: false,
        }),
        false,
      );
    });

    it("formats discard notice with item name, quantity/weight, and permanent deletion warning", () => {
      const singleNotice = formatFieldDiscardNotice({
        name: "전술 단검",
        quantity: 1,
        weight: 1.2,
      });
      assert.equal(
        singleNotice,
        "전술 단검 (1.2kg)을(를) 영구 폐기합니다. 폐기한 아이템은 되돌릴 수 없습니다.",
      );

      const stackNotice = formatFieldDiscardNotice({
        name: "붕대",
        quantity: 3,
        weight: 0.3,
      });
      assert.equal(
        stackNotice,
        "붕대 (×3 · 0.9kg)을(를) 영구 폐기합니다. 폐기한 아이템은 되돌릴 수 없습니다.",
      );
    });
  });

  describe("extraction confirmation", () => {
    it("requires confirmation only when pendingLoot is non-empty", () => {
      assert.equal(shouldConfirmFieldExtraction(0), false);
      assert.equal(shouldConfirmFieldExtraction(1), true);
      assert.equal(shouldConfirmFieldExtraction(3), true);
    });

    it("activates only when loot signature matches and resets on combat, movement, or loot changes", () => {
      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1|loot-2:2",
          currentLootKey: "loot-1:1|loot-2:2",
          pendingLootCount: 2,
          isCombat: false,
          isMoving: false,
          canExtract: true,
        }),
        true,
      );

      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1|loot-2:2",
          currentLootKey: "loot-2:2",
          pendingLootCount: 1,
          isCombat: false,
          isMoving: false,
          canExtract: true,
        }),
        false,
      );

      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1",
          currentLootKey: "loot-1:1",
          pendingLootCount: 0,
          isCombat: false,
          isMoving: false,
          canExtract: true,
        }),
        false,
      );

      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1",
          currentLootKey: "loot-1:1",
          pendingLootCount: 1,
          isCombat: true,
          isMoving: false,
          canExtract: true,
        }),
        false,
      );

      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1",
          currentLootKey: "loot-1:1",
          pendingLootCount: 1,
          isCombat: false,
          isMoving: true,
          canExtract: true,
        }),
        false,
      );

      assert.equal(
        isFieldExtractionConfirmationActive({
          confirmingLootKey: "loot-1:1",
          currentLootKey: "loot-1:1",
          pendingLootCount: 1,
          isCombat: false,
          isMoving: false,
          canExtract: false,
        }),
        false,
      );
    });

    it("formats extraction warning matching the approved design copy", () => {
      assert.equal(
        formatExtractionLootLossWarning(2),
        "미수령 전리품 2개가 영구 삭제됩니다",
      );
    });
  });
});
