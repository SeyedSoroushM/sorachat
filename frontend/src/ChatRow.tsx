import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Archive,Check,CheckCheck,Ellipsis,Eye,Pin,VolumeX,X} from 'lucide-react';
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
  return createPortal(<div className="peek-veil" role="presentation" onPointerDown={e=>e.stopPropagation()} onClick={close}>
    <section className="peek-card" role="dialog" aria-modal="true" aria-label={t('Chat preview')} onClick={e=>e.stopPropagation()}>
      <header><RoomAvatar room={room} small/><strong dir="auto">{roomName(data,room)}</strong><button aria-label={t('Close')} onClick={close}><X size={20}/></button></header>
      <div className="peek-messages">{loading?<p>{t('Loading')}</p>:messages.length?messages.map(m=><div key={m.id} className={'peek-message '+(m.sender===data.me.id?'mine':'')}><small>{data.people.find(p=>p.id===m.sender)?.name}</small><div dir="auto">{m.deleted?t('This message was deleted'):m.body||(m.file?t('Photo or video'):'')}</div></div>):<p>{t('No messages yet')}</p>}</div>
      <footer><button onClick={close}>{t('Close')}</button><button onClick={()=>{close();openRoom(room.id);}}>{t('Open chat')}</button><button onClick={()=>{close();dialog({kind:'room-menu',id:room.id});}}><Ellipsis size={15}/>{t('More')}</button></footer>
    </section>
  </div>,document.body);
}
export function ChatRow({r}:{r:Room}){
  const {data,active,openRoom,dialog,refresh,run}=useApp();
  const [offset,setOffset]=useState(0),[peek,setPeek]=useState(false);
  const state=useRef({x:0,y:0,dx:0,drag:false,held:false,down:false}),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),suppress=useRef(false);
  const clear=()=>clearTimeout(timer.current);
  useEffect(()=>()=>clear(),[]);
  function hold(){state.current.held=true;suppress.current=true;setOffset(0);if(r.locked&&!r.unlocked)dialog({kind:'unlock-chat',id:r.id});else setPeek(true);if(navigator.vibrate)navigator.vibrate(8);}
  function begin(e:React.PointerEvent){if(e.button!==0)return;try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}clear();state.current={x:e.clientX,y:e.clientY,dx:0,drag:false,held:false,down:true};suppress.current=false;
    if(e.pointerType==='touch'||e.pointerType==='pen')timer.current=setTimeout(hold,460);
  }
  function move(e:React.PointerEvent){const st=state.current;if(!st.down)return;const dx=e.clientX-st.x,dy=e.clientY-st.y;
    if(Math.abs(dy)>12){clear();if(!st.drag)return;}
    if(!st.drag&&Math.abs(dx)>13&&Math.abs(dx)>Math.abs(dy)*1.25){st.drag=true;clear();}
    if(st.drag){st.dx=Math.max(-120,Math.min(120,dx));suppress.current=true;setOffset(st.dx);}
  }
  function end(){clear();const st=state.current;if(st.drag)setOffset(Math.abs(st.dx)>52?Math.sign(st.dx)*110:0);st.drag=false;st.down=false;}
  function tap(){if(suppress.current||state.current.held){suppress.current=false;return;}if(offset){setOffset(0);return;}if(r.locked&&!r.unlocked)dialog({kind:'unlock-chat',id:r.id});else openRoom(r.id);}
  function change(key:string,value:boolean){setOffset(0);run(async()=>{await api('/rooms/'+r.id,{key,value});await refresh();});}
  const last=r.locked&&!r.unlocked?t('Locked chat'):r.last_system?memberJoinText(data.people.find(p=>p.id===r.last_sender)?.name||t('Member'),roomName(data,r)):r.last_deleted?t('This message was deleted'):r.last_body||(r.last_mime?t(r.last_mime.startsWith('image/')?'Photo':r.last_mime.startsWith('audio/')?'Voice message':r.last_mime.startsWith('video/')?'Video':'Document'):'');
  return <div className={'chat-swipe '+(active===r.id?'selected':'')}>
    <div className="swipe-actions swipe-left"><button onClick={()=>change('unread',true)}>{t('Unread')}</button><button onClick={()=>change('pinned',!r.pinned)}><Pin size={18}/>{t(r.pinned?'Unpin chat':'Pin chat')}</button></div>
    <div className="swipe-actions swipe-right"><button onClick={()=>{setOffset(0);dialog({kind:'room-menu',id:r.id});}}><Ellipsis size={19}/>{t('More')}</button><button onClick={()=>change('archived',!r.archived)}><Archive size={18}/>{t(r.archived?'Unarchive':'Archive')}</button></div>
    <div className="chat-line" style={{transform:`translate3d(${offset}px,0,0)`}}
      onContextMenu={e=>{e.preventDefault();clear();setOffset(0);dialog({kind:'room-menu',id:r.id});}}
      onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <button className="chat-row" onClick={tap}><RoomAvatar room={r}/><span className="chat-copy"><span className="chat-top"><b dir="auto">{roomName(data,r)}</b><time>{r.last_at?roomTime(r.last_at):''}</time></span><span className="chat-bottom"><span className="preview">{!r.last_system&&r.last_sender===data.me.id&&(r.receipt==='sent'?<Check size={15}/>:<CheckCheck className={r.receipt==='read'?'read':''} size={16}/>)}<span dir="auto">{last||(r.kind==='saved'?t('Message yourself'):t('No messages yet'))}</span></span><span className="row-bits">{!!r.muted&&<VolumeX size={13}/>} {!!r.pinned&&<Pin size={13} fill="currentColor"/>}{r.unread>0&&<em>{count(r.unread)}</em>}</span></span></span></button>
      <button className="row-more" aria-label={t('Options')+' · '+roomName(data,r)} onClick={e=>{e.stopPropagation();dialog({kind:'room-menu',id:r.id});}}><Ellipsis size={15}/></button>
    </div>
    {peek&&<ChatPeek room={r} close={()=>{setPeek(false);suppress.current=false;}}/>}
  </div>;
}
