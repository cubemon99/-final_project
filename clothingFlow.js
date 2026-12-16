import {addClothing,editClothing,setClothingArchived} from "./sharedCloset.js";
import {CLOTHING_CATEGORIES,COLORS} from "./clothingFields.js";
const $=id=>document.getElementById(id);
let ui, editing=null, detail=null, uploadedPhoto="", processingPhoto=false, photoVersion=0;
const selected=id=>[...$(id).querySelectorAll('[aria-pressed="true"]')].map(button=>button.dataset.value);
function setChoices(id,values) {$(id).querySelectorAll('button[data-value]').forEach(button=>{const active=values.includes(button.dataset.value);button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});}
function showPhoto(url) {$("uploadPreview").hidden=!url;$("uploadPreview").src=url||"";$("uploadPrompt").hidden=Boolean(url);}
export function openClothingForm(clothing=null) {
  editing=clothing;photoVersion++;processingPhoto=false;$("clothingForm").reset();uploadedPhoto="";$("photoUploadStatus").textContent="";
  $("clothingFormTitle").textContent=clothing?"編輯衣服":"新增衣服";
  $("saveClothingButton").textContent=clothing?"儲存修改":"儲存到衣櫃";$("saveClothingButton").disabled=false;
  for(const [id,key] of [["clothingName","name"],["clothingSize","size"],["clothingPhoto","imageKey"],["clothingMinTemp","minTemp"],["clothingMaxTemp","maxTemp"]]) {
    if(clothing?.[key]!==undefined) $(id).value=clothing[key];
  }
  if(clothing?.photoUrl?.startsWith('data:')) uploadedPhoto=clothing.photoUrl;
  else $("clothingPhotoUrl").value=clothing?.photoUrl||"";
  $("clothingLendable").checked=clothing?.isLendable===true;
  setChoices('categoryChoices',[clothing?.category||'top']);setChoices('colorChoices',[clothing?.color||'white']);
  setChoices('seasonChoices',clothing?.seasons||['春夏']);setChoices('styleChoices',clothing?.styles||['簡約']);setChoices('rainChoices',[clothing?.rainSuitable===false?'no':'yes']);
  showPhoto(clothing?.photoUrl||"");ui.showView('clothingFormView');
}
export function openClothingDetails(clothing) {
  detail=clothing;
  $("detailClothingTitle").textContent=detail.name;$("detailClothingPhoto").replaceChildren(ui.createPhoto(detail));
  const tags=$("detailTags");tags.replaceChildren();
  [CLOTHING_CATEGORIES[detail.category],COLORS[detail.color],...(detail.seasons||[]),...(detail.styles||[])].filter(Boolean).forEach(text=>{const chip=document.createElement('span');chip.className='detail-tag';chip.textContent=text;tags.append(chip);});
  const last=detail.lastWornDate?Math.floor((Date.now()-new Date(detail.lastWornDate+'T00:00:00+08:00').getTime())/86400000):null;
  const facts=[['適合溫度',`${detail.minTemp}–${detail.maxTemp}°C`],['穿著次數',`${detail.wearCount||0} 次`],['最後穿著',last===null?'尚未記錄':last===0?'今天':`${last} 天前`],['開放外借',detail.isLendable?'● 開':'○ 關'],['雨天可穿',detail.rainSuitable===undefined?'尚未設定':detail.rainSuitable?'可':'不可']];
  const list=$("detailFacts");list.replaceChildren();facts.forEach(([label,value])=>{const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;row.append(dt,dd);list.append(row);});
  $("editClothingButton").hidden=detail.archived===true;$("archiveClothingButton").hidden=detail.archived===true;$("restoreClothingButton").hidden=detail.archived!==true;
  ui.showView('clothingDetailView');
}
async function readPhoto(file) {
  if(!file) return;const version=++photoVersion;
  if(file.size>15*1024*1024){ui.showToast('照片請小於 15 MB',true);return;}
  processingPhoto=true;$("saveClothingButton").disabled=true;$("photoUploadStatus").textContent='正在處理照片…';
  try {
    const bitmap=await createImageBitmap(file),scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    let quality=.8,data=canvas.toDataURL('image/jpeg',quality);
    while(data.length>300000&&quality>.25){quality-=.1;data=canvas.toDataURL('image/jpeg',quality);}
    if(data.length>330000)throw new Error('照片仍過大，請選擇較小的圖片');
    if(version!==photoVersion)return;
    uploadedPhoto=data;$("clothingPhotoUrl").value='';showPhoto(data);$("photoUploadStatus").textContent='照片已準備好，儲存後會同步到衣櫃。';
  } catch(error) {if(version===photoVersion){$("photoUploadStatus").textContent='照片無法讀取，請改用 JPG、PNG 或 WebP。';ui.showToast(error.message||'照片處理失敗',true);}}
  finally {if(version===photoVersion){processingPhoto=false;$("saveClothingButton").disabled=false;}}
}
export function mountClothingFlow(options) {
  ui=options;
  for(const id of ['categoryChoices','colorChoices','seasonChoices','styleChoices','rainChoices']) $(id).querySelectorAll('button').forEach(button=>{
    button.onclick=()=>{const multi=['seasonChoices','styleChoices'].includes(id),values=selected(id),value=button.dataset.value;setChoices(id,multi?(values.includes(value)?values.filter(item=>item!==value):[...values,value]):[value]);};
  });
  $("clothingPhotoFile").onchange=event=>readPhoto(event.target.files[0]);$("clothingCameraFile").onchange=event=>readPhoto(event.target.files[0]);
  $("clothingPhotoUrl").onchange=()=>{if($("clothingPhotoUrl").value){uploadedPhoto='';showPhoto($("clothingPhotoUrl").value);}};
  $("closeClothingForm").onclick=()=>ui.showView('ownClosetView');$("closeClothingDetail").onclick=()=>ui.showView('ownClosetView');
  $("editClothingButton").onclick=()=>openClothingForm(detail);
  $("archiveClothingButton").onclick=()=>$("archiveConfirmDialog").showModal();$("cancelArchive").onclick=()=>$("archiveConfirmDialog").close();
  $("confirmArchive").onclick=()=>ui.runAction($("confirmArchive"),async()=>{await setClothingArchived(detail.clothingId,true);$("archiveConfirmDialog").close();ui.showView('ownClosetView');ui.showToast('已移至已刪除衣物，可隨時復原');});
  $("restoreClothingButton").onclick=()=>ui.runAction($("restoreClothingButton"),async()=>{await setClothingArchived(detail.clothingId,false);ui.showView('ownClosetView');ui.showToast('衣物已復原');});
  $("viewSavedClothing").onclick=()=>{$("clothingSuccessDialog").close();openClothingDetails(detail);};
  $("continueAddingClothing").onclick=()=>{$("clothingSuccessDialog").close();openClothingForm();};
  $("clothingForm").onsubmit=event=>{
    event.preventDefault();if(processingPhoto)return;
    ui.runAction($("saveClothingButton"),async()=>{
      const data={name:$("clothingName").value,category:selected('categoryChoices')[0],color:selected('colorChoices')[0],seasons:selected('seasonChoices'),styles:selected('styleChoices'),rainSuitable:selected('rainChoices')[0]==='yes',minTemp:Number($("clothingMinTemp").value),maxTemp:Number($("clothingMaxTemp").value),photoUrl:uploadedPhoto||$("clothingPhotoUrl").value,imageKey:$("clothingPhoto").value,size:$("clothingSize").value,isLendable:$("clothingLendable").checked};
      if(!data.photoUrl&&data.imageKey==='none')throw new Error('請先上傳照片、拍照或選擇示意圖片');
      if(editing){await editClothing(editing.clothingId,data);detail={...editing,...data};openClothingDetails(detail);ui.showToast('修改已儲存');}
      else {const clothingId=await addClothing(data);detail={...data,clothingId,wearCount:0,lastWornDate:'',createdAt:Date.now()};$("clothingSuccessDialog").showModal();}
    });
  };
}
