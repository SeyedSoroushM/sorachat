import React,{useEffect,useRef,useState} from 'react';
import {AlertCircle,ArrowDownToLine,ArrowLeft,Ban,Camera,Check,CheckCheck,ChevronLeft,Clock3,Copy,Ellipsis,FileText,Forward,Image as ImageIcon,Mic,Paperclip,Phone,Plus,Reply,Search,Send,Smile,Square,Star,Video,X} from 'lucide-react';
import {api,encodeFile,errorText} from './api';
import {t,count,clock,day} from './lang';
import {Avatar,Empty,IconButton,RoomAvatar,roomName,roomPerson,useApp,isMobile} from './common';
import {presenceText,memberJoinText} from './presence';
import type {Message,Room} from './model';
export const reactionSet=['👍','❤️','😂','😮','😢','🙏','🎉','🔥','👏','💚'];
export const messageLabel=(m:Pick<Message,'body'|'deleted'|'file'>)=>m.deleted?t('This message was deleted'):m.body||(m.file?t(m.file.type.startsWith('image/')?'Photo':m.file.type.startsWith('audio/')?'Voice message':m.file.type.startsWith('video/')?'Video':'Document'):'');
export function LinkedText({text}:{text:string}){return <>{text.split(/(https?:\/\/[^\s<>]+)/gi).map((part,i)=>/^https?:\/\//i.test(part)?<a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a>:<React.Fragment key={i}>{part}</React.Fragment>)}</>;}
export function MediaFile({file}:{file:NonNullable<Message['file']>}){
  const url='/api/files/'+file.id;
  if(file.type.startsWith('image/'))return <a className="media-image" href={url} target="_blank" rel="noopener"><img src={url} alt={file.name} loading="lazy"/></a>;
  if(file.type.startsWith('video/'))return <video className="media-video" controls playsInline preload="metadata" src={url}/>;
  if(file.type.startsWith('audio/'))return <audio className="media-audio" controls preload="metadata" src={url}/>;
  return <a className="doc-file" href={url} download={file.name}><FileText size={28}/><span><b>{file.name}</b><small>{count(Math.ceil(file.size/1024))} KB</small></span><ArrowDownToLine size={17}/></a>;
}
function Bubble({m,group,open,delivery}:{m:Message;group:boolean;open:()=>void;delivery?:'sending'|'sent'|'failed'}){
  const {data}=useApp(),mine=m.sender===data.me.id, timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),point=useRef([0,0]),[pressing,setPressing]=useState(false);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const recipients=data.rooms.find(r=>r.id===m.room)?.members.filter(id=>id!==m.sender)||[];
  const readAll=recipients.every(id=>m.readBy.includes(id)), deliveredAll=recipients.every(id=>m.deliveredTo.includes(id));
  const name=(id:string)=>data.people.find(p=>p.id===id)?.name||'';
  if(m.system)return <div className="system-line"><span>{memberJoinText(name(m.sender),data.rooms.find(r=>r.id===m.room)?.title||t('the group'))}</span></div>;
  return <div className={'msg-line '+(mine?'mine':'theirs')}><article className={'bubble '+(m.file?'has-file ':'')+(pressing?'pressing':'')} data-message-id={m.id} tabIndex={0} onContextMenu={e=>{e.preventDefault();open();}} onDragStart={e=>e.preventDefault()} onPointerDown={e=>{if(e.pointerType!=='touch'&&e.pointerType!=='pen')return;point.current=[e.clientX,e.clientY];setPressing(true);timer.current=setTimeout(()=>{if(navigator.vibrate)navigator.vibrate(8);open();setPressing(false);},460);}} onPointerMove={e=>{if(Math.hypot(e.clientX-point.current[0],e.clientY-point.current[1])>9){clearTimeout(timer.current);setPressing(false);}}} onPointerUp={()=>{clearTimeout(timer.current);setPressing(false);}} onPointerCancel={()=>{clearTimeout(timer.current);setPressing(false);}} onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();open();}}}>
    {group&&!mine&&<b className="sender-name">{name(m.sender)}</b>}
    {m.forwarded&&!m.deleted&&<small className="forwarded"><Forward size={13}/>{t('Forwarded')}</small>}
    {m.quote&&!m.deleted&&<blockquote><b>{name(m.quote.sender)}</b><span dir="auto">{m.quote.deleted?t('This message was deleted'):m.quote.body||t('Document')}</span></blockquote>}
    {m.file&&<MediaFile file={m.file}/>}
    {m.deleted?<i className="deleted"><Ban size={15}/>{t('This message was deleted')}</i>:m.body&&<span className="bubble-body" dir="auto"><LinkedText text={m.body}/></span>}
    <span className="msg-meta">{m.starred&&<Star size={11} fill="currentColor"/>}{m.edited&&!m.deleted&&t('Edited')+' '}{clock(m.created)}{mine&&(delivery==='sending'?<Clock3 size={14}/>:delivery==='failed'?<AlertCircle size={14}/>:delivery==='sent'?<Check size={14}/>:deliveredAll||readAll?<CheckCheck className={readAll?'read':''} size={16}/>:<Check size={14}/>)}</span>
    {m.reactions.length>0&&<button className="reactions" onClick={open} aria-label={t('Reactions')}>{[...new Set(m.reactions.map(x=>x.emoji))].join(' ')}{m.reactions.length>1&&' '+count(m.reactions.length)}</button>}
    {!m.deleted&&<button className="bubble-more" aria-label={t('Options')} onClick={open}><Ellipsis size={15}/></button>}
  </article></div>;
}
export function Thread({room,back,quoted}:{room:Room;back:()=>void;quoted:Message|null}){
  const {data,revision,refresh,run,dialog,say,connected,startCall}=useApp(), [items,setItems]=useState<Message[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false);
  const [draft,setDraft]=useState(''),[quote,setQuote]=useState<Message|null>(null),[pop,setPop]=useState(''),[search,setSearch]=useState(false),[needle,setNeedle]=useState(''),[typing,setTyping]=useState('');
  const [recording,setRecording]=useState(false),[seconds,setSeconds]=useState(0),[presenceNow,setPresenceNow]=useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setPresenceNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  const active=useRef(true),bottom=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),uploadRef=useRef<HTMLInputElement>(null);
  const near=useRef(true),lastScroll=useRef(''),lastType=useRef(0),wasRead=useRef(0),oldest=useRef(0),loadId=useRef(0);
  const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),cancelRec=useRef(false);
  const writable=room.kind!=='channel'||room.owner===data.me.id, peer=roomPerson(data,room);
  type Outgoing={client:string;message:Message;status:'sending'|'sent'|'failed';text:string;originalQuote:Message|null;file?:Blob;name:string};
  const [outbox,setOutbox]=useState<Outgoing[]>([]);
  const sendingRef=useRef(false);
  const displayItems=[...items,...outbox.filter(p=>!items.some(m=>m.id===p.message.id)).map(p=>p.message)];
  useEffect(()=>{setOutbox(prev=>{const next=prev.filter(p=>!items.some(m=>m.id===p.message.id));return next.length===prev.length?prev:next;});},[items,outbox]);
  useEffect(()=>{
    const scroller=list.current;
    if(!scroller)return;
    const tick=()=>{if(near.current)scroller.scrollTop=scroller.scrollHeight;};
    const vv=window.visualViewport;
    vv?.addEventListener('resize',tick);
    return()=>vv?.removeEventListener('resize',tick);
  },[]);
  useEffect(()=>{active.current=true;return()=>{active.current=false;cancelRec.current=true;if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(x=>x.stop());};},[]);
  useEffect(()=>{
    let stopped=false;const request=++loadId.current;
    const endpoint='/messages?room='+room.id+(needle?'&search='+encodeURIComponent(needle):'');
    async function reload(){
      let page=await api<{items:Message[];more:boolean}>(endpoint), rows=page.items;
      const floor=oldest.current;
      while(!stopped && !needle && floor && page.more && rows[0]?.seq>floor){
        page=await api(endpoint+'&before='+rows[0].seq);
        rows=[...page.items,...rows];
      }
      if(!stopped && request===loadId.current){setItems(rows);setMore(page.more);}
    }
    reload().catch(e=>{if(!stopped)say(errorText(e.message));});
    return()=>{stopped=true;};
  },[room.id,revision,needle]);
  useEffect(()=>{if(quoted?.room===room.id){setQuote(quoted);input.current?.focus();}},[quoted,room.id]);
  const last=items.at(-1);
  useEffect(()=>{
    if(!last||needle)return;
    if(near.current&&lastScroll.current!==last.id){const scroller=list.current;if(scroller)scroller.scrollTop=scroller.scrollHeight;lastScroll.current=last.id;}
    const mark=()=>{if(!document.hidden&&(!isMobile()||!!list.current?.offsetWidth)&&wasRead.current<last.seq&&near.current){wasRead.current=last.seq;api('/read',{room:room.id,through:last.seq}).catch(()=>{wasRead.current=0;});}};
    mark();document.addEventListener('visibilitychange',mark);window.addEventListener('focus',mark);window.addEventListener('sora-room-open',mark);
    return()=>{document.removeEventListener('visibilitychange',mark);window.removeEventListener('focus',mark);window.removeEventListener('sora-room-open',mark);};
  },[last?.id,needle,room.id]);
  useEffect(()=>{let timer:ReturnType<typeof setTimeout>;function recv(ev:Event){const e=(ev as CustomEvent).detail;if(e.type==='typing'&&e.room===room.id){setTyping(e.user);clearTimeout(timer);timer=setTimeout(()=>setTyping(''),2900);}}
    window.addEventListener('sora-event',recv);return()=>{clearTimeout(timer);window.removeEventListener('sora-event',recv);};},[room.id]);
  useEffect(()=>{if(!recording)return;const id=setInterval(()=>setSeconds(s=>s+1),1000);return()=>clearInterval(id);},[recording]);
  useEffect(()=>{if(seconds>=120&&recorder.current?.state==='recording')recorder.current.stop();},[seconds]);
  async function older(){
    if(!items.length||busy)return;setBusy(true);const h=list.current?.scrollHeight||0, id=++loadId.current;
    try{const p=await api('/messages?room='+room.id+'&before='+items[0].seq+(needle?'&search='+encodeURIComponent(needle):''));if(!active.current||id!==loadId.current)return;oldest.current=p.items[0]?.seq||items[0].seq;setItems(prev=>[...p.items.filter((x:Message)=>!prev.some(y=>y.id===x.id)),...prev]);setMore(p.more);requestAnimationFrame(()=>{if(list.current)list.current.scrollTop+=list.current.scrollHeight-h;});}finally{setBusy(false);}
  }
  async function send(file?:Blob,name='file',retry?:Outgoing){
    if(file&&sendingRef.current)return;
    if(file&&file.size>data.config.uploadBytes)throw Error('fileSize');
    const body=retry?retry.text:draft.trim(), quoted=retry?retry.originalQuote:quote;
    if(!file&&!body)return;
    const client=retry?.client||crypto.randomUUID(),replyId=quoted?.id;
    const optimistic:Message={id:'local-'+client,seq:0,room:room.id,sender:data.me.id,
      body:file?(file.type.startsWith('image/')?'📷 ':file.type.startsWith('video/')?'🎬 ':file.type.startsWith('audio/')?'🎤 ':'📎 ')+name:body,
      created:Date.now(),system:false,deleted:false,edited:false,forwarded:false,starred:false,
      file:null,quote:quoted?{sender:quoted.sender,body:quoted.body,deleted:quoted.deleted,file:!!quoted.file}:null,
      readBy:[],deliveredTo:[],reactions:[]};
    if(file){sendingRef.current=true;setBusy(true);}
    setOutbox(prev=>[...prev.filter(p=>p.client!==client),{client,message:optimistic,status:'sending',text:body,originalQuote:quoted,file,name}]);
    // Update the UI before the HTTP request (and any background push delivery) completes.
    if(!retry){setDraft('');setQuote(null);setPop('');}near.current=true;
    requestAnimationFrame(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight;input.current?.focus({preventScroll:true});});
    try{
      const response=await api<{id:string}>('/messages',{room:room.id,body,client,reply:replyId,file:file?await encodeFile(file,name):undefined});
      if(active.current){
        setOutbox(prev=>prev.map(p=>p.client===client?{...p,status:'sent',message:{...p.message,id:response.id}}:p));
        refresh().catch(()=>{});
      }
    }catch(error){
      if(active.current)setOutbox(prev=>prev.map(p=>p.client===client?{...p,status:'failed'}:p));
      throw error;
    }finally{if(file){sendingRef.current=false;if(active.current)setBusy(false);}}
  }
  function selectFile(accept:string,camera=false){const f=uploadRef.current;if(!f)return;f.accept=accept;if(camera)f.setAttribute('capture','environment');else f.removeAttribute('capture');setPop('');f.click();}
  async function record(){
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('mediaAccess');
    let live;try{live=await navigator.mediaDevices.getUserMedia({audio:true});}catch{throw Error('mediaAccess');}
    if(!active.current){live.getTracks().forEach(t=>t.stop());return;}
    stream.current=live;cancelRec.current=false;
    const mime=['audio/webm','audio/mp4','audio/ogg'].find(m=>MediaRecorder.isTypeSupported(m)), chunks:BlobPart[]=[];
    const r=new MediaRecorder(live,mime?{mimeType:mime}:{});recorder.current=r;
    r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    r.onstop=()=>{live.getTracks().forEach(t=>t.stop());if(active.current){setRecording(false);if(!cancelRec.current&&chunks.length)run(()=>send(new Blob(chunks,{type:r.mimeType}),'voice-'+Date.now()+'.'+(r.mimeType.includes('mp4')?'m4a':r.mimeType.includes('ogg')?'ogg':'webm')));}};
    r.start();setSeconds(0);setRecording(true);
  }
  function finish(cancel:boolean){cancelRec.current=cancel;if(recorder.current?.state==='recording')recorder.current.stop();}
  let prev='';
  return <><header className="thread-head"><IconButton icon={ChevronLeft} label="Back" className="mobile-back" action={back}/><div className="peer-info"><button type="button" className="peer-avatar-button" aria-label={t('Profile photo')} onClick={()=>{if(peer?.avatar)dialog({kind:'avatar',id:peer.id,mode:peer.name,room:room.id});else dialog({kind:'info',id:room.id});}}><RoomAvatar room={room} small/></button><button type="button" className="peer-name-button" onClick={()=>dialog({kind:'info',id:room.id})}><span><b>{roomName(data,room)}</b><small>{typing?t('Typing…'):room.kind==='group'?count(room.members.length)+' '+t('Members'):room.kind==='channel'?t('Channels'):room.kind==='saved'?t('Message yourself'):presenceText(peer,presenceNow)}</small></span></button></div>
    <div className="thread-tools">{(room.kind==='direct'||room.kind==='group')&&<span className="call-pair"><IconButton icon={Video} label="Video call" disabled={!connected} action={()=>startCall(room.id,true)}/><IconButton icon={Phone} label="Voice call" disabled={!connected} action={()=>startCall(room.id,false)}/></span>}<IconButton icon={Search} label="Search messages" className="desktop-only" action={()=>{setSearch(!search);setNeedle('');}}/><IconButton icon={Ellipsis} label="More" className="thread-dots" action={()=>dialog({kind:'room-menu',id:room.id})}/></div></header>
    {search&&<div className="thread-search"><Search size={16}/><input autoFocus aria-label={t('Search messages')} placeholder={t('Search messages')} value={needle} onChange={e=>{oldest.current=0;setNeedle(e.target.value);}}/><IconButton icon={X} label="Close" action={()=>{setSearch(false);setNeedle('');}}/></div>}
    <div className="timeline" ref={list} onScroll={()=>{const l=list.current;if(l){const atEnd=l.scrollHeight-l.scrollTop-l.clientHeight<110,justReached=atEnd&&!near.current;near.current=atEnd;if(justReached)window.dispatchEvent(new Event('sora-room-open'));}}}>{more&&<button className="older" disabled={busy} onClick={()=>run(older)}>{t('Load earlier messages')}</button>}{!items.length&&<div className="timeline-empty"><span>{t(needle?'No results':'Send the first message.')}</span></div>}{displayItems.map(m=>{const date=day(m.created),show=prev!==date;prev=date;const outgoing=outbox.find(p=>p.message.id===m.id);return <React.Fragment key={m.id}>{show&&<div className="date-pill">{date}</div>}<Bubble m={m} group={room.kind==='group'} delivery={outgoing?.status} open={()=>{if(!outgoing&&!m.deleted&&!m.system)dialog({kind:'message',message:m});}}/>{outgoing&&<div className={'outgoing-state '+outgoing.status} role="status">{outgoing.status==='sending'?t('Sending…'):outgoing.status==='sent'?t('Sent'): <button type="button" onClick={()=>{setOutbox(prev=>prev.filter(p=>p.client!==outgoing.client));run(()=>send(outgoing.file,outgoing.name,outgoing));}}>{t('Retry')}</button>}</div>}</React.Fragment>;})}<div ref={bottom}/></div>
    {writable?<div className="compose-area"><input type="file" ref={uploadRef} hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)run(()=>send(f,f.name));}}/>
    {quote&&<div className="reply-bar"><Reply size={18}/><span><b>{data.people.find(p=>p.id===quote.sender)?.name}</b><small>{messageLabel(quote)}</small></span><IconButton icon={X} label="Cancel" action={()=>setQuote(null)}/></div>}
    {pop&&<><button className="menu-catcher" onClick={()=>setPop('')} aria-label={t('Close')}/><div className={'compose-pop '+(pop==='emoji'?'emoji-grid':'menu')}>{pop==='emoji'?[...reactionSet,'😊','👋','✨','🎂','☕','🌿','⭐','🚀'].map(e=><button key={e} onClick={()=>{setDraft(s=>s+e);setPop('');input.current?.focus();}}>{e}</button>):<><button onClick={()=>selectFile('image/*,video/*')}><ImageIcon/>{t('Photo or video')}</button><button onClick={()=>selectFile('*/*')}><FileText/>{t('Document')}</button><button onClick={()=>selectFile('image/*',true)}><Camera/>{t('Camera')}</button></>}</div></>}
    <div className="composer">{recording?<><button className="danger text-button" onClick={()=>finish(true)}>{t('Cancel')}</button><span className="recording">● {t('Recording')} · {count(seconds)}s</span><IconButton icon={Send} label="Finish recording" className="send" action={()=>finish(false)}/></>:<><IconButton icon={Plus} label="Attach" disabled={busy} action={()=>setPop(pop==='attach'?'':'attach')}/><div className="compose-input"><IconButton icon={Smile} label="Emoji" action={()=>setPop(pop==='emoji'?'':'emoji')}/><textarea rows={1} maxLength={8000} ref={input} aria-label={t('Type a message')} placeholder={t('Type a message')} value={draft} onChange={e=>{setDraft(e.target.value);if(Date.now()-lastType.current>1800){lastType.current=Date.now();api('/typing',{room:room.id}).catch(()=>{});}}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!isMobile()){e.preventDefault();if(!busy)run(()=>send());}}}/></div>{!draft&&<IconButton icon={Camera} label="Camera" className="mobile-camera" action={()=>selectFile('image/*',true)}/>}<IconButton icon={draft.trim()?Send:Mic} label={draft.trim()?'Send':'Record voice'} className={'send '+(draft?'has-draft':'')} disabled={busy} action={()=>run(()=>draft.trim()?send():record())}/></>}</div></div>:<div className="channel-footer">{t('Only the channel owner can post.')}</div>}</>;
}
