import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateBackpackSlotCount,
  calculateEntryDelayMinutes,
  calculateLoadoutTotalValue,
  ENTRY_DELAY_RULES,
  findNextAvailableBackpackSlotIndex,
  formatRaidTime,
  swapEquipmentBackpack,
} from "@webgame/types";

function fixture({ full = false, equipped = false } = {}) {
  const equipment = Array.from({ length: 6 }, (_, slotIndex) => ({
    id: `empty-wpn-${slotIndex}`,
    slotIndex,
    weaponMaster: null as { id: string } | null,
  }));
  const inventory = Array.from({ length: 32 }, (_, slotIndex) => ({
    id: `empty-inv-${slotIndex}`,
    slotIndex,
    quantity: 0,
    weaponMaster: null as { id: string } | null,
  }));
  inventory[0] = {
    id: "stack",
    slotIndex: 0,
    quantity: 3,
    weaponMaster: { id: "a" },
  };
  if (equipped)
    equipment[0] = { id: "equipped", slotIndex: 0, weaponMaster: { id: "b" } };
  if (full)
    for (let slotIndex = 1; slotIndex < 32; slotIndex++) {
      inventory[slotIndex] = {
        id: `item-${slotIndex}`,
        slotIndex,
        quantity: 1,
        weaponMaster: { id: "c" },
      };
    }
  return { equipment, inventory };
}

test("묶음에서 하나만 장착하고 나머지 수량과 고유 ID를 유지한다", () => {
  const { equipment, inventory } = fixture();
  assert.equal(
    swapEquipmentBackpack(equipment, inventory, 0, 0, () => "unique"),
    true,
  );
  assert.equal(equipment[0]?.weaponMaster?.id, "a");
  assert.equal(inventory[0]?.quantity, 2);
  assert.notEqual(equipment[0]?.id, inventory[0]?.id);
});

test("묶음과 장착 무기를 교환할 때 기존 장비를 빈 가방 슬롯으로 옮긴다", () => {
  const { equipment, inventory } = fixture({ equipped: true });
  assert.equal(
    swapEquipmentBackpack(equipment, inventory, 0, 0, () => "unique"),
    true,
  );
  assert.equal(equipment[0]?.weaponMaster?.id, "a");
  assert.equal(inventory[0]?.quantity, 2);
  assert.equal(inventory[1]?.weaponMaster?.id, "b");
  assert.equal(inventory[1]?.quantity, 1);
});

test("교환할 장비를 보관할 자리가 없으면 변경하지 않는다", () => {
  const { equipment, inventory } = fixture({ equipped: true, full: true });
  const before = structuredClone({ equipment, inventory });
  assert.equal(swapEquipmentBackpack(equipment, inventory, 0, 0), false);
  assert.deepEqual({ equipment, inventory }, before);
});

test("단일 장비를 빈 가방 슬롯으로 해제하면 수량 한 개를 유지한다", () => {
  const { equipment, inventory } = fixture({ equipped: true });
  assert.equal(swapEquipmentBackpack(equipment, inventory, 0, 1), true);
  assert.equal(equipment[0]?.weaponMaster, null);
  assert.equal(inventory[1]?.quantity, 1);
  assert.equal(inventory[1]?.weaponMaster?.id, "b");
});

test("소지품 가치 및 진입 지연 시간을 계산하고 포맷한다", () => {
  const equipment = [
    { weaponMaster: { value: 150 } },
    { weaponMaster: { value: 50 } },
    { weaponMaster: null },
  ];
  const inventory = [
    { weaponMaster: { value: 100 }, quantity: 2 },
    { weaponMaster: null, quantity: 0 },
  ];

  const totalValue = calculateLoadoutTotalValue(equipment, inventory);
  assert.equal(totalValue, 400); // 150 + 50 + (100 * 2) = 400

  const delayMinutes = calculateEntryDelayMinutes(totalValue);
  assert.equal(delayMinutes, 110); // 400 가치 -> 110분 지연

  assert.equal(formatRaidTime(delayMinutes), "01:50");
  assert.equal(formatRaidTime(0), "00:00");
  assert.equal(formatRaidTime(75), "01:15");

  // 1구간: 150까지 50당 30분 (150 가치 = 약체 구간 종료 90분)
  assert.equal(calculateEntryDelayMinutes(49), 0);
  assert.equal(calculateEntryDelayMinutes(50), 30);
  assert.equal(calculateEntryDelayMinutes(95), 30);
  assert.equal(calculateEntryDelayMinutes(145), 60);
  assert.equal(calculateEntryDelayMinutes(150), 90);
  // 2구간: 150~500에서 90분 -> 120분 (500 가치 = 2티어 등장 시각)
  assert.equal(calculateEntryDelayMinutes(208), 90);
  assert.equal(calculateEntryDelayMinutes(267), 100);
  assert.equal(calculateEntryDelayMinutes(499), 110);
  assert.equal(calculateEntryDelayMinutes(500), 120);
  // 3구간: 500 초과분 125당 10분, 최대 210분(03:30) 상한 적용
  assert.equal(ENTRY_DELAY_RULES.maxDelayMinutes, 210);
  assert.equal(calculateEntryDelayMinutes(1000), 160);
  assert.equal(calculateEntryDelayMinutes(1500), 200);
  assert.equal(calculateEntryDelayMinutes(1625), 210);
  assert.equal(calculateEntryDelayMinutes(2000), 210);
  assert.equal(calculateEntryDelayMinutes(2930), 210);
  assert.equal(calculateEntryDelayMinutes(3690), 210);
  assert.equal(formatRaidTime(calculateEntryDelayMinutes(3690)), "03:30");
  // 가치가 오르면 지연이 줄어들지 않고 상한을 넘지 않는다.
  for (let value = 0; value < 4000; value += 5) {
    const current = calculateEntryDelayMinutes(value);
    const next = calculateEntryDelayMinutes(value + 5);
    assert.ok(next >= current);
    assert.ok(next <= ENTRY_DELAY_RULES.maxDelayMinutes);
  }
  assert.equal(calculateEntryDelayMinutes(0), 0);
  assert.equal(calculateEntryDelayMinutes(-10), 0);
});

test("가방 슬롯은 최소 18칸을 유지하고 가득 차면 1줄(6칸)씩 확장한다", () => {
  assert.equal(calculateBackpackSlotCount([]), 18);
  assert.equal(calculateBackpackSlotCount([0]), 18);
  assert.equal(calculateBackpackSlotCount([16]), 18);
  assert.equal(calculateBackpackSlotCount([17]), 24);
  assert.equal(calculateBackpackSlotCount([22]), 24);
  assert.equal(calculateBackpackSlotCount([23]), 30);
  assert.equal(calculateBackpackSlotCount([35]), 42);

  assert.equal(findNextAvailableBackpackSlotIndex([]), 0);
  assert.equal(findNextAvailableBackpackSlotIndex([0, 1, 3]), 2);
  assert.equal(
    findNextAvailableBackpackSlotIndex(Array.from({ length: 40 }, (_, i) => i)),
    40,
  );
});
