export const PREFERENCE_VERSION=1;
export const QUESTIONS=[
 {id:"occasions",title:"你平常都在什麼場合穿？",max:2,options:[{id:"work",label:"上班／上課",description:"每天通勤、在辦公室或學校"},{id:"daily",label:"休閒日常",description:"逛街、朋友聚會"},{id:"sport",label:"運動",description:"健身、戶外活動"},{id:"date",label:"約會聚餐",description:"需要稍微打扮"},{id:"formal",label:"正式場合",description:"面試、活動、典禮"}]},
 {id:"styles",title:"你偏好哪種風格？",max:2,layout:"styles",options:[{id:"minimal",label:"簡約"},{id:"street",label:"街頭"},{id:"korean",label:"韓系"},{id:"sporty",label:"運動"},{id:"japanese",label:"日系"},{id:"vintage",label:"復古"}]},
 {id:"colors",title:"你比較常選哪種色系？",max:2,layout:"colors",options:[{id:"neutral",label:"中性色",swatches:["#e6e4df","#999999","#292929"]},{id:"earth",label:"大地色",swatches:["#c7b998","#a88a60","#8a7b61","#5c4937"]},{id:"muted",label:"低飽和",swatches:["#9db1bf","#a7b29e","#c8a9a7","#b9a9c7"]},{id:"bright",label:"鮮明亮色",swatches:["#ed5427","#f2c300","#3089a8","#438d62"]}]},
 {id:"fit",title:"你喜歡的版型？",max:1,options:[{id:"fitted",label:"合身",description:"貼合身形，俐落"},{id:"relaxed",label:"寬鬆",description:"舒適有空間，帶點慵懶"},{id:"flexible",label:"看場合",description:"依情況調整"}]},
 {id:"thermal",title:"你的體感比較偏？",max:1,help:"單選，會影響推薦的溫度判斷",options:[{id:"cold",label:"偏怕冷",description:"推薦時體感溫度 −2°C"},{id:"normal",label:"一般",description:"依氣溫直接判斷"},{id:"hot",label:"偏怕熱",description:"推薦時體感溫度 ＋2°C"}]},
];
export function emptyPreferences(){return {occasions:[],styles:[],colors:[],fit:"",thermal:""};}
export function validatePreferences(input){
 const clean={};
 for(const question of QUESTIONS){const values=question.max===1?[input?.[question.id]]:input?.[question.id];
  if(!Array.isArray(values)||!values.length||values.length>question.max||new Set(values).size!==values.length||values.some(value=>!question.options.some(option=>option.id===value)))throw new Error(`請完成「${question.title}」${question.max>1?`（最多 ${question.max} 項）`:""}`);
  clean[question.id]=question.max===1?values[0]:[...values];
 }
 return {...clean,version:PREFERENCE_VERSION};
}
export function thermalOffset(preferences){return preferences?.thermal==="cold"?-2:preferences?.thermal==="hot"?2:0;}
export function optionLabels(id,values){const question=QUESTIONS.find(item=>item.id===id);return (Array.isArray(values)?values:[values]).map(value=>question?.options.find(option=>option.id===value)?.label).filter(Boolean);}
export function togglePreference(current,value,max){if(current.includes(value))return current.filter(item=>item!==value);if(current.length>=max)throw new Error(`最多選 ${max} 項，請先取消一個選項。`);return [...current,value];}
export function needsOnboarding(user){return Boolean(user?.userId)&&!(user.onboardingVersion===PREFERENCE_VERSION&&["completed","skipped"].includes(user.onboardingStatus));}
export function safeReturnTo(value){try{const url=new URL(value||"./index.html","https://app.invalid/");if(url.origin!=="https://app.invalid"||!["/","/index.html","/TodayScreen.html","/SharedClosetScreen.html"].includes(url.pathname))return "./index.html";return "."+url.pathname+(url.pathname==="/SharedClosetScreen.html"&&url.searchParams.get("view")==="mine"?"?view=mine":"");}catch{return "./index.html";}}
export function preferenceScore(clothing,preferences){
 if(!preferences)return 0;
 const styleLabels=optionLabels("styles",preferences.styles||[]),colorMap={neutral:["white","black","gray"],earth:["beige","brown"],muted:["blue","green"],bright:["red","yellow","orange"]};
 let score=(clothing.styles||[]).some(style=>styleLabels.includes(style))?2:0;
 if((preferences.colors||[]).some(color=>(colorMap[color]||[]).includes(clothing.color)))score+=1;
 if(clothing.fit&&clothing.fit===preferences.fit)score+=1;
 return score;
}
