import {AvatarCropper} from './AvatarCropper';
import React,{useEffect,useRef,useState} from 'react';
import {Bell,Camera,Check,ChevronLeft,Copy,KeyRound,Languages,LockKeyhole,LogOut,MonitorSmartphone,Palette,Plus,Shield,ShieldCheck,UserRound,UsersRound} from 'lucide-react';
import {api,smallPhoto,errorText} from './api';
import {t,day,clock} from './lang';
import {Appearance,Avatar,Empty,IconButton,Modal,Row,useApp} from './common';
import type {Dialog,SecurityAlert} from './model';
import {shortDevice} from './presence';
export const accountKinds=['settings','profile','privacy','password','sessions','security','push','admin','account-create','issued','account-action','logout'];
function b64(raw:string){
  const s=atob(raw.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(raw.length/4)*4,'='));
  return Uint8Array.from(s,c=>c.charCodeAt(0));
}
export function AccountDialog({v}:{v:Dialog}){
  const {data,dialog,refresh,run,say}=useApp(),close=()=>dialog(null);
  const [name,setName]=useState(v.kind==='profile'?data.me.name:''),[about,setAbout]=useState(data.me.about),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[old,setOld]=useState(''),[admin,setAdmin]=useState(false),[busy,setBusy]=useState(false);
  const [result,setResult]=useState<{username:string;password:string}|null>(null),[sessions,setSessions]=useState<any[]>([]),[alerts,setAlerts]=useState<SecurityAlert[]>([]),[subscribed,setSubscribed]=useState(false),[photo,setPhoto]=useState<Awaited<ReturnType<typeof smallPhoto>>|null|undefined>();
  const photoRef=useRef<HTMLInputElement>(null);
  const [cropping,setCropping]=useState<File|null>(null);
  const loadSessions=()=>api('/sessions').then(setSessions);
  useEffect(()=>{
    let live=true;
    if(v.kind==='sessions')api('/sessions').then(s=>{if(live)setSessions(s);}).catch(()=>{});
    if(v.kind==='security')api<SecurityAlert[]>('/security-alerts').then(s=>{if(live)setAlerts(s);}).catch(()=>{});
    if(v.kind==='push'&&'serviceWorker' in navigator&&data.config.pushKey){
      (async()=>{
        const registration=await navigator.serviceWorker.getRegistration();
        const sub=await registration?.pushManager?.getSubscription();
        if(!sub)return;
        const {enabled}=await api('/push',{endpoint:sub.endpoint,check:true});
        if(enabled && live)await api('/push',{...sub.toJSON(),enabled:true});
        if(live)setSubscribed(enabled);
      })().catch(()=>{});
    }
    return()=>{live=false;};
  },[v.kind]);
  async function submit(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);try{await run(fn);}finally{setBusy(false);}}
  const submitBtn=(label='Save')=><button className="primary" disabled={busy}>{t(label)}</button>;
  if(result)return <Modal title={t('Issued password')} onClose={close}><p>{t('Give these credentials to the user.')}</p><label>{t('Username')}<input dir="ltr" readOnly value={result.username}/></label><label>{t('Password')}<input dir="ltr" readOnly value={result.password}/></label><button className="primary" onClick={()=>submit(async()=>{await navigator.clipboard.writeText(result.username+'\n'+result.password);say(t('Copied'));})}><Copy size={17}/>{t('Copy')}</button></Modal>;
  if(v.kind==='settings')return <Modal title={t('Settings')} onClose={close}><div className="settings-group"><Row icon={UserRound} label={t('Edit profile')} onClick={()=>dialog({kind:'profile'})}/><Row icon={KeyRound} label={t('Change password')} onClick={()=>dialog({kind:'password'})}/><Row icon={LockKeyhole} label={t('Privacy')} onClick={()=>dialog({kind:'privacy'})}/><Row icon={Bell} label={t('Notifications')} onClick={()=>dialog({kind:'push'})}/><Row icon={MonitorSmartphone} label={t('Linked devices')} onClick={()=>dialog({kind:'sessions'})}/><Row icon={ShieldCheck} label={t('Security alerts')} onClick={()=>dialog({kind:'security'})}/></div><h4>{t('Appearance')}</h4><Appearance/>{!!data.me.admin&&<div className="settings-group"><Row icon={Shield} label={t('Manage accounts')} onClick={()=>dialog({kind:'admin'})}/></div>}<div className="settings-group"><Row icon={LogOut} label={t('Sign out')} alert onClick={()=>dialog({kind:'logout'})}/></div></Modal>;
  if(v.kind==='logout')return <Modal title={t('Sign out')} onClose={close}><button className="primary danger-fill" onClick={()=>submit(async()=>{await api('/logout',{});window.dispatchEvent(new Event('sora-signed-out'));})}>{t('Sign out')}</button></Modal>;
  if(v.kind==='profile')return <Modal title={t('Edit profile')} onClose={close}><form onSubmit={e=>{e.preventDefault();submit(async()=>{await api('/profile',{name,about,photo});await refresh();close();});}}><div className="profile-pic">{photo?<img src={'data:'+photo.type+';base64,'+photo.data} alt=""/>:<Avatar p={photo===null?{...data.me,avatar:0}:data.me}/>}</div><div className="center-actions"><button type="button" className="text-button" onClick={()=>photoRef.current?.click()}>{t('Change photo')}</button>{(photo||data.me.avatar>0)&&<button type="button" className="text-button danger" onClick={()=>setPhoto(null)}>{t('Remove photo')}</button>}</div><input hidden ref={photoRef} type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(f)setCropping(f);}}/><label>{t('Display name')}<input value={name} onChange={e=>setName(e.target.value)} maxLength={72} required/></label><label>{t('About')}<textarea value={about} onChange={e=>setAbout(e.target.value)} maxLength={180}/></label><p className="muted" dir="ltr">@{data.me.username}</p>{submitBtn()}</form>{cropping&&<AvatarCropper file={cropping} onClose={()=>setCropping(null)} onSave={photo=>{setPhoto(photo);setCropping(null);}}/>}</Modal>;
  if(v.kind==='privacy')return <Modal title={t('Privacy')} onClose={close}><label className="switch-row">{t('Show online status')}<input type="checkbox" checked={!!data.me.visible} onChange={e=>{const value=e.target.checked;submit(async()=>{await api('/profile',{visible:value});await refresh();});}}/></label></Modal>;
  if(v.kind==='password')return <Modal title={t('Change password')} onClose={close}><form onSubmit={e=>{e.preventDefault();submit(async()=>{await api('/password',{old,password});window.dispatchEvent(new Event('sora-signed-out'));});}}><label>{t('Current password')}<input type="password" autoComplete="current-password" value={old} onChange={e=>setOld(e.target.value)} required/></label><label>{t('New password')}<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} minLength={12} required/></label>{submitBtn()}</form></Modal>;
  if(v.kind==='sessions')return <Modal title={t('Linked devices')} onClose={close}>{sessions.map(s=><div key={s.token} className="session"><MonitorSmartphone size={22}/><div><b>{s.current?t('This device'):shortDevice(s.agent)}</b><small>{day(s.last_seen)} · {clock(s.last_seen)}</small></div>{!s.current&&<button className="text-button danger" onClick={()=>submit(async()=>{await api('/sessions/revoke',{token:s.token});await loadSessions();})}>{t('End session')}</button>}</div>)}</Modal>;
  if(v.kind==='security')return <Modal title={t('Security alerts')} onClose={close}>{alerts.length===0?<p>{t('No security alerts')}</p>:alerts.map(a=><div className="session" key={a.id}><MonitorSmartphone size={22}/><div><b>{t('New device signed in')} · {shortDevice(a.agent)}</b><small>{day(a.created)} · {clock(a.created)}</small></div></div>)}</Modal>;
  if(v.kind==='push'){
    const capable=!!(data.config.pushKey&&'Notification' in window&&'PushManager' in window&&'serviceWorker' in navigator&&window.isSecureContext);
    return <Modal title={t('Device notifications')} onClose={close}>
      {(/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)&&!matchMedia('(display-mode: standalone)').matches&&<p>{t('On iPhone, use Share, Add to Home Screen, then open the installed app.')}</p>}
      {capable&&Notification.permission==='denied'&&<p>{t('Allow notifications for this site in your browser or device settings.')}</p>}
      {capable?<button className="primary" disabled={busy} onClick={()=>submit(async()=>{
      if(!subscribed && await Notification.requestPermission()!=='granted')throw Error('pushUnavailable');
      const reg=await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();
      if(subscribed){if(sub){await api('/push',{endpoint:sub.endpoint,enabled:false});await sub.unsubscribe();}setSubscribed(false);}
      else{
        const expected=b64(data.config.pushKey);
        const actual=sub?.options.applicationServerKey;
        if(sub&&actual&&(actual.byteLength!==expected.length||!expected.every((byte,i)=>new Uint8Array(actual)[i]===byte))){await sub.unsubscribe();sub=null;}
        if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(data.config.pushKey)});await api('/push',{...sub.toJSON(),enabled:true});setSubscribed(true);}
    })}>{t(subscribed?'Turn off notifications':'Enable notifications')}</button>:<p>{errorText('pushUnavailable')}</p>}
      {capable&&subscribed&&<button className="text-button" disabled={busy} onClick={()=>submit(async()=>{
        const sub=await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if(!sub)throw Error('pushUnavailable');
        await api('/push',{endpoint:sub.endpoint,test:true});say(t('Push service accepted the test'));
      })}>{t('Send test notification')}</button>}</Modal>;
  }
  if(!data.me.admin)return null;
  if(v.kind==='admin')return <Modal title={t('Manage accounts')} onClose={close}><button className="primary" onClick={()=>dialog({kind:'account-create'})}><Plus size={16}/>{t('Create account')}</button>{data.people.map(p=><button key={p.id} className="person-row" onClick={()=>dialog({kind:'account-action',id:p.id})}><Avatar p={p}/><span><b>{p.name}</b><small>@{p.username} · {t(p.admin?'Administrator':'Member')}{!p.enabled&&' · '+t('Disabled')}</small></span></button>)}</Modal>;
  if(v.kind==='account-create')return <Modal title={t('Create account')} onClose={close}><form onSubmit={e=>{e.preventDefault();submit(async()=>{const r=await api('/admin/accounts',{username,name,password:password||undefined,admin});setResult({username:r.account.username,password:r.password});await refresh();});}}><label>{t('Display name')}<input required maxLength={72} value={name} onChange={e=>setName(e.target.value)}/></label><label>{t('Username')}<input dir="ltr" autoComplete="off" required autoCapitalize="none" spellCheck={false} minLength={3} maxLength={48} value={username} onChange={e=>setUsername(e.target.value)}/></label><label>{t('Password')}<input dir="ltr" type="password" autoComplete="new-password" placeholder={t('Generate password')} minLength={12} value={password} onChange={e=>setPassword(e.target.value)}/></label><label className="switch-row">{t('Administrator')}<input type="checkbox" checked={admin} onChange={e=>setAdmin(e.target.checked)}/></label>{submitBtn('Create')}</form></Modal>;
  const target=data.people.find(p=>p.id===v.id);
  if(!target)return null;
  return <Modal title={target.name} onClose={close}><p>{t('This ends the active sessions for this account.')}</p><div className="settings-group"><Row icon={KeyRound} label={t('Reset password')} onClick={()=>submit(async()=>{const r=await api('/admin/accounts/'+target.id,{action:'reset'});setResult({username:target.username,password:r.password});})}/>{target.id!==data.me.id&&<Row icon={ShieldCheck} alert={!!target.enabled} label={t(target.enabled?'Disable account':'Enable account')} onClick={()=>submit(async()=>{await api('/admin/accounts/'+target.id,{action:'enabled',value:!target.enabled});await refresh();close();})}/>}</div></Modal>;
}
