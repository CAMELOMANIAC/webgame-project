import assert from "node:assert/strict";
import { test } from "node:test";
import { UseRaidConsumableSchema } from "./raid";

const basePayload = {
  raidId: "11111111-1111-4111-8111-111111111111",
  expectedVersion: 2,
  requestId: "22222222-2222-4222-8222-222222222222",
  slotIndex: 1,
};

test("UseRaidConsumableSchema는 기본 페이로드와 동기화 슬롯 쌍을 허용한다", () => {
  const withoutSlots = UseRaidConsumableSchema.safeParse(basePayload);
  assert.equal(withoutSlots.success, true);

  const withSlots = UseRaidConsumableSchema.safeParse({
    ...basePayload,
    equipment: [{ weaponMasterId: "wpn-1", slotIndex: 0 }],
    inventory: [{ weaponMasterId: "medkit", slotIndex: 1, quantity: 2 }],
  });
  assert.equal(withSlots.success, true);
  if (withSlots.success) {
    assert.deepEqual(withSlots.data.equipment, [
      { weaponMasterId: "wpn-1", slotIndex: 0 },
    ]);
    assert.deepEqual(withSlots.data.inventory, [
      { weaponMasterId: "medkit", slotIndex: 1, quantity: 2 },
    ]);
  }
});

test("UseRaidConsumableSchema는 equipment와 inventory 중 하나만 전달되면 거부한다", () => {
  const equipmentOnly = UseRaidConsumableSchema.safeParse({
    ...basePayload,
    equipment: [{ weaponMasterId: "wpn-1", slotIndex: 0 }],
  });
  assert.equal(equipmentOnly.success, false);

  const inventoryOnly = UseRaidConsumableSchema.safeParse({
    ...basePayload,
    inventory: [{ weaponMasterId: "medkit", slotIndex: 1, quantity: 1 }],
  });
  assert.equal(inventoryOnly.success, false);
});
