import {db} from "./firebase.js";
import {doc,getDoc,setDoc} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {PREFERENCE_VERSION,validatePreferences,needsOnboarding,safeReturnTo} from "./preferenceData.js";
export async function getUserPreferences(){const userId=localStorage.getItem("userId");if(!userId)return null;const snap=await getDoc(doc(db,"users",userId));return {userId,...(snap.exists()?snap.data():{})};}
export async function ensurePreferenceOnboarding(returnTo="./index.html"){
 const user=await getUserPreferences();
 if(needsOnboarding(user)){location.replace("./Onboarding.html?returnTo="+encodeURIComponent(safeReturnTo(returnTo)));return {redirected:true,preferences:null};}
 return {redirected:false,preferences:user?.onboardingStatus==="completed"?user.preferences||null:null};
}
export async function saveUserPreferences(input,{skip=false}={}){
 const userId=localStorage.getItem("userId");if(!userId)throw new Error("請先登入，再儲存個人喜好。");
 const preferences=skip?null:validatePreferences(input);
 await setDoc(doc(db,"users",userId),{preferences,onboardingVersion:PREFERENCE_VERSION,onboardingStatus:skip?"skipped":"completed",preferencesUpdatedAt:Date.now()},{merge:true});
 return preferences;
}
