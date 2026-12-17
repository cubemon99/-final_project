import {QUESTIONS,PREFERENCE_VERSION,emptyPreferences,validatePreferences,togglePreference,optionLabels,thermalOffset,safeReturnTo} from "./preferenceData.js";
import {getUserPreferences,saveUserPreferences} from "./preferences.js";
const $=id=>document.getElementById(id);
let answers=emptyPreferences(),step=0,busy=false,draftKey="";
const returnTo=safeReturnTo(new URLSearchParams(location.search).get("returnTo"));
function message(text=""){$("onboardingStatus").textContent=text;}
function create(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function remember(){if(!draftKey)return;try{localStorage.setItem(draftKey,JSON.stringify({step,answers}));}catch{}}
function readDraft(user){
 draftKey=`preference-draft-v${PREFERENCE_VERSION}:${user.userId}`;
 try{const saved=JSON.parse(localStorage.getItem(draftKey)||"null");if(!saved)return;const clean=emptyPreferences();for(const question of QUESTIONS){const valid=value=>question.options.some(option=>option.id===value);clean[question.id]=question.max===1?(valid(saved.answers?.[question.id])?saved.answers[question.id]:""):(Array.isArray(saved.answers?.[question.id])?[...new Set(saved.answers[question.id])].filter(valid).slice(0,question.max):[]);}answers=clean;step=Number.isInteger(saved.step)?Math.min(6,Math.max(0,saved.step)):0;if(step===6)validatePreferences(answers);}catch{step=0;}
}
function render({focus=false}={}){
 $("welcomeScreen").hidden=step!==0;$("questionScreen").hidden=step<1||step>5;$("resultScreen").hidden=step!==6;message();
 if(step>=1&&step<=5){const question=QUESTIONS[step-1];$("questionTitle").textContent=question.title;$("questionHelp").textContent=question.help||(question.max===1?"單選":"可複選，最多 2 項");$("nextQuestion").textContent=step===5?"完成":"下一題";
 const progress=$("quizProgress");progress.replaceChildren();progress.setAttribute("aria-valuenow",String(step));progress.setAttribute("aria-valuetext",`第 ${step} 題，共 5 題`);for(let index=0;index<5;index++)progress.append(create('span',index<step?'is-complete':''));
 const options=$("questionOptions");options.className=question.layout?'option-grid':'option-list';options.setAttribute('role','group');options.setAttribute('aria-label',question.title);options.replaceChildren();
 for(const option of question.options){const selected=question.max===1?answers[question.id]===option.id:answers[question.id].includes(option.id);const button=create('button','choice-card'+(selected?' is-selected':''));button.type='button';button.setAttribute('aria-pressed',String(selected));button.setAttribute('aria-label',option.label);
 if(question.layout==='styles'){const image=create('div','style-photo');image.dataset.style=option.id;image.setAttribute('role','img');image.setAttribute('aria-label',option.label+'穿搭示意圖（AI 生成）');button.append(image,create('strong','',option.label));}
 else if(question.layout==='colors'){const palette=create('div','color-palette');palette.setAttribute('aria-hidden','true');for(const swatch of option.swatches){const color=create('span');color.style.backgroundColor=swatch;palette.append(color);}button.append(palette,create('strong','',option.label));}
 else{const text=create('div');text.append(create('strong','',option.label),create('small','',option.description));const dot=create('span','selection-dot');dot.setAttribute('aria-hidden','true');button.append(text,dot);}
 button.onclick=()=>{try{answers[question.id]=question.max===1?option.id:togglePreference(answers[question.id],option.id,question.max);remember();render();const target=[...options.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')===option.label);target?.focus({preventScroll:true});}catch(error){message(error.message);}};options.append(button);
 }
 if(focus)$('questionTitle').focus({preventScroll:true});
 }else if(step===6){const styles=$('summaryStyles');styles.replaceChildren();optionLabels('styles',answers.styles).forEach(label=>styles.append(create('span','',label)));const facts=$('summaryFacts');facts.replaceChildren();const offset=thermalOffset(answers);for(const [label,value] of [['常穿場合',optionLabels('occasions',answers.occasions).join('／')],['偏好色系',optionLabels('colors',answers.colors).join('／')],['版型',optionLabels('fit',answers.fit).join('')],['體感',optionLabels('thermal',answers.thermal).join('')+(offset?`（${offset>0?'+':'−'}${Math.abs(offset)}°C）`:'')]]){const row=create('div');row.append(create('dt','',label),create('dd','',value));facts.append(row);}if(focus)$('resultScreen').querySelector('h1').focus({preventScroll:true});}
 remember();
}
function validQuestion(){const question=QUESTIONS[step-1],value=answers[question.id];return question.max===1?Boolean(value):Array.isArray(value)&&value.length>=1&&value.length<=question.max;}
async function persist(skip=false){if(busy)return;busy=true;document.querySelectorAll('button').forEach(button=>{button.disabled=true;});message('正在儲存你的偏好…');try{await saveUserPreferences(answers,{skip});if(draftKey)localStorage.removeItem(draftKey);location.replace(returnTo);}catch(error){message('儲存失敗：'+error.message);document.querySelectorAll('button').forEach(button=>{button.disabled=false;});}finally{busy=false;}}
$('startQuiz').onclick=()=>{step=1;render({focus:true});};$('skipQuiz').onclick=()=>persist(true);
$('previousQuestion').onclick=()=>{if(step>0)step--;render({focus:true});window.scrollTo(0,0);};
$('nextQuestion').onclick=()=>{if(!validQuestion()){message('請先選擇'+(step<=3?'至少 1 項':'1 項')+'再繼續。');return;}step++;render({focus:true});window.scrollTo(0,0);};
$('restartQuiz').onclick=()=>{answers=emptyPreferences();step=1;render({focus:true});};$('finishQuiz').onclick=()=>persist();
async function init(){document.querySelectorAll('button').forEach(button=>{button.disabled=true;});try{const user=await getUserPreferences();if(!user){message('請先登入，才能把喜好存到你的帳號。');$('onboardingLogin').hidden=false;return;}readDraft(user);document.querySelectorAll('button').forEach(button=>{button.disabled=false;});render();}catch(error){message('無法讀取帳號：'+error.message);$('onboardingLogin').hidden=false;}}
init();
