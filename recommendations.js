import { preferenceScore } from "./preferenceData.js";
import { RECOMMEND_COUNT } from "./constants.js";

function wearCount(clothing) {
  return Number.isFinite(clothing.wearCount) && clothing.wearCount >= 0
    ? clothing.wearCount
    : 0;
}

export function getEligibleClothes(currentTemp, clothes) {
  if (!Number.isInteger(currentTemp)) throw new Error("實測氣溫必須是攝氏整數。");

  const eligibleById = new Map();
  for (const clothing of clothes ?? []) {
    if (clothing?.clothingId && Number.isFinite(clothing.minTemp) &&
        Number.isFinite(clothing.maxTemp) &&
        clothing.minTemp <= currentTemp && currentTemp <= clothing.maxTemp) {
      eligibleById.set(clothing.clothingId, clothing);
    }
  }

  return [...eligibleById.values()].sort((first, second) => (
    wearCount(first) - wearCount(second) ||
    String(first.lastWornDate ?? "").localeCompare(String(second.lastWornDate ?? "")) ||
    first.clothingId.localeCompare(second.clothingId)
  ));
}

function outfitIds(outfit) {
  return [outfit.topId, outfit.bottomId, outfit.outerId].filter(Boolean);
}

function outfitSignature(outfit) {
  return JSON.stringify([outfit.topId, outfit.bottomId, outfit.outerId || ""]);
}

function compareWear(first, second, clothesById) {
  const firstClothes = outfitIds(first).map((id) => clothesById.get(id));
  const secondClothes = outfitIds(second).map((id) => clothesById.get(id));
  const firstCount = firstClothes.reduce((total, clothing) => total + wearCount(clothing), 0);
  const secondCount = secondClothes.reduce((total, clothing) => total + wearCount(clothing), 0);
  if (firstCount !== secondCount) return firstCount - secondCount;

  const firstDates = firstClothes.map((clothing) => String(clothing.lastWornDate ?? "")).sort();
  const secondDates = secondClothes.map((clothing) => String(clothing.lastWornDate ?? "")).sort();
  for (let index = 0; index < Math.min(firstDates.length, secondDates.length); index += 1) {
    const dateOrder = firstDates[index].localeCompare(secondDates[index]);
    if (dateOrder) return dateOrder;
  }
  return outfitSignature(first).localeCompare(outfitSignature(second));
}

export function getRecommendations(currentTemp, clothes, preferences = null) {
  const eligible = getEligibleClothes(currentTemp, clothes);
  const tops = eligible.filter(({ category }) => category === "top");
  const bottoms = eligible.filter(({ category }) => category === "bottom");
  const outers = eligible.filter(({ category }) => category === "outer");
  if (!tops.length || !bottoms.length) return { outfitA: null, outfitB: null };

  const clothesById = new Map(eligible.map((clothing) => [clothing.clothingId, clothing]));
  const outerOptions = ["", ...outers.map(({ clothingId }) => clothingId)];
  const candidatesBySignature = new Map();

  for (const top of tops) {
    for (const bottom of bottoms) {
      if (top.clothingId === bottom.clothingId) continue;
      for (const outerId of outerOptions) {
        if (outerId && (outerId === top.clothingId || outerId === bottom.clothingId)) continue;
        const outfit = { topId: top.clothingId, bottomId: bottom.clothingId, outerId };
        candidatesBySignature.set(outfitSignature(outfit), outfit);
      }
    }
  }

  const outfitPreference = outfit => {
    const pieces = outfitIds(outfit).map(id=>clothesById.get(id));
    return pieces.reduce((sum,clothing)=>sum+preferenceScore(clothing,preferences),0)/pieces.length;
  };
  const candidates = [...candidatesBySignature.values()].sort((first, second) => (
    outfitPreference(second)-outfitPreference(first) || compareWear(first, second, clothesById)
  ));
  const outfitA = candidates[0] ?? null;
  if (!outfitA || RECOMMEND_COUNT < 2) return { outfitA, outfitB: null };

  const remaining = candidates.filter((candidate) => outfitSignature(candidate) !== outfitSignature(outfitA));
  remaining.sort((first, second) => {
    const firstBaseChanges = Number(first.topId !== outfitA.topId) + Number(first.bottomId !== outfitA.bottomId);
    const secondBaseChanges = Number(second.topId !== outfitA.topId) + Number(second.bottomId !== outfitA.bottomId);
    return secondBaseChanges - firstBaseChanges || outfitPreference(second)-outfitPreference(first) || compareWear(first, second, clothesById);
  });

  return { outfitA, outfitB: remaining[0] ?? null };
}

export function getRecommendationMessage(currentTemp, clothes, recommendations) {
  const eligible = getEligibleClothes(currentTemp, clothes);
  const tops = eligible.filter(({ category }) => category === "top").length;
  const bottoms = eligible.filter(({ category }) => category === "bottom").length;
  const outers = eligible.filter(({ category }) => category === "outer").length;
  const available = [recommendations?.outfitA, recommendations?.outfitB].filter(Boolean).length;
  const countText = `符合溫度的衣物：上衣 ${tops} 件、下身 ${bottoms} 件、外套 ${outers} 件。`;

  if (!tops || !bottoms) {
    const missing = [!tops && "上衣", !bottoms && "下身"].filter(Boolean).join("、");
    return `${countText}缺少${missing}，目前無法組成穿搭。`;
  }
  if (available === 1) return `${countText}目前只能組成 1 套不重複穿搭。`;
  if (!available) return `${countText}目前無法組成不重複穿搭。`;
  return "以下兩套符合實測氣溫，優先安排較少穿、較久沒穿的衣物。";
}

const pendingChoices = new Map();

export function chooseOutfit(outfit, updateWearCount) {
  if (!outfit?.topId || !outfit?.bottomId) throw new Error("請選擇包含上衣與下身的完整穿搭。");
  const clothingIds = [...new Set([outfit.topId, outfit.bottomId, outfit.outerId].filter(Boolean))];
  if (!clothingIds.length) throw new Error("穿搭中沒有可記錄的衣物。");

  const choiceKey = JSON.stringify([...clothingIds].sort());
  const existingChoice = pendingChoices.get(choiceKey);
  if (existingChoice) return existingChoice;

  const operation = (async () => {
    if (updateWearCount) {
      for (const clothingId of clothingIds) await updateWearCount(clothingId);
      return;
    }

    const { recordOutfit } = await import("./outfitStorage.js");
    await recordOutfit(clothingIds, outfit);
  })();
  pendingChoices.set(choiceKey, operation);
  return operation.finally(() => {
    if (pendingChoices.get(choiceKey) === operation) pendingChoices.delete(choiceKey);
  });
}
