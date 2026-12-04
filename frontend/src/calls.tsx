import React,{useEffect,useRef,useState} from 'react';
import {Phone,PhoneOff,Mic,MicOff,Video,VideoOff} from 'lucide-react';
import {api,errorText} from './api';
import {RoomMedia,checkCallSupport} from './rtc';
import type {Call,Snapshot} from './model';
import {Avatar,IconButton,roomName} from './common';
import {t} from './lang';
function Player({stream,muted,video}:{stream:MediaStream;muted:boolean;video:boolean}){
  const ref=useRef<HTMLVideoElement>(null);
  useEffect(()=>{const el=ref.current;if(el){el.srcObject=stream;el.play().catch(()=>{});}return()=>{if(el)el.srcObject=null;};},[stream]);
  return <video ref={ref} muted={muted} autoPlay playsInline className={video?'':'audio-tile'}/>;
}
export function useCalls(data:Snapshot,say:(s:string)=>void,refresh:()=>Promise<void>){
  const [call,setCall]=useState<Call|null>(null),[mic,setMic]=useState(true),[cam,setCam]=useState(false),[error,setErr]=useState(''),[,tick]=useState(0);
  const current=useRef<Call|null>(null),media=useRef<RoomMedia|null>(null),waiting=useRef<any[]>([]),ready=useRef(false);
  const release=()=>{current.current=null;media.current?.close();media.current=null;ready.current=false;waiting.current=[];setCall(null);};
  async function end(){const c=current.current;release();if(c)await api('/calls/'+c.id+'/leave',{}).catch(()=>{});await refresh();}
  async function join(c:Call){
    if(current.current)return;current.current=c;setCall(c);setErr('');setMic(true);setCam(c.video);ready.current=false;waiting.current=[];
    const m=new RoomMedia(data.me.id,c,data.config.iceServers,()=>tick(x=>x+1),e=>setErr(errorText(e)));media.current=m;
    try{const joined=await m.open();if(current.current?.id!==c.id){m.close();return;}
      if(current.current.joined.length<=joined.joined.length){current.current=joined;setCall(joined);}
      ready.current=true;for(const e of waiting.current)m.signal(e.from,e.signal);waiting.current=[];
    }catch(e){if(current.current?.id===c.id){say(errorText((e as Error).message));await end();}}
  }
  async function start(room:string,video:boolean){try{if(current.current)return;checkCallSupport();await join(await api<Call>('/calls',{conversationId:room,video}));}catch(e){say(errorText((e as Error).message));}}
  useEffect(()=>{
    function event(ev:Event){const e=(ev as CustomEvent).detail;
      if(e.type==='call-ended'&&current.current?.id===e.id){release();return;}
      if(e.type==='call'&&current.current?.id===e.call.id){if(e.call.ended){release();}else{current.current=e.call;setCall(e.call);media.current?.members(e.call.joined);}}
      if(e.type==='signal'&&e.callId===current.current?.id){if(ready.current)media.current?.signal(e.from,e.signal);else waiting.current.push(e);}
    }
    const hide=()=>{if(current.current)navigator.sendBeacon('/api/calls/'+current.current.id+'/leave',new Blob(['{}'],{type:'application/json'}));media.current?.close();};
    window.addEventListener('sora-event',event);window.addEventListener('pagehide',hide);
    return()=>{window.removeEventListener('sora-event',event);window.removeEventListener('pagehide',hide);media.current?.close();};
  },[]);
  useEffect(()=>{const c=data.calls.find(x=>x.id===current.current?.id);if(c?.ended || current.current&&!data.rooms.some(r=>r.id===current.current?.conversationId))release();},[data.calls,data.rooms]);
  useEffect(()=>{if(!call)return;const timer=setInterval(()=>api('/calls/'+call.id+'/ping',{}).catch(()=>{}),20000);return()=>clearInterval(timer);},[call?.id]);
  const incoming=data.calls.find(c=>!c.ended&&c.creatorId!==data.me.id&&!c.joined.includes(data.me.id)&&!c.declined.includes(data.me.id)&&Date.now()-Date.parse(c.startedAt)<90000);
  const heading=(c:Call)=>{const r=data.rooms.find(x=>x.id===c.conversationId);return r?roomName(data,r):t('Calls');};
  const overlay=call?<div className="call-overlay" role="dialog" aria-label={t(call.video?'Video call':'Voice call')}><div className="call-title"><span>{t(call.joined.length>1?'In call':'Ringing…')}</span><h1>{heading(call)}</h1>{error&&<p role="alert">{error}</p>}</div><div className="tiles">{[...new Set([data.me.id,...call.joined])].map(id=>{
    const mine=id===data.me.id,p=data.people.find(p=>p.id===id),stream=mine?media.current?.local:media.current?.remotes.get(id);
    return <div className="tile" key={id}><Avatar p={p}/>{stream&&<Player stream={stream} muted={mine} video={call.video&&(!mine||cam)}/>}<b>{p?.name}</b></div>;
  })}</div><div className="call-controls"><IconButton icon={mic?Mic:MicOff} label="Microphone" action={()=>{media.current?.toggle('audio',!mic);setMic(!mic);}}/>{call.video&&<IconButton icon={cam?Video:VideoOff} label="Camera" action={()=>{media.current?.toggle('video',!cam);setCam(!cam);}}/>}<IconButton icon={PhoneOff} label="End call" className="hang" action={end}/></div></div>:incoming?<div className="incoming" role="alert"><Avatar p={data.people.find(p=>p.id===incoming.creatorId)}/><span><b>{heading(incoming)}</b><small>{t(incoming.video?'Video call':'Voice call')}</small></span><IconButton icon={PhoneOff} label="Decline" className="hang" action={()=>{api('/calls/'+incoming.id+'/decline',{}).then(refresh).catch(()=>{});}}/><IconButton icon={Phone} label="Answer" className="green" action={()=>join(incoming)}/></div>:null;
  return {start,overlay};
}
