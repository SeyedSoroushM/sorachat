import {api} from './api';
import type {Call} from './model';
export type PeerSignal={type:'offer'|'answer'|'ice';description?:RTCSessionDescriptionInit;candidate?:RTCIceCandidateInit};
export function checkCallSupport(){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('mediaAccess');
  if(typeof RTCPeerConnection!=='function')throw Error('mediaUnsupported');
}
export class RoomMedia {
  local:MediaStream|null=null;remotes=new Map<string,MediaStream>();
  private peers=new Map<string,RTCPeerConnection>();
  private queues=new Map<string,RTCIceCandidateInit[]>();
  private pending:Promise<void>=Promise.resolve();private stopped=false;
  constructor(private me:string,private call:Call,private servers:RTCIceServer[],private changed:()=>void,private onError:(e:string)=>void){}
  async open(){
    checkCallSupport();
    let stream:MediaStream;
    try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:this.call.video?{width:{ideal:640},height:{ideal:480},facingMode:'user'}:false});}catch{throw Error('mediaAccess');}
    if(this.stopped){stream.getTracks().forEach(x=>x.stop());throw Error('callEnded');}
    this.local=stream;this.changed();
    const res=await api('/calls/'+this.call.id+'/join',{});this.members(res.call.joined);return res.call as Call;
  }
  private async send(id:string,signal:PeerSignal){if(!this.stopped)await api('/calls/'+this.call.id+'/signal',{to:id,signal});}
  private peer(id:string){
    let peer=this.peers.get(id);if(peer)return peer;
    const pc=new RTCPeerConnection({iceServers:this.servers});this.peers.set(id,pc);
    this.local?.getTracks().forEach(track=>pc.addTrack(track,this.local!));
    pc.ontrack=({streams,track})=>{this.remotes.set(id,streams[0]||new MediaStream([track]));this.changed();};
    pc.onicecandidate=({candidate})=>{if(candidate)this.send(id,{type:'ice',candidate:candidate.toJSON()}).catch(()=>{});};
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')this.onError('mediaLink');this.changed();};return pc;
  }
  members(ids:string[]){
    if(!this.local||this.stopped)return;
    for(const [id,pc] of this.peers)if(!ids.includes(id)){pc.close();this.peers.delete(id);this.remotes.delete(id);this.queues.delete(id);this.changed();}
    for(const id of ids)if(id!==this.me&&!this.peers.has(id)){
      const pc=this.peer(id);if(this.me<id)this.offer(pc,id).catch(()=>{if(!this.stopped)this.onError('mediaLink');});
    }
  }
  private async offer(pc:RTCPeerConnection,id:string){await pc.setLocalDescription(await pc.createOffer());await this.send(id,{type:'offer',description:pc.localDescription!.toJSON()});}
  signal(id:string,s:PeerSignal){
    this.pending=this.pending.then(async()=>{
      if(!this.local||this.stopped)return;const pc=this.peer(id);
      if(s.type==='ice'){
        if(!s.candidate)return;
        if(pc.remoteDescription)await pc.addIceCandidate(s.candidate);else this.queues.set(id,[...(this.queues.get(id)||[]),s.candidate]);return;
      }
      if(!s.description)return;await pc.setRemoteDescription(s.description);
      for(const c of this.queues.get(id)||[])await pc.addIceCandidate(c);this.queues.delete(id);
      if(s.type==='offer'){await pc.setLocalDescription(await pc.createAnswer());await this.send(id,{type:'answer',description:pc.localDescription!.toJSON()});}
    }).catch(()=>{if(!this.stopped)this.onError('mediaLink');});
  }
  toggle(kind:'audio'|'video',enabled:boolean){this.local?.getTracks().filter(t=>t.kind===kind).forEach(t=>t.enabled=enabled);this.changed();}
  close(){this.stopped=true;this.local?.getTracks().forEach(t=>t.stop());for(const pc of this.peers.values())pc.close();this.local=null;this.peers.clear();this.remotes.clear();this.queues.clear();}
}
