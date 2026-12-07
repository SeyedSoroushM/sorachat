import React,{useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Archive,ChevronLeft,CircleDashed,Ellipsis,Eye,EyeOff,KeyRound,MessageCircle,MessagesSquare,Phone,Radio,Settings,UsersRound,WifiOff,X} from 'lucide-react';
import {useLocale,t} from './lang';
import {api,errorText} from './api';
import {Appearance,Avatar,Brand,Context,Empty,IconButton,Loading,isMobile,mobileLayoutQuery} from './common';
import type {Dialog,Message,Snapshot,Tab,SecurityAlert} from './model';
import {shortDevice} from './presence';
import {useCalls} from './calls';
import {Sidebar} from './sidebar';
import {Thread} from './thread';
import {Dialogs} from './dialogs';
import './styles.css';

function Login({success}:{success:()=>Promise<void>}){
  const [user,setUser]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);setError('');try{await api('/login',{username:user,password});await success();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <main className="signin"><header><Brand/></header><div className="signin-card"><div className="signin-art" aria-hidden="true"><div className="signin-mark"><img src="/icon.svg" alt=""/></div></div><div className="signin-form"><h1>{t('Sign in to your workspace')}</h1><p>{t('Use the username and password provided by your administrator.')}</p><form onSubmit={submit}><label>{t('Username')}<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} dir="ltr" required value={user} onChange={e=>setUser(e.target.value)}/></label><label>{t('Password')}<span className="password-wrap"><input name="password" autoComplete="current-password" type={show?'text':'password'} required value={password} dir="ltr" onChange={e=>setPassword(e.target.value)}/><IconButton icon={show?EyeOff:Eye} label={show?'Hide password':'Show password'} action={()=>setShow(!show)}/></span></label>{error&&<p role="alert" className="error">{errorText(error)}</p>}<button className="primary" disabled={busy}>{t(busy?'Loading':'Sign in')}</button></form><Appearance/></div></div></main>;
}
function App(){
  useLocale();const [state,setState]=useState<Snapshot|null>(null),[checking,setChecking]=useState(true),[failure,setFailure]=useState('');
  const fresh=useCallback(async()=>{try{setState(await api<Snapshot>('/bootstrap'));setFailure('');}catch(e){const code=(e as Error).message;if(code!=='signedOut')setFailure(code);else setState(null);}finally{setChecking(false);}},[]);
  useEffect(()=>{fresh();const ended=()=>{setState(null);setFailure('');};window.addEventListener('sora-signed-out',ended);return()=>window.removeEventListener('sora-signed-out',ended);},[]);
  if(checking)return <Loading/>;
  if(!state)return <>{failure&&<div className="system-error" role="alert">{errorText(failure)} <button onClick={fresh}>{t('Open')}</button></div>}<Login success={fresh}/></>;
  return <Workspace key={state.me.id} initial={state}/>;
}
function Workspace({initial}:{initial:Snapshot}){
  const [data,setData]=useState(initial),[tab,setTab]=useState<Tab>('chats'),[active,setActive]=useState<string|null>(null),[open,setOpen]=useState(false);
  const [dialog,setDialog]=useState<Dialog|null>(null),[connected,setConnected]=useState(false),[toast,setToast]=useState(''),[revision,setRev]=useState(0);
  const [banner,setBanner]=useState<{room?:string;text:string;sender?:string}|null>(null);
  const dataRef=useRef(data);dataRef.current=data;
  const checkSecurity=useCallback(async()=>{
    const alerts=await api<SecurityAlert[]>('/security-alerts');
    const unread=alerts.filter(a=>!a.seen);
    if(unread.length){
      setBanner({text:t('New sign-in to your account')+' · '+shortDevice(unread[0].agent)});
      await api('/security-alerts/seen',{ids:unread.map(a=>a.id)});
    }
  },[]);
  const current=useRef(true), inflight=useRef<Promise<void>|null>(null), again=useRef(false);
  const say=useCallback((msg:string)=>setToast(msg),[]);
  useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(''),4200);return()=>clearTimeout(id);},[toast]);
  useEffect(()=>{if(!banner)return;const id=setTimeout(()=>setBanner(null),6800);return()=>clearTimeout(id);},[banner]);
  useEffect(()=>{checkSecurity().catch(()=>{});},[checkSecurity]);
  // Mobile browsers publish viewport changes in several phases during rotation and
  // while the software keyboard opens/closes. Keep a keyboard-free baseline for
  // each orientation so rotating a focused composer cannot strand the footer below
  // the visual viewport. The full app still uses the normal dynamic viewport when
  // the keyboard is closed, which avoids double-counting iOS safe-area reservations.
  useEffect(()=>{
    const root=document.documentElement, vv=window.visualViewport;
    if(!vv)return;
    let raf=0;
    const baselines={portrait:0,landscape:0};
    const orientationTimers=new Set<ReturnType<typeof setTimeout>>();
    const reset=()=>{
      root.style.removeProperty('--sora-visible-height');
      root.style.removeProperty('--sora-visible-top');
      root.classList.remove('sora-keyboard-visible');
    };
    const orientationKey=()=>window.innerWidth>window.innerHeight?'landscape':'portrait';
    const editingNow=()=>{
      const focus=document.activeElement;
      return focus instanceof HTMLInputElement||focus instanceof HTMLTextAreaElement||focus instanceof HTMLSelectElement||!!focus?.closest('[contenteditable="true"]');
    };
    const update=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{
      if(!window.matchMedia(mobileLayoutQuery).matches){reset();return;}
      const key=orientationKey(), visualHeight=Math.max(1,Math.round(vv.height));
      const visualTop=Math.max(0,Math.round(vv.offsetTop));
      const layoutHeight=Math.max(document.documentElement.clientHeight||0,window.innerHeight||0);
      const layoutGap=Math.max(0,layoutHeight-visualHeight-visualTop);
      const screenAxis=key==='landscape'?Math.min(screen.width,screen.height):Math.max(screen.width,screen.height);
      const editing=editingNow();

      // A large layout/visual gap is the normal signal. The orientation-specific
      // baseline covers browsers that shrink innerHeight together with the keyboard.
      // The screen-ratio fallback handles the first focused rotation before a
      // keyboard-free baseline exists for the new orientation.
      const baseline=baselines[key];
      const baselineGap=baseline?baseline-visualHeight:0;
      const severeShrink=screenAxis>0&&visualHeight<screenAxis*.72;
      const keyboard=editing&&vv.scale<=1.05&&(layoutGap>110||baselineGap>110||severeShrink);

      if(!keyboard){
        // Refresh the baseline whenever the keyboard is definitely absent. This also
        // corrects stale portrait/landscape values after browser chrome settles.
        if(!editing||layoutGap<70)baselines[key]=visualHeight;
        reset();return;
      }
      root.style.setProperty('--sora-visible-height',Math.max(180,visualHeight)+'px');
      root.style.setProperty('--sora-visible-top',visualTop+'px');
      root.classList.add('sora-keyboard-visible');
    });};
    const scheduleOrientation=()=>{
      for(const timer of orientationTimers)clearTimeout(timer);
      orientationTimers.clear();
      reset();update();
      // Safari/WKWebView and Chromium can publish intermediate rotation geometry.
      // Re-measure across the settling window instead of trusting one event.
      for(const delay of [60,180,420]){
        const timer=setTimeout(()=>{orientationTimers.delete(timer);update();},delay);
        orientationTimers.add(timer);
      }
    };
    update();
    vv.addEventListener('resize',update);vv.addEventListener('scroll',update);
    window.addEventListener('resize',update);window.addEventListener('orientationchange',scheduleOrientation);
    window.addEventListener('pageshow',update);document.addEventListener('focusin',update);document.addEventListener('focusout',update);
    return()=>{for(const timer of orientationTimers)clearTimeout(timer);orientationTimers.clear();cancelAnimationFrame(raf);vv.removeEventListener('resize',update);vv.removeEventListener('scroll',update);window.removeEventListener('resize',update);window.removeEventListener('orientationchange',scheduleOrientation);window.removeEventListener('pageshow',update);document.removeEventListener('focusin',update);document.removeEventListener('focusout',update);reset();};
  },[]);
  const refresh=useCallback(async()=>{
    if(inflight.current){again.current=true;return inflight.current;}
    const task=async()=>{do{again.current=false;try{const next=await api<Snapshot>('/bootstrap');if(current.current){setData(next);setRev(x=>x+1);}}catch(e){if(current.current&&(e as Error).message!=='signedOut')say(errorText((e as Error).message));}}while(again.current&&current.current);};
    inflight.current=task().finally(()=>{inflight.current=null;});return inflight.current;
  },[say]);
  useEffect(()=>{
    current.current=true;let stopped=false,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>,update:ReturnType<typeof setTimeout>|undefined,delay=600;
    function later(){if(update)return;update=setTimeout(()=>{update=undefined;refresh();},65);}
    function connect(){
      if(stopped||document.hidden||socket&&socket.readyState<2)return;
      const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/hubs/chat');socket=ws;
      ws.onmessage=e=>{if(stopped)return;let v;try{v=JSON.parse(e.data);}catch{return;}
        if(v.type==='ready'){setConnected(true);delay=600;later();return;}
        window.dispatchEvent(new CustomEvent('sora-event',{detail:v}));
        if(v.type==='security')checkSecurity().catch(()=>{});
        const snap=dataRef.current, room=snap.rooms.find(r=>r.id===v.room);
        if(!document.hidden&&room&&!room.muted&&v.sender!==snap.me.id&&v.type==='message')
          setBanner({room:room.id,sender:typeof v.sender==='string'?v.sender:undefined,text:t('New message')+' · '+(snap.people.find(p=>p.id===v.sender)?.name||room.title||'SoraChat')});
        if(!document.hidden&&room&&!room.muted&&v.type==='member'&&v.user!==snap.me.id)
          setBanner({room:room.id,text:t('New group member')+' · '+(snap.people.find(p=>p.id===v.user)?.name||room.title)});
        if(!['signal','typing'].includes(v.type))later();
      };
      ws.onclose=e=>{if(stopped)return;setConnected(false);if(e.code===4001){window.dispatchEvent(new Event('sora-signed-out'));return;}if(document.hidden)return;later();retry=setTimeout(connect,delay);delay=Math.min(8000,delay*2);};
      ws.onerror=()=>ws.close();
    }
    function visible(){if(document.hidden){socket?.close(1000);return;}connect();later();checkSecurity().catch(()=>{});}
    connect();const timer=setInterval(()=>{if(!document.hidden)later();},25000);
    window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);
    return()=>{current.current=false;stopped=true;clearTimeout(update);clearTimeout(retry);clearInterval(timer);socket?.close();window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);};
  },[refresh,checkSecurity]);
  const run=useCallback(async(fn:()=>Promise<unknown>)=>{try{await fn();return true;}catch(e){say(errorText((e as Error).message));return false;}},[say]);
  function view(next:Tab){setTab(next);setOpen(false);setDialog(null);if(next==='calls')api('/calls/read',{}).then(refresh).catch(()=>{});}
  const [quoted,setQuoted]=useState<Message|null>(null);
  useEffect(()=>{
    const waiting=data.rooms.filter(r=>r.last_seq>r.delivered&&r.kind!=='saved');
    if(!waiting.length)return;
    const mark=async()=>{for(let i=0;i<waiting.length;i+=200)await api('/delivered',{rooms:waiting.slice(i,i+200).map(r=>({room:r.id,through:r.last_seq}))});};
    mark().catch(()=>{});
  },[data]);
  useEffect(()=>{if(open)window.dispatchEvent(new Event('sora-room-open'));},[open,active]);
  function openRoom(id:string,quote?:Message,skipLock=false){if(!skipLock){const target=data.rooms.find(r=>r.id===id);if(target?.locked&&!target.unlocked){setDialog({kind:'unlock-chat',id});return;}}setQuoted(quote||null);setActive(id);setOpen(true);setDialog(null);setTab(t=>t==='updates'||t==='channels'?'channels':'chats');}
  const [noticeRoom,setNoticeRoom]=useState(()=>new URLSearchParams(location.search).get('room'));
  useEffect(()=>{
    const receive=(e:MessageEvent)=>{if(e.origin===location.origin&&typeof e.data?.openRoom==='string'){setNoticeRoom(e.data.openRoom);refresh();}};
    navigator.serviceWorker?.addEventListener('message',receive);
    return()=>navigator.serviceWorker?.removeEventListener('message',receive);
  },[refresh]);
  useEffect(()=>{
    if(noticeRoom&&data.rooms.some(r=>r.id===noticeRoom)){
      openRoom(noticeRoom);setNoticeRoom(null);
      const u=new URL(location.href);u.searchParams.delete('room');history.replaceState(history.state,'',u);
    }
  },[noticeRoom,data.rooms]);
  const locale=document.documentElement.lang;
  useEffect(()=>{
    navigator.serviceWorker?.ready.then(reg=>reg.active?.postMessage({language:locale})).catch(()=>{});
  },[locale]);
  useEffect(()=>{
    const n=data.rooms.reduce((sum,r)=>sum+(!r.muted?r.unread:0),0);
    if(n)navigator.setAppBadge?.(n).catch(()=>{});else navigator.clearAppBadge?.().catch(()=>{});
  },[data.rooms]);
  const calls=useCalls(data,say,refresh), room=data.rooms.find(r=>r.id===active);
  const showThread=room&&['chats','archived','channels','updates'].includes(tab);
  useEffect(()=>{const back=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!dialog&&open)setOpen(false);};window.addEventListener('keydown',back);return()=>window.removeEventListener('keydown',back);},[dialog,open]);
  useEffect(()=>{
    if(!open||!isMobile())return;
    history.pushState({soraRoom:true},'','#chat');
    const pop=()=>{setOpen(false);setDialog(null);};
    window.addEventListener('popstate',pop);
    return()=>{window.removeEventListener('popstate',pop);if(history.state?.soraRoom)history.replaceState(null,'',location.pathname+location.search);};
  },[open]);
  const nav=[{id:'chats',l:'Chats',i:MessagesSquare},{id:'calls',l:'Calls',i:Phone},{id:'updates',l:'Status',i:CircleDashed},{id:'channels',l:'Channels',i:Radio},{id:'communities',l:'Communities',i:UsersRound}] as const;
  const unreadTotal=data.rooms.filter(r=>!r.muted).reduce((sum,r)=>sum+r.unread,0);
  const missedCalls=data.callsUnread||0;
  const mobile=[{id:'updates',l:'Updates',i:CircleDashed},{id:'calls',l:'Calls',i:Phone},{id:'communities',l:'Communities',i:UsersRound},{id:'chats',l:'Chats',i:MessagesSquare},{id:'you',l:'You',i:Settings}] as const;
  return <Context.Provider value={{data,tab,active,revision,connected,dialog:setDialog,view,openRoom,refresh,run,say,startCall:calls.start}}>
    <div className={'app'+(open&&showThread?' thread-open':'')}><div className="desktop-title"><Brand/>{!connected&&<span className="connection"><WifiOff size={12}/>{t('Connecting…')}</span>}</div>
    <div className="desk-grid"><nav className="rail" aria-label={t('SoraChat')}>{nav.map(n=><span className="rail-item" key={n.id}><IconButton icon={n.i} label={n.l} className={tab===n.id?'chosen':''} action={()=>view(n.id)}/>{n.id==='chats'&&unreadTotal>0&&<em className="rail-badge">{unreadTotal}</em>}{n.id==='calls'&&missedCalls>0&&<em className="rail-badge">{missedCalls}</em>}</span>)}<hr/><IconButton icon={Archive} label="Archived" className={tab==='archived'?'chosen':''} action={()=>view('archived')}/><div className="rail-end"><IconButton icon={Settings} label="Settings" action={()=>view('you')}/><button className="profile-dot" aria-label={t('You')} onClick={()=>view('you')}><Avatar p={data.me} small/></button></div></nav>
    <Sidebar key={tab}/><main className={'content '+(showThread?'has-thread':'landing')}>{showThread?<Thread key={room.id} room={room} quoted={quoted} back={()=>{if(isMobile()&&history.state?.soraRoom)history.back();else setOpen(false);}}/>:<Empty icon={tab==='calls'?Phone:tab==='communities'?UsersRound:tab==='channels'?Radio:tab==='updates'?CircleDashed:MessageCircle} title={tab==='calls'?'Voice and video calls':tab==='communities'?'Communities':tab==='updates'?'Status':tab==='channels'?'Discover channels':'SoraChat'} description={tab==='communities'?'Bring related groups together in one place.':tab==='updates'?'Status updates disappear after 24 hours.':tab==='chats'?'Choose a chat or start a new conversation.':undefined}>{tab==='calls'&&<button className="primary" onClick={()=>setDialog({kind:'directory',mode:'call'})}>{t('New call')}</button>}</Empty>}</main></div>
    <nav className="mobile-tabs" aria-label={t('SoraChat')} style={{'--active-slot':mobile.findIndex(n=>n.id===tab||n.id==='updates'&&tab==='channels'||n.id==='chats'&&tab==='archived')} as React.CSSProperties}><span className="mobile-glass-indicator" aria-hidden="true"/>{mobile.map(n=><button type="button" className={(tab===n.id||n.id==='updates'&&tab==='channels'||n.id==='chats'&&tab==='archived'?'active':'')} key={n.id} onClick={()=>view(n.id)}>{n.id==='you'?<Avatar p={data.me} small/>:<n.i size={22} strokeWidth={1.8}/>}<span>{t(n.l)}</span>{n.id==='chats'&&unreadTotal>0&&<em className="tab-badge">{unreadTotal>99?'99+':unreadTotal}</em>}{n.id==='calls'&&missedCalls>0&&<em className="tab-badge">{missedCalls>99?'99+':missedCalls}</em>}</button>)}</nav></div>
    {dialog&&<Dialogs key={[dialog.kind,dialog.id,dialog.mode,dialog.message?.id].join('/')} value={dialog}/>}
    {calls.overlay}{banner&&<button type="button" className="sora-notice" role="status" onClick={()=>{if(banner.room)openRoom(banner.room);else setDialog({kind:'security'});setBanner(null);}}>{banner.sender&&data.people.find(p=>p.id===banner.sender)?<Avatar p={data.people.find(p=>p.id===banner.sender)!} small/>:<MessageCircle size={20}/>}<span>{banner.text}</span><X size={17}/></button>}{toast&&<div className="toast" role="status">{toast}<IconButton icon={X} label="Close" action={()=>setToast('')}/></div>}
  </Context.Provider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
