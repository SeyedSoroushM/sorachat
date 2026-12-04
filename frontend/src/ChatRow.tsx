import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Archive,Check,CheckCheck,Ellipsis,Pin,VolumeX,X} from 'lucide-react';
import {api} from './api';
import {t,count} from './lang';
import {RoomAvatar,roomName,roomTime,useApp} from './common';
import {memberJoinText} from './presence';
import type {Room,Message} from './model';

// A read-only message peek: unlike Thread it NEVER calls /read or /delivered.
function ChatPeek({room,close}:{room:Room;close:()=>void}){
  const {data,dialog,openRoom}=useApp();
  const [messages,setMessages]=useState<Message[]>([]),[loading,setLoading]=useState(true);
  useEffect(()=>{
    let live=true;
    api<{items:Message[]}>('/messages?room='+encodeURIComponent(room.id))
      .then(x=>{if(live)setMessages(x.items.slice(-5));}).catch(()=>{}).finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[room.id]);
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();close();}};
    document.addEventListener('keydown',onKey);
    return()=>document.removeEventListener('keydown',onKey);
  },[close]);
  return createPortal(<div className="peek-veil" role="presentation" onPointerDown={e=>e.stopPropagation()} onClick={close}>
    <section className="peek-card" role="dialog" aria-modal="true" aria-label={t('Chat preview')} onClick={e=>e.stopPropagation()}>
      <header><RoomAvatar room={room} small/><strong dir="auto">{roomName(data,room)}</strong><button aria-label={t('Close')} onClick={close}><X size={20}/></button></header>
      <div className="peek-messages">{loading?<p>{t('Loading')}</p>:messages.length?messages.map(m=><div key={m.id} className={'peek-message '+(m.sender===data.me.id?'mine':'')}><small>{data.people.find(p=>p.id===m.sender)?.name}</small><div dir="auto">{m.deleted?t('This message was deleted'):m.body||(m.file?t('Photo or video'):'')}</div></div>):<p>{t('No messages yet')}</p>}</div>
      <footer><button onClick={close}>{t('Close')}</button><button onClick={()=>{close();openRoom(room.id);}}>{t('Open chat')}</button><button onClick={()=>{close();dialog({kind:'room-menu',id:room.id});}}><Ellipsis size={15}/>{t('More')}</button></footer>
    </section>
  </div>,document.body);
}

const ACTION_WIDTH=164;
const SWIPE_THRESHOLD=47;
const DRAG_THRESHOLD=13;
type Gesture={startX:number;startY:number;dx:number;down:boolean;drag:boolean;held:boolean;pointer:number|null};
const newGesture=():Gesture=>({startX:0,startY:0,dx:0,down:false,drag:false,held:false,pointer:null});

