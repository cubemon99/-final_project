export async function applyOutfitWear({
  db,
  clothingIds,
  userId,
  lastWornDate,
  doc,
  increment,
  runTransaction,
}) {
  if (!userId) throw new Error("請先登入，再記錄穿著。");
  const uniqueIds = [...new Set((clothingIds ?? []).filter(Boolean))];
  if (!uniqueIds.length) throw new Error("穿搭中沒有可記錄的衣物。");

  await runTransaction(db, async (transaction) => {
    const clothingRefs = uniqueIds.map((clothingId) => doc(db, "clothes", clothingId));
    const snapshots = await Promise.all(clothingRefs.map((ref) => transaction.get(ref)));
    if (snapshots.some((snapshot) => !snapshot.exists() || snapshot.data()?.ownerId !== userId)) {
      throw new Error("穿搭中的衣物不存在或不屬於目前登入者，沒有記錄穿著。");
    }
    for (const ref of clothingRefs) {
      transaction.update(ref, { wearCount: increment(1), lastWornDate });
    }
  });
}
