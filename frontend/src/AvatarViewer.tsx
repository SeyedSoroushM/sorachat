import React,{useState} from 'react';
import {Minus,Plus,X} from 'lucide-react';
import {t} from './lang';
export function AvatarViewer({person,name,close}:{person:string;name:string;close:()=>void}){
  const [scale,setScale]=useState(1),[point,setPoint]=useState({x:0,y:0}),[start,setStart]=useState<{x:number;y:number}|null>(null);
  return <div className="avatar-viewer" role="dialog" aria-modal="true" aria-label={t('Profile photo')} onClick={close}>
    <header onClick={e=>e.stopPropagation()}><button onClick={close}><X size={24}/></button><strong>{name}</strong><button onClick={()=>setScale(s=>Math.min(5,s+.5))}><Plus/></button><button onClick={()=>setScale(s=>Math.max(1,s-.5))}><Minus/></button></header>
    <div className="avatar-full" onClick={e=>e.stopPropagation()} onWheel={e=>{setScale(s=>Math.max(1,Math.min(5,s+(e.deltaY>0?-.2:.2))));}}><img src={'/api/avatar/'+encodeURIComponent(person)} alt={name} draggable={false} style={{transform:`translate(${point.x}px,${point.y}px) scale(${scale})`}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setStart({x:e.clientX-point.x,y:e.clientY-point.y});}} onPointerMove={e=>{if(start&&scale>1)setPoint({x:e.clientX-start.x,y:e.clientY-start.y});}} onPointerUp={()=>setStart(null)} onPointerCancel={()=>setStart(null)}/></div>
  </div>;
}