export function ChatRow({r}:{r:Room}){
  const {data,active,openRoom,dialog,refresh,run}=useApp();
  const [offset,setOffset]=useState(0),[peek,setPeek]=useState(false),[dragging,setDragging]=useState(false);
  const wrapper=useRef<HTMLDivElement>(null),gesture=useRef<Gesture>(newGesture());
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),suppressClick=useRef(false),reset=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const clear=()=>clearTimeout(timer.current);
  const closeSwipe=()=>setOffset(0);
  const swipeOpen=offset!==0;
  useEffect(()=>()=>{clear();clearTimeout(reset.current);},[]);
  useEffect(()=>{
    if(!swipeOpen)return;
    const dismiss=(e:PointerEvent)=>{if(!wrapper.current?.contains(e.target as Node))closeSwipe();};
    const onAnother=(e:Event)=>{if((e as CustomEvent<string>).detail!==r.id)closeSwipe();};
    document.addEventListener('pointerdown',dismiss,true);
    window.addEventListener('sora-swipe-open',onAnother);
    return()=>{document.removeEventListener('pointerdown',dismiss,true);window.removeEventListener('sora-swipe-open',onAnother);};
  },[swipeOpen,r.id]);
  function hold(){
    if(!gesture.current.down||gesture.current.drag)return;
    gesture.current.held=true;
    suppressClick.current=true;
    closeSwipe();
    if(r.locked&&!r.unlocked)dialog({kind:'unlock-chat',id:r.id});else setPeek(true);
    if(navigator.vibrate)navigator.vibrate(8);
  }
  function begin(e:React.PointerEvent<HTMLButtonElement>){
    if(e.button!==0||!e.isPrimary)return;
    clear();clearTimeout(reset.current);
    gesture.current={startX:e.clientX,startY:e.clientY,dx:0,down:true,drag:false,held:false,pointer:e.pointerId};
    suppressClick.current=false;
    // Pointer capture here would steal the initial tap and the three-dot button.
    // Capture only after a horizontal gesture has been recognized.
    if(!offset)timer.current=setTimeout(hold,510);
  }
  function move(e:React.PointerEvent<HTMLButtonElement>){
    const g=gesture.current;
    if(!g.down||g.pointer!==e.pointerId||g.held)return;
    const dx=e.clientX-g.startX,dy=e.clientY-g.startY;
    if(!g.drag&&Math.abs(dy)>11&&Math.abs(dy)>=Math.abs(dx)){
      clear();g.down=false;suppressClick.current=true;reset.current=setTimeout(()=>{suppressClick.current=false;},350);return; // Preserve native vertical list scrolling.
    }
    if(!g.drag&&Math.abs(dx)>DRAG_THRESHOLD&&Math.abs(dx)>Math.abs(dy)*1.3){
      clear();g.drag=true;setDragging(true);
      try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}
    }
    if(g.drag){
      if(e.cancelable)e.preventDefault();
      g.dx=Math.max(-ACTION_WIDTH,Math.min(ACTION_WIDTH,dx));
      setOffset(g.dx);
    }
  }
  function end(e:React.PointerEvent<HTMLButtonElement>){
    clear();const g=gesture.current;
    if(g.pointer!==e.pointerId)return;
    if(g.drag){
      const next=Math.abs(g.dx)>=SWIPE_THRESHOLD?Math.sign(g.dx)*ACTION_WIDTH:0;
      suppressClick.current=true;
      setOffset(next);
      if(next)window.dispatchEvent(new CustomEvent('sora-swipe-open',{detail:r.id}));
      // Synthetic click fires immediately after pointerup on modern mobile/desktop browsers.
      reset.current=setTimeout(()=>{suppressClick.current=false;},350);
    }else if(g.held){
      suppressClick.current=true;
      reset.current=setTimeout(()=>{suppressClick.current=false;},350);
    }
    g.down=false;g.drag=false;g.pointer=null;setDragging(false);
  }
  function cancel(e:React.PointerEvent<HTMLButtonElement>){clear();if(gesture.current.pointer!==e.pointerId)return;gesture.current=newGesture();setDragging(false);closeSwipe();}
  function tap(){
    if(suppressClick.current||gesture.current.held){suppressClick.current=false;return;}
    if(offset!==0){closeSwipe();return;}
    if(r.locked&&!r.unlocked)dialog({kind:'unlock-chat',id:r.id});else openRoom(r.id);
  }
  function change(key:string,value:boolean){closeSwipe();run(async()=>{await api('/rooms/'+r.id,{key,value});await refresh();});}
  const last=r.locked&&!r.unlocked?t('Locked chat'):r.last_system?memberJoinText(data.people.find(p=>p.id===r.last_sender)?.name||t('Member'),roomName(data,r)):r.last_deleted?t('This message was deleted'):r.last_body||(r.last_mime?t(r.last_mime.startsWith('image/')?'Photo':r.last_mime.startsWith('audio/')?'Voice message':r.last_mime.startsWith('video/')?'Video':'Document'):'');
  return <div ref={wrapper} className={'chat-swipe '+(active===r.id?'selected ':'')+(dragging?'dragging ':'')+(offset>0?'show-actions-right':offset<0?'show-actions-left':'')}>
    <div className="swipe-actions swipe-left" aria-hidden={offset>=0}><button tabIndex={offset<0?0:-1} onClick={()=>change('unread',true)}>{t('Unread')}</button><button tabIndex={offset<0?0:-1} onClick={()=>change('pinned',!r.pinned)}><Pin size={18}/>{t(r.pinned?'Unpin chat':'Pin chat')}</button></div>
    <div className="swipe-actions swipe-right" aria-hidden={offset<=0}><button tabIndex={offset>0?0:-1} onClick={()=>{closeSwipe();dialog({kind:'room-menu',id:r.id});}}><Ellipsis size={19}/>{t('More')}</button><button tabIndex={offset>0?0:-1} onClick={()=>change('archived',!r.archived)}><Archive size={18}/>{t(r.archived?'Unarchive':'Archive')}</button></div>
    <div className="chat-line" style={{transform:`translate3d(${offset}px,0,0)`}}>
      <button type="button" className="chat-row" onClick={tap}
        onContextMenu={e=>{e.preventDefault();clear();if(gesture.current.held)return;closeSwipe();if(e.nativeEvent.button===2)dialog({kind:'room-menu',id:r.id});else if(r.locked&&!r.unlocked)dialog({kind:'unlock-chat',id:r.id});else setPeek(true);}}
        onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onPointerLeave={()=>{if(gesture.current.down&&!gesture.current.drag)clear();}}>
        <RoomAvatar room={r}/><span className="chat-copy"><span className="chat-top"><b dir="auto">{roomName(data,r)}</b><time>{r.last_at?roomTime(r.last_at):''}</time></span><span className="chat-bottom"><span className="preview">{!r.last_system&&r.last_sender===data.me.id&&(r.receipt==='sent'?<Check size={15}/>:<CheckCheck className={r.receipt==='read'?'read':''} size={16}/>)}<span dir="auto">{last||(r.kind==='saved'?t('Message yourself'):t('No messages yet'))}</span></span><span className="row-bits">{!!r.muted&&<VolumeX size={13}/>} {!!r.pinned&&<Pin size={13} fill="currentColor"/>}{r.unread>0&&<em>{count(r.unread)}</em>}</span></span></span>
      </button>
      <button type="button" className="row-more" aria-label={t('Options')+' · '+roomName(data,r)} onClick={e=>{e.stopPropagation();clear();closeSwipe();dialog({kind:'room-menu',id:r.id});}}><Ellipsis size={17}/></button>
    </div>
    {peek&&<ChatPeek room={r} close={()=>{setPeek(false);gesture.current=newGesture();suppressClick.current=false;}}/>}
  </div>;
}
