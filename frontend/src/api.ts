import {t} from './lang';
const errors:Record<string,[string,string,string]>={
  credentials:['Incorrect username or password.','نام کاربری یا رمز عبور درست نیست.','اسم المستخدم أو كلمة المرور غير صحيحة.'],signedOut:['Please sign in again.','دوباره وارد حساب شوید.','سجّل الدخول مجددًا.'],
  missing:['Item unavailable.','این مورد در دسترس نیست.','هذا العنصر غير متاح.'],notAllowed:['You do not have permission.','اجازه انجام این کار را ندارید.','ليس لديك إذن بذلك.'],
  invalid:['Check the information you entered.','اطلاعات واردشده را بررسی کنید.','تحقق من البيانات المدخلة.'],invalidMembers:['Select the required members.','اعضای لازم را انتخاب کنید.','اختر الأعضاء المطلوبين.'],
  passwordLength:['Use at least 12 characters.','رمز باید دست‌کم ۱۲ نویسه باشد.','استخدم ١٢ حرفًا على الأقل.'],usernameRules:['Use 3–48 Latin letters, numbers, dots, dashes or underscores.','نام کاربری ۳ تا ۴۸ نویسه لاتین شامل حرف، عدد، نقطه، خط تیره یا زیرخط است.','استخدم من ٣ إلى ٤٨ حرفًا لاتينيًا أو رقمًا أو نقطة أو شرطة.'],
  usernameTaken:['This username already exists.','نام کاربری تکراری است.','اسم المستخدم مستخدم بالفعل.'],slowDown:['Too many attempts. Try again later.','تعداد درخواست‌ها زیاد است. کمی بعد تلاش کنید.','محاولات كثيرة. حاول لاحقًا.'],
  empty:['Enter a message or attach a file.','متن یا فایلی وارد کنید.','أضف نصًا أو ملفًا.'],fileSize:['This file exceeds the upload limit.','فایل از حد مجاز بزرگ‌تر است.','يتجاوز الملف الحجم المسموح.'],
  fileType:['Choose a supported image format.','یک تصویر با قالب پشتیبانی‌شده انتخاب کنید.','اختر صيغة صورة مدعومة.'],callLimit:['Choose a direct chat or a group of up to 8.','گفتگوی خصوصی یا گروه حداکثر ۸ نفره انتخاب کنید.','اختر دردشة خاصة أو مجموعة لا تتجاوز ٨ أشخاص.'],
  callEnded:['This call has ended.','تماس پایان یافته است.','انتهت هذه المكالمة.'],communityGroups:['Choose groups you own that are not in another community.','گروه‌های خود را که در انجمن دیگری نیستند انتخاب کنید.','اختر مجموعات تديرها وغير مرتبطة بمجتمع آخر.'],
  pushFailed:['Push service could not accept this notification.','سرویس پوش این اعلان را نپذیرفت.','تعذّر قبول الإشعار من خدمة الدفع.'],
  pushUnavailable:['Device notifications need push support, HTTPS and server configuration. On iPhone, open the installed Home Screen app.','اعلان به HTTPS و تنظیم سرویس Push نیاز دارد. روی آیفون از نسخه نصب‌شده در صفحه اصلی استفاده کنید.','تتطلب الإشعارات HTTPS وإعداد خدمة الدفع. على آيفون افتح التطبيق المثبت على الشاشة الرئيسية.'],
  mediaUnsupported:['This browser does not support WebRTC calls. Open SoraChat in a browser with WebRTC support.','مرورگر فعلی از تماس WebRTC پشتیبانی نمی‌کند. سوراچت را در مرورگری با پشتیبانی از تماس باز کنید.','لا يدعم هذا المتصفح مكالمات WebRTC. افتح سورا شات في متصفح يدعم المكالمات.'],
  mediaAccess:['Allow microphone or camera access on HTTPS or localhost.','دسترسی میکروفون یا دوربین را در HTTPS یا localhost مجاز کنید.','اسمح باستخدام الميكروفون أو الكاميرا عبر HTTPS أو localhost.'],
  mediaLink:['Media could not connect. Check the network and TURN configuration.','اتصال رسانه برقرار نشد. شبکه و تنظیمات TURN را بررسی کنید.','تعذر اتصال الوسائط. تحقق من الشبكة وإعدادات TURN.'],
  network:['Could not reach the server.','ارتباط با سرور برقرار نشد.','تعذر الاتصال بالخادم.'],
  owner:['The channel owner must remain a member.','مدیر کانال باید عضو بماند.','يجب أن يبقى مالك القناة عضوًا.'],selfDisable:['You cannot disable your own account.','نمی‌توانید حساب خودتان را غیرفعال کنید.','لا يمكنك تعطيل حسابك.'],
};
export function errorText(code:string){const l=document.documentElement.lang;return errors[code]?.[l==='en'?0:l==='fa'?1:2]||t('Unknown error');}
export async function api<T=any>(path:string,body?:unknown):Promise<T>{
  let r:Response;try{r=await fetch('/api'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}catch{throw Error('network');}
  const value=await r.json().catch(()=>({error:'network'}));
  if(!r.ok||value.error){if(r.status===401&&path!=='/login')window.dispatchEvent(new Event('sora-signed-out'));throw Error(value.error||'network');}return value;
}
export async function encodeFile(file:Blob,name:string){return new Promise<{name:string;type:string;data:string}>((ok,fail)=>{const reader=new FileReader();reader.onerror=()=>fail(Error('fileType'));reader.onload=()=>ok({name,type:file.type||'application/octet-stream',data:String(reader.result).split(',')[1]});reader.readAsDataURL(file);});}
export async function smallPhoto(file:File){
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,800/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height);
    return {name:'photo.jpg',type:'image/jpeg',data:canvas.toDataURL('image/jpeg',0.74).split(',')[1]};
  }finally{URL.revokeObjectURL(url);}
}
