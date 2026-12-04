import { useSyncExternalStore } from 'react';
import { words } from './words';
export type Lang='fa'|'ar'|'en';
export type DeviceChoice='system'|Lang;
export type Theme='system'|'light'|'dark';
const listeners=new Set<()=>void>();
function load(key:string,allowed:string[]){try{const v=localStorage.getItem(key);return v&&allowed.includes(v)?v:'system';}catch{return 'system';}}
export let language=load('sora-language',['en','fa','ar']) as DeviceChoice;
export let theme=load('sora-theme',['light','dark']) as Theme;
const dark=matchMedia('(prefers-color-scheme: dark)');
function detect():Lang {
  for(const entry of navigator.languages?.length?navigator.languages:[navigator.language]) {
    const base=entry.toLowerCase().split(/[-_]/)[0];if(['en','ar','fa'].includes(base))return base as Lang;
  }
  return 'en';
}
export const lang=()=>language==='system'?detect():language;
const key=()=>[lang(),language,theme,dark.matches].join('/');
export const t=(k:string)=>lang()==='en'?k:(words[k]?.[lang()==='fa'?0:1]||k);
function apply(){
  const l=lang(), mode=theme==='system'?(dark.matches?'dark':'light'):theme;
  document.documentElement.lang=l;document.documentElement.dir=l==='en'?'ltr':'rtl';document.documentElement.dataset.theme=mode;
  document.title=t('SoraChat');document.querySelector('meta[name=theme-color]')?.setAttribute('content',mode==='dark'?'#111212':'#ffffff');
  for(const f of listeners)f();
}
function save(k:string,v:string){try{localStorage.setItem(k,v);}catch{}apply();}
export function changeLanguage(v:DeviceChoice){language=v;save('sora-language',v);}
export function changeTheme(v:Theme){theme=v;save('sora-theme',v);}
export function useLocale(){return useSyncExternalStore(cb=>{listeners.add(cb);return()=>{listeners.delete(cb);};},key);}
export const count=(n:number)=>new Intl.NumberFormat(lang()).format(n);
export const clock=(n:number|string)=>new Date(n).toLocaleTimeString(lang(),{hour:'2-digit',minute:'2-digit'});
export function day(n:number|string){
  const d=new Date(n), today=new Date(), y=new Date();y.setDate(y.getDate()-1);
  if(d.toDateString()===today.toDateString())return t('Today');
  if(d.toDateString()===y.toDateString())return t('Yesterday');
  return d.toLocaleDateString(lang(),{year:'numeric',month:'short',day:'numeric'});
}
dark.addEventListener('change',apply);window.addEventListener('languagechange',apply);apply();
