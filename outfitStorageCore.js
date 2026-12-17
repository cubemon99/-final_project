export function outfitDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function dailyOutfit(value, date = outfitDay()) {
  if (value?.date !== date || typeof value.topId !== "string" || !value.topId || typeof value.bottomId !== "string" || !value.bottomId) return null;
  return { date, topId: value.topId, bottomId: value.bottomId, outerId: typeof value.outerId === "string" ? value.outerId : "" };
}

export async function applyOutfitWear({
  db,
  clothingIds,
  userId,
  lastWornDate,
  doc,
  increment,
  runTransaction,
  selectionRef,
  selection,
}) {
  if (!userId) throw new Error("請先登入，再記錄穿著。");
  const uniqueIds = [...new Set((clothingIds ?? []).filter(Boolean))];
  if (!uniqueIds.length) throw new Error("穿搭中沒有可記錄的衣物。");

  await runTransaction(db, async (transaction) => {
    const saved = selectionRef ? await transaction.get(selectionRef) : null;
    const current = dailyOutfit(saved?.data()?.dailyOutfit, lastWornDate);
    // A reload, duplicate click or transaction retry must never count a saved choice twice.
    if (selection && current && ["topId", "bottomId", "outerId"].every(key => (current[key] || "") === (selection[key] || ""))) return;
    const clothingRefs = uniqueIds.map((clothingId) => doc(db, "clothes", clothingId));
    const snapshots = await Promise.all(clothingRefs.map((ref) => transaction.get(ref)));
    if (snapshots.some((snapshot) => !snapshot.exists() || snapshot.data()?.ownerId !== userId)) {
      throw new Error("穿搭中的衣物不存在或不屬於目前登入者，沒有記錄穿著。");
    }
    for (const ref of clothingRefs) {
      transaction.update(ref, { wearCount: increment(1), lastWornDate });
    }
    if (selectionRef && selection) transaction.set(selectionRef, { dailyOutfit: { ...selection, date: lastWornDate } }, { merge: true });
  });
}
