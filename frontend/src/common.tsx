import React,{createContext,useContext,useEffect,useRef} from 'react';
import {Archive,ChevronLeft,LoaderCircle,MessageCircle,Radio,UserRound,UsersRound,X} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';
import {lang,t,clock,day,language,theme,changeLanguage,changeTheme} from './lang';
import type {DeviceChoice,Theme} from './lang';
import type {Dialog,Snapshot,Room,Person,Tab,Message} from './model';
export type Actions={
  data:Snapshot;tab:Tab;active:string|null;revision:number;connected:boolean;
  dialog:(d:Dialog|null)=>void;view:(tab:Tab)=>void;openRoom:(id:string,quote?:Message,skipLock?:boolean)=>void;refresh:()=>Promise<void>;
  run:(fn:()=>Promise<unknown>)=>Promise<boolean>;say:(msg:string)=>void;startCall:(room:string,video:boolean)=>Promise<void>;
};
export const Context=createContext<Actions|null>(null);
export const useApp=()=>useContext(Context)!;
export function IconButton({icon:Icon,label,action,className='',disabled=false,children}:{icon:LucideIcon;label:string;action?:()=>void;className?:string;disabled?:boolean;children?:React.ReactNode}){
  return <button type="button" className={'icon '+className} aria-label={t(label)} title={t(label)} onClick={action} disabled={disabled}><Icon size={21} strokeWidth={1.85}/>{children}</button>;
}
export function Brand(){return <span className="brand"><img src="/icon.svg" alt="" width="24" height="24"/><strong>{t('SoraChat')}</strong></span>;}
const colorNames=['jade','lilac','coral','sky','sand','plum'];
export function Avatar({p,name='',kind='direct',small=false}:{p?:Person;name?:string;kind?:string;small?:boolean}){
  const str=p?.name||name||' ', key=p?.id||str, n=Array.from(key).reduce((a,c)=>a+c.charCodeAt(0),0);
  const initials=str.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('');
  return <span aria-hidden="true" className={'avatar '+colorNames[n%colorNames.length]+(small?' sm':'')}>{p?.avatar?<img src={'/api/avatar/'+p.id+'?v='+p.avatar} alt=""/>:kind==='group'?<UsersRound/>:kind==='channel'?<Radio/>:initials||<UserRound/>}</span>;
}
export function roomPerson(s:Snapshot,r:Room){return r.kind==='saved'?s.me:r.kind==='direct'?s.people.find(p=>p.id===r.members.find(i=>i!==s.me.id)):undefined;}
export function roomName(s:Snapshot,r:Room){return r.kind==='saved'?t('My notes (You)'):r.kind==='direct'?(roomPerson(s,r)?.name||t('Contact')):r.title;}
export function roomTime(ms:number){return day(ms)===t('Today')?clock(ms):day(ms);}
export function RoomAvatar({room,small=false}:{room:Room;small?:boolean}){const {data}=useApp();return <Avatar p={roomPerson(data,room)} name={room.title} kind={room.kind} small={small}/>;}
export function Row({icon:Icon,label,sub,onClick,children,alert=false}:{icon?:LucideIcon;label:string;sub?:string;onClick:()=>void;children?:React.ReactNode;alert?:boolean}){
  return <button type="button" className={'action-row'+(alert?' danger':'')} onClick={onClick}>{Icon&&<Icon size={20}/>}<span><b>{label}</b>{sub&&<small>{sub}</small>}</span>{children||<ChevronLeft className="trail" size={16}/>}</button>;
}
export function Empty({icon:Icon=MessageCircle,title,description,children}:{icon?:LucideIcon;title:string;description?:string;children?:React.ReactNode}){return <div className="empty"><span className="empty-icon"><Icon size={30} strokeWidth={1.45}/></span><h3>{t(title)}</h3>{description&&<p>{t(description)}</p>}{children}</div>;}
export function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:React.ReactNode;wide?:boolean}){
  const ref=useRef<HTMLElement>(null),last=useRef(onClose);last.current=onClose;
  useEffect(()=>{
    const before=document.activeElement as HTMLElement|null, card=ref.current;
    const frame=requestAnimationFrame(()=>{(card?.querySelector('[autofocus],input:not([type=file]),textarea') as HTMLElement||card)?.focus();});
    function keyboard(e:KeyboardEvent){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();last.current();}if(e.key==='Tab'&&card){
      const elems=[...card.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not([hidden]),textarea,select,[tabindex="0"]')].filter(x=>x.offsetParent!==null);
      if(!elems.length)return; if(e.shiftKey&&document.activeElement===elems[0]){e.preventDefault();elems.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===elems.at(-1)){e.preventDefault();elems[0].focus();}
    }}
    document.addEventListener('keydown',keyboard,true);return()=>{cancelAnimationFrame(frame);document.removeEventListener('keydown',keyboard,true);before?.focus?.();};
  },[]);
  return <div className="veil" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={'modal'+(wide?' wide':'')}><div className="grab"/><header><h2>{title}</h2><IconButton icon={X} label="Close" action={onClose}/></header><div className="modal-body">{children}</div></section></div>;
}
export function Appearance(){return <div className="pref-grid"><label>{t('Language')}<select value={language} onChange={e=>changeLanguage(e.target.value as DeviceChoice)}><option value="system">{t('System default')}</option><option value="fa">فارسی</option><option value="ar">العربية</option><option value="en">English</option></select></label><label>{t('Chat theme')}<select value={theme} onChange={e=>changeTheme(e.target.value as Theme)}><option value="system">{t('System default')}</option><option value="light">{t('Light')}</option><option value="dark">{t('Dark')}</option></select></label></div>;}
export function Loading(){return <div className="loading"><LoaderCircle className="spin" size={27}/><span>{t('Loading')}</span></div>;}
export function DialogClose(){const {dialog}=useApp();return <IconButton icon={X} label="Close" action={()=>dialog(null)}/>;}
// A phone in landscape can be wider than 760 CSS pixels. Keep the gesture,
// history and read-receipt decisions aligned with the actual CSS mobile layout.
export const mobileLayoutQuery='(max-width: 760px), (orientation: landscape) and (max-height: 600px) and (pointer: coarse)';
export const isMobile=()=>window.matchMedia(mobileLayoutQuery).matches;
