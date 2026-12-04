import React,{useEffect,useRef,useState} from 'react';
import {Minus,Plus,X} from 'lucide-react';
import {t} from './lang';

export function AvatarViewer({person,name,close}:{person:string;name:string;close:()=>void}){
  const [scale,setScale]=useState(1);
  const [point,setPoint]=useState({x:0,y:0});
  const drag=useRef<{x:number;y:number;id:number}|null>(null);
  const image=useRef<HTMLImageElement>(null);
  const closeRef=useRef(close);
  closeRef.current=close;
  useEffect(()=>{
    const prior=document.activeElement as HTMLElement|null;
    function onKey(e:KeyboardEvent){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeRef.current();}
      if(e.key==='+'||e.key==='=')setScale(s=>Math.min(5,s+.5));
      if(e.key==='-')setScale(s=>Math.max(1,s-.5));
    }
    window.addEventListener('keydown',onKey,true);
    image.current?.focus();
    return()=>{window.removeEventListener('keydown',onKey,true);prior?.focus?.();};
  },[]);
  function zoom(next:number){setScale(s=>{const value=Math.max(1,Math.min(5,next));if(value===1)setPoint({x:0,y:0});return value;});}
  return <div className="avatar-viewer" role="dialog" aria-modal="true" aria-label={t('Profile photo')} onClick={close}>
    <header><button aria-label={t('Close')} onClick={e=>{e.stopPropagation();close();}}><X size={24}/></button><strong>{name}</strong><button aria-label={t('Zoom')} onClick={e=>{e.stopPropagation();zoom(scale+.5);}}><Plus/></button><button aria-label={t('Zoom')} onClick={e=>{e.stopPropagation();zoom(scale-.5);}}><Minus/></button></header>
    <div className="avatar-full" onClick={close} onWheel={e=>{e.preventDefault();zoom(scale+(e.deltaY>0?-.2:.2));}}>
      <img ref={image} tabIndex={0} src={'/api/avatar/'+encodeURIComponent(person)} alt={name} draggable={false}
        style={{transform:`translate(${point.x}px,${point.y}px) scale(${scale})`}} onClick={e=>e.stopPropagation()}
        onPointerDown={e=>{e.stopPropagation();if(scale<=1)return;drag.current={x:e.clientX-point.x,y:e.clientY-point.y,id:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);}}
        onPointerMove={e=>{if(drag.current?.id===e.pointerId&&scale>1){setPoint({x:e.clientX-drag.current.x,y:e.clientY-drag.current.y});}}}
        onPointerUp={e=>{if(drag.current?.id===e.pointerId)drag.current=null;}}
        onPointerCancel={()=>{drag.current=null;}}/>
    </div>
  </div>;
}
