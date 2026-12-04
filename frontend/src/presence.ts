import {t,count,clock,day,lang} from './lang';
import type {Person} from './model';
/** Timestamp is kept server-side. "Recently" is used for the short offline transition. */
export function presenceText(person?:Person, now=Date.now()):string {
  if (!person) return '';
  if (person.online) return t('Online');
  if (!person.last_seen) return t('Last seen unavailable');
  const age=Math.max(0,now-person.last_seen);
  if(age<90_000) return t('Last seen recently');
  if(age<3_600_000) return t('Last seen')+' '+count(Math.floor(age/60_000))+' '+t('minutes ago');
  if(day(person.last_seen)===t('Today')) return t('Last seen today at')+' '+clock(person.last_seen);
  if(day(person.last_seen)===t('Yesterday')) return t('Last seen yesterday at')+' '+clock(person.last_seen);
  return t('Last seen on')+' '+day(person.last_seen)+' '+t('at')+' '+clock(person.last_seen);
}
export function shortDevice(agent:string):string {
  const platform=/iPhone/i.test(agent)?'iPhone':/iPad/i.test(agent)?'iPad':/Android/i.test(agent)?'Android':/Windows/i.test(agent)?'Windows':/Macintosh|Mac OS X/.test(agent)?'macOS':/Linux/i.test(agent)?'Linux':t('Unknown device');
  const browser=/Edg\//.test(agent)?'Edge':/CriOS\//.test(agent)?'Chrome':/FxiOS\//.test(agent)?'Firefox':/Chrome\//.test(agent)?'Chrome':/Firefox\//.test(agent)?'Firefox':/Safari\//.test(agent)?'Safari':t('Browser');
  return platform+' · '+browser;
}

/** Membership events use native sentence structure for each supported language. */
export function memberJoinText(name:string, room:string):string {
  const locale=lang();
  if (locale==='fa') return `${name} به ${room} پیوست`;
  if (locale==='ar') return `انضم ${name} إلى ${room}`;
  return `${name} joined ${room}`;
}
