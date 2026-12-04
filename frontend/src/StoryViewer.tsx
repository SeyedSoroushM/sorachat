import React,{useEffect,useRef,useState} from 'react';
import {Heart,Sticker,Send,Volume2,VolumeX,X} from 'lucide-react';
import {api} from './api';
import {clock,t} from './lang';
import {Avatar,useApp} from './common';
import {reactionSet} from './thread';
import type {Story} from './model';

const IMAGE_DURATION=6000;
export function StoryViewer({id,close}:{id:string;close:()=>void}){
  const {data,run,refresh,openRoom}=useApp();
  const ordered=[...data.statuses].sort((a,b)=>a.created-b.created);
  const first=ordered.find(s=>s.id===id);
  const sequence=[...ordered.filter(s=>s.author===first?.author),...ordered.filter(s=>s.author!==first?.author)];
  const [stickerMenu,setStickerMenu]=useState(false);
  const [index,setIndex]=useState(Math.max(0,sequence.findIndex(s=>s.id===id))),[elapsed,setElapsed]=useState(0),[paused,setPaused]=useState(false),[reply,setReply]=useState(''),[emojis,setEmojis]=useState(false),[muted,setMuted]=useState(true);
  const ref=useRef<HTMLVideoElement>(null),start=useRef(0),point=useRef<{x:number;y:number}|null>(null);
  const current=sequence[index],author=data.people.find(p=>p.id===current?.author),own=current?.author===data.me.id;
  useEffect(()=>{setElapsed(0);setPaused(false);setEmojis(false);setStickerMenu(false);if(current&&!own&&!current.seen)api('/statuses/'+current.id,{action:'view'}).then(refresh).catch(()=>{});},[current?.id]);
  useEffect(()=>{
    if(!current||paused||document.hidden)return;
    start.current=performance.now();
    const timer=setInterval(()=>{
      if(current.video&&ref.current?.duration&&Number.isFinite(ref.current.duration))return;
      setElapsed(old=>Math.min(1,old+(performance.now()-start.current)/IMAGE_DURATION));start.current=performance.now();
    },80);
    return()=>clearInterval(timer);
  },[current?.id,paused]);
  useEffect(()=>{if(elapsed>=1)forward();},[elapsed]);
  useEffect(()=>{function keyboard(e:KeyboardEvent){if(e.key==='Escape')close();if(e.key==='ArrowRight')forward();if(e.key==='ArrowLeft')back();}window.addEventListener('keydown',keyboard);return()=>window.removeEventListener('keydown',keyboard);},[index,sequence.length]);
  useEffect(()=>{const hidden=()=>setPaused(document.hidden);document.addEventListener('visibilitychange',hidden);return()=>document.removeEventListener('visibilitychange',hidden);},[]);
  function forward(){if(index+1<sequence.length){setIndex(i=>i+1);}else close();}
  function back(){if(index>0)setIndex(i=>i-1);else setElapsed(0);}
  async function react(emoji:string){if(!current||own)return;setEmojis(false);await run(async()=>{await api('/statuses/'+current.id,{action:'react',value:current.myReaction===emoji?'':emoji});await refresh();});}
  async function send(){if(!reply.trim()||own||!current)return;await run(async()=>{const r=await api<{room:string}>('/statuses/'+current.id+'/reply',{text:reply.trim()});close();await refresh();openRoom(r.room);});}
  async function sendSticker(emoji:string){
    if(!current||own)return;
    const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.font='175px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(emoji,128,132);
    const file={name:'sticker.png',type:'image/png',data:canvas.toDataURL('image/png').split(',')[1]};
    await run(async()=>{const r=await api<{room:string}>('/statuses/'+current.id+'/reply',{file});close();await refresh();openRoom(r.room);});
  }
  if(!current)return null;
  const same=sequence.filter(s=>s.author===current.author),sameIdx=same.findIndex(s=>s.id===current.id);
  return <div className="story-viewer" role="dialog" aria-modal="true" aria-label={t('Status')}>
    <div className="story-frame">
      <div className="story-progress">{same.map((s,i)=><span key={s.id}><i style={{width:(i<sameIdx?100:i>sameIdx?0:elapsed*100)+'%'}}/></span>)}</div>
      <header className="story-bar"><button onClick={close} aria-label={t('Close')}><X/></button><Avatar p={author} small/><strong>{own?t('My status'):author?.name}</strong><time>{clock(current.created)}</time>{current.video&&<button onClick={()=>setMuted(v=>!v)} aria-label={t(muted?'Unmute':'Mute')}>{muted?<VolumeX/>:<Volume2/>}</button>}{own&&<small>{current.views} {t('Views')}</small>}</header>
      <div className={'story-content '+current.color}
        onPointerDown={e=>{point.current={x:e.clientX,y:e.clientY};setPaused(true);ref.current?.pause();}}
        onPointerUp={e=>{const p=point.current;point.current=null;setPaused(false);if(current.video)ref.current?.play().catch(()=>{});if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<15){const box=e.currentTarget.getBoundingClientRect();if(e.clientX-box.left<box.width*.3)back();else if(e.clientX-box.left>box.width*.7)forward();}}}
        onPointerCancel={()=>{point.current=null;setPaused(false);}}>
        {current.picture>0&&<img src={'/api/status-photo/'+current.id} alt={t('Status photo')}/>}
        {current.video>0&&<video key={current.id} ref={ref} src={'/api/status-video/'+current.id} autoPlay muted={muted} playsInline preload="metadata" onTimeUpdate={e=>{const v=e.currentTarget;if(v.duration&&Number.isFinite(v.duration))setElapsed(v.currentTime/v.duration);}} onEnded={forward}/>}
        {!!current.body&&<p dir="auto">{current.body}</p>}
      </div>
      {own?<footer className="story-footer"><span>{current.views} {t('Views')} · {current.reactions} {t('Reactions')}</span><button onClick={()=>run(async()=>{await api('/statuses/'+current.id,{action:'delete'});await refresh();forward();})}>{t('Delete')}</button></footer>:<footer className="story-footer"><div className="story-reactions" hidden={!emojis}>{reactionSet.map(emoji=><button key={emoji} onClick={()=>react(emoji)}>{emoji}</button>)}</div><div className="story-reactions" hidden={!stickerMenu}>{['😍','🥰','😂','🔥','💯','👏','🙏'].map(emoji=><button key={emoji} onClick={()=>sendSticker(emoji)}>{emoji}</button>)}</div><input value={reply} placeholder={t('Reply to status')} aria-label={t('Reply to status')} onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)} onChange={e=>setReply(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')send();}}/><button aria-label={t('Sticker')} onClick={()=>{setStickerMenu(v=>!v);setEmojis(false);}}><Sticker/></button><button className={current.myReaction?'story-liked':''} aria-label={t('React')} onClick={()=>setEmojis(v=>!v)}><Heart fill={current.myReaction?'currentColor':'none'}/></button><button onClick={send} disabled={!reply.trim()} aria-label={t('Send')}><Send/></button></footer>}
    </div>
  </div>;
}
