import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseOutfit,
  getEligibleClothes,
  getRecommendationMessage,
  getRecommendations,
} from "../recommendations.js";
import { applyOutfitWear } from "../outfitStorageCore.js";

const clothes = [
  { clothingId: "top-a", name: "上衣 A", category: "top", minTemp: 10, maxTemp: 25, wearCount: 0, lastWornDate: "" },
  { clothingId: "top-b", name: "上衣 B", category: "top", minTemp: 15, maxTemp: 28, wearCount: 1, lastWornDate: "2026-12-12" },
  { clothingId: "bottom-a", name: "下身 A", category: "bottom", minTemp: 10, maxTemp: 25, wearCount: 0, lastWornDate: "" },
  { clothingId: "bottom-b", name: "下身 B", category: "bottom", minTemp: 15, maxTemp: 28, wearCount: 1, lastWornDate: "2026-12-11" },
  { clothingId: "outer-a", name: "外套 A", category: "outer", minTemp: 12, maxTemp: 23, wearCount: 0, lastWornDate: "" },
  { clothingId: "too-cold", name: "過冷衣物", category: "top", minTemp: 0, maxTemp: 17, wearCount: 0, lastWornDate: "" },
];

test("filters inclusively by temperature and builds two distinct outfit combinations", () => {
  const boundary = {
    clothingId: "boundary",
    category: "top",
    minTemp: 18,
    maxTemp: 18,
  };
  const eligible = getEligibleClothes(18, [...clothes, boundary]);
  assert.equal(eligible.some(({ clothingId }) => clothingId === "too-cold"), false);
  assert.equal(eligible.some(({ clothingId }) => clothingId === "boundary"), true);

  const { outfitA, outfitB } = getRecommendations(18, clothes);
  assert.ok(outfitA);
  assert.ok(outfitB);
  assert.notDeepEqual(outfitA, outfitB);
  assert.notEqual(outfitA.topId, outfitB.topId);
  assert.notEqual(outfitA.bottomId, outfitB.bottomId);
  for (const outfit of [outfitA, outfitB]) {
    assert.ok(outfit.topId);
    assert.ok(outfit.bottomId);
    assert.ok(["", "outer-a"].includes(outfit.outerId));
  }
});

test("does not repeat an outfit when only one eligible top and bottom exist", () => {
  const limited = clothes.filter(({ clothingId }) => ["top-a", "bottom-a"].includes(clothingId));
  const recommendations = getRecommendations(18, limited);
  assert.ok(recommendations.outfitA);
  assert.equal(recommendations.outfitB, null);
  assert.match(getRecommendationMessage(18, limited, recommendations), /只能組成 1 套/u);
});

test("reports the missing clothing category instead of loosening temperature rules", () => {
  const noEligibleTop = clothes.filter(({ category }) => category === "bottom");
  const recommendations = getRecommendations(18, noEligibleTop);
  assert.equal(recommendations.outfitA, null);
  assert.equal(recommendations.outfitB, null);
  assert.match(getRecommendationMessage(18, noEligibleTop, recommendations), /缺少上衣/u);
});

test("records each unique clothing item once and shares an in-flight selection", async () => {
  const counts = new Map();
  const updateWearCount = async (clothingId) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    counts.set(clothingId, (counts.get(clothingId) ?? 0) + 1);
  };
  const outfit = { topId: "top-a", bottomId: "bottom-a", outerId: "top-a" };

  await Promise.all([
    chooseOutfit(outfit, updateWearCount),
    chooseOutfit(outfit, updateWearCount),
  ]);

  assert.deepEqual(Object.fromEntries(counts), { "top-a": 1, "bottom-a": 1 });
});

test("allows a later deliberate selection to record the outfit again", async () => {
  let updates = 0;
  const updateWearCount = async () => { updates += 1; };
  const outfit = { topId: "top-a", bottomId: "bottom-a", outerId: "" };

  await chooseOutfit(outfit, updateWearCount);
  await chooseOutfit(outfit, updateWearCount);
  assert.equal(updates, 4);
});

test("Firestore transaction core increments each chosen garment and writes lastWornDate", async () => {
  const clothesInStore = new Map([
    ["top-a", { ownerId: "user-1", wearCount: 2, lastWornDate: "2026-12-01" }],
    ["bottom-a", { ownerId: "user-1", wearCount: 0, lastWornDate: "" }],
  ]);
  const transaction = {
    get: async (reference) => ({
      exists: () => clothesInStore.has(reference.id),
      data: () => clothesInStore.get(reference.id),
    }),
    update: (reference, patch) => {
      const oldValue = clothesInStore.get(reference.id);
      clothesInStore.set(reference.id, {
        ...oldValue,
        wearCount: oldValue.wearCount + patch.wearCount.amount,
        lastWornDate: patch.lastWornDate,
      });
    },
  };

  await applyOutfitWear({
    db: {},
    clothingIds: ["top-a", "bottom-a", "top-a"],
    userId: "user-1",
    lastWornDate: "2026-12-16",
    doc: (_db, collection, id) => ({ collection, id }),
    increment: (amount) => ({ amount }),
    runTransaction: (_db, callback) => callback(transaction),
  });

  assert.deepEqual(clothesInStore.get("top-a"), {
    ownerId: "user-1", wearCount: 3, lastWornDate: "2026-12-16",
  });
  assert.deepEqual(clothesInStore.get("bottom-a"), {
    ownerId: "user-1", wearCount: 1, lastWornDate: "2026-12-16",
  });
});

test("Firestore transaction refuses an outfit item owned by another user", async () => {
  let updates = 0;
  const transaction = {
    get: async (reference) => ({
      exists: () => true,
      data: () => ({ ownerId: reference.id === "top-a" ? "user-1" : "user-2" }),
    }),
    update: () => { updates += 1; },
  };

  await assert.rejects(applyOutfitWear({
    db: {},
    clothingIds: ["top-a", "bottom-a"],
    userId: "user-1",
    lastWornDate: "2026-12-16",
    doc: (_db, collection, id) => ({ collection, id }),
    increment: (amount) => ({ amount }),
    runTransaction: (_db, callback) => callback(transaction),
  }), /不屬於目前登入者/u);
  assert.equal(updates, 0);
});