if('serviceWorker' in navigator&&window.isSecureContext)window.addEventListener('load',async()=>{
  const hadController=!!navigator.serviceWorker.controller;
  let reloading=false;

  if(hadController){
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(reloading)return;
      reloading=true;
      location.reload();
    },{once:true});
  }

  try{
    const registration=await navigator.serviceWorker.register('/sw.js',{
      updateViaCache:'none'
    });
    await registration.update();
  }catch{}
});

// SORA_VIEWPORT_DEBUG_BEGIN
if(window.matchMedia('(max-width:760px)').matches){
  window.addEventListener('load',()=>{
    const panel=document.createElement('pre');
    panel.id='sora-viewport-debug';

    Object.assign(panel.style,{
      position:'fixed',
      top:'6px',
      left:'6px',
      zIndex:'2147483647',
      margin:'0',
      padding:'7px 8px',
      maxWidth:'94vw',
      background:'rgba(0,0,0,.82)',
      color:'#00ff88',
      font:'11px/1.3 monospace',
      whiteSpace:'pre-wrap',
      pointerEvents:'none',
      borderRadius:'6px'
    });

    const probe=document.createElement('div');

    Object.assign(probe.style,{
      position:'fixed',
      visibility:'hidden',
      pointerEvents:'none',
      paddingTop:'env(safe-area-inset-top)',
      paddingBottom:'env(safe-area-inset-bottom)'
    });

    document.body.appendChild(probe);
    document.body.appendChild(panel);

    const n=(value:number|undefined|null)=>
      typeof value==='number'
        ? Math.round(value*10)/10
        : null;

    const update=()=>{
      const vv=window.visualViewport;

      const app=document.querySelector('.app') as HTMLElement|null;
      const tabs=document.querySelector('.mobile-tabs') as HTMLElement|null;

      const ar=app?.getBoundingClientRect();
      const tr=tabs?.getBoundingClientRect();

      const ac=app?getComputedStyle(app):null;
      const tc=tabs?getComputedStyle(tabs):null;
      const pc=getComputedStyle(probe);

      const safeTop=parseFloat(pc.paddingTop)||0;
      const safeBottom=parseFloat(pc.paddingBottom)||0;

      const vvBottom=vv
        ? vv.offsetTop+vv.height
        : window.innerHeight;

      const standalone=
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & {standalone?:boolean}).standalone===true;

      panel.textContent=[
        'SoraChat VIEWPORT DEBUG',
        '-----------------------',
        `standalone=${standalone}`,
        `keyboardClass=${document.documentElement.classList.contains('sora-keyboard-visible')}`,
        `dpr=${n(window.devicePixelRatio)}`,
        '',
        `screen=${screen.width}x${screen.height}`,
        `avail=${screen.availWidth}x${screen.availHeight}`,
        `inner=${window.innerWidth}x${window.innerHeight}`,
        `docClient=${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`,
        '',
        vv
          ? `vv=${n(vv.width)}x${n(vv.height)} top=${n(vv.offsetTop)} scale=${n(vv.scale)}`
          : 'vv=NONE',
        `vvBottom=${n(vvBottom)}`,
        '',
        `safeTop=${n(safeTop)}`,
        `safeBottom=${n(safeBottom)}`,
        '',
        ar
          ? `app top=${n(ar.top)} bottom=${n(ar.bottom)} h=${n(ar.height)}`
          : 'app=NONE',
        ac
          ? `app position=${ac.position} h=${ac.height} bottom=${ac.bottom}`
          : '',
        '',
        tr
          ? `tabs top=${n(tr.top)} bottom=${n(tr.bottom)} h=${n(tr.height)}`
          : 'tabs=NONE',
        tc
          ? `tabs position=${tc.position} bottom=${tc.bottom}`
          : '',
        tr
          ? `gap->inner=${n(window.innerHeight-tr.bottom)}`
          : '',
        tr
          ? `gap->vv=${n(vvBottom-tr.bottom)}`
          : '',
        tr
          ? `gap->screen=${n(screen.height-tr.bottom)}`
          : '',
        '',
        `--tab-bottom=${ac?.getPropertyValue('--tab-bottom').trim()||'-'}`,
        `--compose-bottom=${ac?.getPropertyValue('--compose-bottom').trim()||'-'}`,
        `--visible-height=${getComputedStyle(document.documentElement).getPropertyValue('--sora-visible-height').trim()||'-'}`,
        `--visible-top=${getComputedStyle(document.documentElement).getPropertyValue('--sora-visible-top').trim()||'-'}`
      ].join('\n');
    };

    update();

    window.addEventListener('resize',update);
    window.addEventListener('orientationchange',update);
    window.visualViewport?.addEventListener('resize',update);
    window.visualViewport?.addEventListener('scroll',update);

    setInterval(update,500);
  },{once:true});
}
// SORA_VIEWPORT_DEBUG_END