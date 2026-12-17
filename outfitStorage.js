import { db } from "./firebase.js";
import { getCurrentUserId } from "./sharedCloset.js";
import {
  doc, getDoc, increment, runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { applyOutfitWear, dailyOutfit, outfitDay } from "./outfitStorageCore.js";

export async function getDailyOutfit() {
  const userId = getCurrentUserId();
  if (!userId) return null;
  const snapshot = await getDoc(doc(db, "users", userId));
  return dailyOutfit(snapshot.data()?.dailyOutfit);
}

export async function recordOutfit(clothingIds, outfit) {
  const userId = getCurrentUserId();
  if (!userId) throw new Error("請先登入，再記錄穿著。");

  await applyOutfitWear({
    db,
    clothingIds,
    userId,
    lastWornDate: outfitDay(),
    doc,
    increment,
    runTransaction,
    selectionRef: outfit ? doc(db, "users", userId) : undefined,
    selection: outfit ? { topId: outfit.topId, bottomId: outfit.bottomId, outerId: outfit.outerId || "" } : undefined,
  });
}
