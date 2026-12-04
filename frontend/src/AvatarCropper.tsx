import React,{useEffect,useRef,useState} from 'react';
import {Check,RotateCcw,X} from 'lucide-react';
import {t} from './lang';

type Photo={name:string;type:string;data:string};
export function AvatarCropper({file,onSave,onClose}:{file:File;onSave:(p:Photo)=>void;onClose:()=>void}){
  const canvas=useRef<HTMLCanvasElement>(null),image=useRef<HTMLImageElement|null>(null),points=useRef(new Map<number,{x:number;y:number}>()),last=useRef<{x:number;y:number;distance:number}|null>(null);
  const [zoom,setZoom]=useState(1),[offset,setOffset]=useState({x:0,y:0}),[rotation,setRotation]=useState(0);
  const size=512;
  useEffect(()=>{let alive=true;const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{if(alive){image.current=img;setZoom(1);setOffset({x:0,y:0});}};img.src=url;return()=>{alive=false;URL.revokeObjectURL(url);};},[file]);
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d');const img=image.current;if(!ctx||!img)return;
    ctx.clearRect(0,0,size,size);ctx.save();ctx.translate(size/2+offset.x,size/2+offset.y);ctx.rotate(rotation*Math.PI/180);
    const base=size/Math.min(img.naturalWidth,img.naturalHeight)*zoom;
    const turn=rotation%180!==0,w=(turn?img.naturalHeight:img.naturalWidth)*base,h=(turn?img.naturalWidth:img.naturalHeight)*base;
    // Never expose transparent canvas corners when the source image is moved.
    ctx.translate(Math.max(-(w-size)/2,Math.min((w-size)/2,offset.x))-offset.x,Math.max(-(h-size)/2,Math.min((h-size)/2,offset.y))-offset.y);
    ctx.drawImage(img,-img.naturalWidth*base/2,-img.naturalHeight*base/2,img.naturalWidth*base,img.naturalHeight*base);ctx.restore();
  },[zoom,offset,rotation,image.current]);
  function onPointerDown(e:React.PointerEvent){e.currentTarget.setPointerCapture(e.pointerId);points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});last.current=null;}
  function onPointerMove(e:React.PointerEvent){if(!points.current.has(e.pointerId))return;const old=points.current.get(e.pointerId)!;points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const ps=[...points.current.values()];if(ps.length===1){const rect=canvas.current!.getBoundingClientRect(),factor=size/rect.width;setOffset(v=>({x:Math.max(-size,Math.min(size,v.x+(e.clientX-old.x)*factor)),y:Math.max(-size,Math.min(size,v.y+(e.clientY-old.y)*factor))}));}
    else if(ps.length>=2){const dist=Math.hypot(ps[0].x-ps[1].x,ps[0].y-ps[1].y);if(last.current?.distance)setZoom(z=>Math.max(1,Math.min(4,z*dist/last.current!.distance)));last.current={x:0,y:0,distance:dist};}
  }
  function stop(e:React.PointerEvent){points.current.delete(e.pointerId);last.current=null;}
  function save(){const src=canvas.current;if(!src)return;const out=document.createElement('canvas');out.width=512;out.height=512;const cx=out.getContext('2d')!;cx.drawImage(src,0,0,512,512);onSave({name:'avatar.jpg',type:'image/jpeg',data:out.toDataURL('image/jpeg',0.82).split(',')[1]});}
  return <div className="crop-veil" role="dialog" aria-modal="true" aria-label={t('Adjust profile photo')}>
    <div className="crop-card"><header><button aria-label={t('Cancel')} onClick={onClose}><X/></button><strong>{t('Adjust profile photo')}</strong><button onClick={save}><Check/></button></header><div className="crop-stage"><canvas ref={canvas} width={size} height={size} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stop} onPointerCancel={stop}/><span className="crop-circle"/></div>
      <label>{t('Zoom')}<input type="range" min="1" max="4" step="0.01" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label><div className="crop-actions"><button onClick={()=>{setOffset({x:0,y:0});setZoom(1);setRotation(0);}}><RotateCcw size={17}/>{t('Reset')}</button><button onClick={()=>setRotation(r=>(r+90)%360)}>{t('Rotate')}</button><button className="primary" onClick={save}>{t('Save')}</button></div></div>
  </div>;
}
