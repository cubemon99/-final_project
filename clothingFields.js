export const CLOTHING_CATEGORIES={top:"上身",bottom:"下身",outer:"外套",dress:"洋裝",shoes:"鞋",accessory:"配件"};
export const COLORS={white:"白",black:"黑",blue:"藍",beige:"米",green:"綠",red:"紅"};
export function clothingFields(data) {
  const name=String(data.name||"").trim(), photoUrl=String(data.photoUrl||"").trim();
  if (!name || name.length>40) throw new Error("請填寫 1–40 字的衣物名稱");
  if (!CLOTHING_CATEGORIES[data.category]) throw new Error("請選擇衣物類別");
  if (!Number.isFinite(data.minTemp)||!Number.isFinite(data.maxTemp)||data.minTemp < -20||data.maxTemp>50||data.minTemp>data.maxTemp) throw new Error("請確認適合溫度下限不大於上限（-20 至 50°C）");
  if (photoUrl && !/^https:\/\//i.test(photoUrl) && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photoUrl)) throw new Error("請使用圖片上傳或有效的 HTTPS 照片網址");
  if (photoUrl.length>330000) throw new Error("照片過大，請重新選擇較小的照片");
  return {name,category:data.category,size:String(data.size||"M").slice(0,12),photoUrl,imageKey:["shirt","coat","pants"].includes(data.imageKey)?data.imageKey:"none",isLendable:data.isLendable===true,minTemp:data.minTemp,maxTemp:data.maxTemp,color:COLORS[data.color]?data.color:"white",seasons:(data.seasons||[]).filter(v=>["春夏","秋冬"].includes(v)),styles:(data.styles||[]).filter(v=>["簡約","日系","街頭"].includes(v)),rainSuitable:data.rainSuitable===true};
}
