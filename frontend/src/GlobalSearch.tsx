import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,Camera,ChevronRight,FileText,Image,Link,Search,Video,X} from 'lucide-react';
import {api} from './api';
import {t,clock} from './lang';
import {Avatar,RoomAvatar,roomName,useApp} from './common';
import type {FileMeta} from './model';

type Result={id:string;seq:number;room:string;sender:string;body:string;created:number;file:FileMeta|null};
const kinds=[{id:'photos',label:'Photos',Icon:Camera},{id:'gifs',label:'GIFs',Icon:Image},{id:'links',label:'Links',Icon:Link},{id:'videos',label:'Videos',Icon:Video},{id:'documents',label:'Documents',Icon:FileText}];
export function GlobalSearch({close}:{close:()=>void}){
  const {data,openRoom}=useApp();
  const [query,setQuery]=useState(''),[kind,setKind]=useState('all'),[results,setResults]=useState<Result[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null),request=useRef(0);
  const key='sora-recent-search:'+data.me.id;
  const [recent,setRecent]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]').slice(0,8);}catch{return [];}});
  useEffect(()=>{input.current?.focus();},[]);
  useEffect(()=>{
    const id=++request.current;
    if(!query.trim()&&kind==='all'){setResults([]);setMore(false);setBusy(false);return;}
    setBusy(true);
    const timer=setTimeout(()=>api<{items:Result[];more:boolean}>('/search?q='+encodeURIComponent(query.trim())+'&kind='+kind).then(res=>{
      if(request.current===id){setResults(res.items);setMore(res.more);}
    }).catch(()=>{if(request.current===id)setResults([]);}).finally(()=>{if(request.current===id)setBusy(false);}),200);
    return()=>clearTimeout(timer);
  },[query,kind]);
  function remember(id:string){const next=[id,...recent.filter(x=>x!==id)].slice(0,8);setRecent(next);try{localStorage.setItem(key,JSON.stringify(next));}catch{}}
  function choose(id:string){remember(id);close();openRoom(id);}
  async function older(){const before=results.at(-1)?.seq;if(!before)return;setBusy(true);try{const page=await api<{items:Result[];more:boolean}>('/search?q='+encodeURIComponent(query.trim())+'&kind='+kind+'&before='+before);setResults(a=>[...a,...page.items]);setMore(page.more);}finally{setBusy(false);}}
  const people=data.people.filter(p=>p.id!==data.me.id&&p.enabled&&(p.name+' '+p.username).toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0,8);
  return <section className="global-search" role="dialog" aria-modal="true" aria-label={t('Search')}>
    <header className="global-search-head"><div className="global-input"><Search size={19}/><input ref={input} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('Search')} aria-label={t('Search')}/>{query&&<button aria-label={t('Clear all')} onClick={()=>setQuery('')}><X size={18}/></button>}</div><button className="global-cancel" onClick={close}>{t('Cancel')}</button></header>
    <div className="global-search-scroll">
    {!query&&kind==='all'&&<><div className="search-heading"><h3>{t('Recent searches')}</h3><button onClick={()=>{setRecent([]);try{localStorage.removeItem(key);}catch{}}}>{t('Clear all')}</button></div><div className="recent-people">{recent.map(id=>{const room=data.rooms.find(r=>r.id===id);if(!room)return null;return <button key={id} onClick={()=>choose(id)}><RoomAvatar room={room}/><span>{roomName(data,room)}</span></button>;})}</div><h3 className="search-heading">{t('Media')}</h3></>}
    <div className="global-categories">{(kind==='all'?kinds:kinds.filter(x=>x.id===kind)).map(k=><button key={k.id} onClick={()=>setKind(kind===k.id?'all':k.id)}><k.Icon size={21}/><span>{t(k.label)}</span><ChevronRight size={17}/></button>)}{kind!=='all'&&<button onClick={()=>setKind('all')}><ArrowLeft size={17}/>{t('All results')}</button>}</div>
    {!!query&&<><h3 className="search-heading">{t('People and chats')}</h3>{data.rooms.filter(r=>roomName(data,r).toLowerCase().includes(query.toLowerCase())).slice(0,12).map(room=><button className="global-result" key={room.id} onClick={()=>choose(room.id)}><RoomAvatar room={room}/><span>{roomName(data,room)}</span></button>)}{people.map(p=><button key={p.id} className="global-result" onClick={()=>{const r=data.rooms.find(r=>r.kind==='direct'&&r.members.includes(p.id));if(r)choose(r.id);else api<{id:string}>('/rooms',{kind:'direct',members:[p.id]}).then(r=>choose(r.id)).catch(()=>{});}}><Avatar p={p}/><span>{p.name}</span></button>)}</>}
    {(query||kind!=='all')&&<><h3 className="search-heading">{t('Messages and files')}</h3>{results.map(row=><button key={row.id} className="global-result" onClick={()=>choose(row.room)}><span className="result-symbol">{row.file?.type.startsWith('image/')?<Image/>:<Search/>}</span><span className="result-body"><strong>{data.rooms.find(r=>r.id===row.room)?roomName(data,data.rooms.find(r=>r.id===row.room)!):t('Chats')}</strong><small dir="auto">{row.body||row.file?.name}</small></span><time>{clock(row.created)}</time></button>)}{!results.length&&!busy&&<p className="muted">{t('No results')}</p>}{more&&<button className="text-button" onClick={older} disabled={busy}>{t('Show more')}</button>}</>}
    </div>
  </section>;
}
