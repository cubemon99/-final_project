import { db } from "./firebase.js";
import { getCurrentUserId, todayString } from "./sharedCloset.js";
import {
  doc, increment, runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { applyOutfitWear } from "./outfitStorageCore.js";

export async function recordOutfit(clothingIds) {
  const userId = getCurrentUserId();
  if (!userId) throw new Error("請先登入，再記錄穿著。");

  await applyOutfitWear({
    db,
    clothingIds,
    userId,
    lastWornDate: todayString(),
    doc,
    increment,
    runTransaction,
  });
}
