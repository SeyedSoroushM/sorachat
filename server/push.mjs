import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto';
import {createECDH} from 'node:crypto';
import {encodePush} from './push-content.mjs';
import { read,write } from './store.mjs';
import { problem } from './auth.mjs';
let privateKey, publicKey='';
const subject=process.env.SORA_PUSH_SUBJECT||process.env.VAPID_SUBJECT||'https://chat.soravira.ir';
export async function initializePush() {
  if(!/^(mailto:|https:\/\/)/.test(subject)) throw Error('Invalid SORA_PUSH_SUBJECT');
  if(process.env.VAPID_PUBLIC_KEY || process.env.VAPID_PRIVATE_KEY){
    const curve=createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from(process.env.VAPID_PRIVATE_KEY||'','base64url'));
    const pub=curve.getPublicKey();
    if(pub.toString('base64url')!==process.env.VAPID_PUBLIC_KEY)throw Error('VAPID key pair mismatch');
    privateKey=createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url'),d:process.env.VAPID_PRIVATE_KEY}});
    publicKey=process.env.VAPID_PUBLIC_KEY;return publicKey;
  }
  const pair=await write(async db=>{
    const existing=await db.one("SELECT v FROM meta WHERE k='vapid'");
    if(existing)return JSON.parse(existing.v);
    const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    const pub=publicKey.export({format:'jwk'});
    const keys={secret:privateKey.export({format:'jwk'}),public:Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]).toString('base64url')};
    await db.run("INSERT INTO meta(k,v) VALUES('vapid',?) ON CONFLICT(k) DO NOTHING",JSON.stringify(keys));
    return JSON.parse((await db.one("SELECT v FROM meta WHERE k='vapid'")).v);
  });
  privateKey=createPrivateKey({key:pair.secret,format:'jwk'});publicKey=pair.public;return publicKey;
}
export function pushEndpoint(value) {
  let url;try{url=new URL(value);}catch{problem(400,'invalid');}
  const allow=['fcm.googleapis.com','push.apple.com','push.services.mozilla.com','notify.windows.com','push.microsoft.com'];
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||url.href.length>3000||!allow.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))problem(400,'invalid');
  return url.href;
}
async function send(row,event) {
  const {endpoint}=row;
  const header=Buffer.from(JSON.stringify({typ:'JWT',alg:'ES256'})).toString('base64url');
  const claims=Buffer.from(JSON.stringify({aud:new URL(endpoint).origin,sub:subject,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
  const unsigned=header+'.'+claims;
  const signature=sign('sha256',Buffer.from(unsigned),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  const body=row.p256dh?encodePush(Buffer.from(JSON.stringify(event)),row):undefined;
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),body,headers:{
    TTL:event.type==='call'?'45':'300',Urgency:'high',Authorization:'vapid t='+unsigned+'.'+signature+', k='+publicKey,
    ...(body?{'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream'}:{'Content-Length':'0'})
  }});
  if([404,410].includes(response.status))await write(db=>db.run('DELETE FROM subscriptions WHERE endpoint=? AND session_token=?',endpoint,row.session_token));
  return response.ok;
}
const selection='SELECT p.endpoint,p.session_token,k.p256dh,k.auth FROM subscriptions p LEFT JOIN push_keys k ON k.endpoint=p.endpoint ';
// Only subscribers who are current room members receive these encrypted previews.
// A message's MIME is classified on the server: never send base64 attachments to push.
async function messagePreview(room,messageId,sender){
  if(!messageId)return null;
  const row=await read(db=>db.one(`SELECT p.name AS sender_name,p.avatar_version AS avatar_version,r.title AS room_title,r.kind AS room_kind,
    m.body AS message_body,f.mime AS mime,f.id AS file_id
    FROM messages m JOIN people p ON p.id=m.sender
    JOIN rooms r ON r.id=m.room LEFT JOIN files f ON f.id=m.file_id
    WHERE m.id=? AND m.room=? AND m.sender=?`,messageId,room,sender));
  if(!row)return null;
  const kind=row.mime?.startsWith('image/')?'photo':row.mime?.startsWith('video/')?'video':
    row.mime?.startsWith('audio/')?'audio':row.mime?'document':'text';
  const preview=String(row.message_body||'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,180);
  const title=String(row.sender_name||'SoraChat').slice(0,80)+(row.room_kind==='group'?' · '+String(row.room_title||'Group').slice(0,60):'');
  return {title,kind,preview,
    ...(row.avatar_version?{senderAvatar:sender}:{}),
    ...(kind==='photo'&&row.file_id?{photoId:row.file_id}:{})};
}

export async function testPush(person,token,endpoint){
  const row=await read(db=>db.one(selection+'WHERE p.person=? AND p.session_token=? AND p.endpoint=?',person,token,endpoint));
  if(!row)problem(404,'missing');
  const accepted=await send(row,{type:'test'}).catch(()=>false);
  if(!accepted)problem(502,'pushFailed');
}
export async function pushSecurity(person,newToken){
  if(!publicKey)return;
  const subscribers=await read(db=>db.all(selection+'JOIN sessions s ON s.token=p.session_token WHERE p.person=? AND p.session_token<>? AND s.expires>?',person,newToken,Date.now()));
  await Promise.allSettled(subscribers.map(row=>send(row,{type:'security'})));
}
export async function pushRoom(room,except,type='message',messageId='') {
  if(!publicKey)return;
  const subscribers=await read(db=>db.all(selection+'JOIN members m ON m.person=p.person JOIN sessions s ON s.token=p.session_token WHERE m.room=? AND m.person<>? AND m.muted=0 AND s.expires>?',room,except,Date.now()));
  if(!subscribers.length)return;
  const preview=type==='message'?await messagePreview(room,messageId,except):null;
  const event={type,room,...(preview?{message:messageId,...preview}:{})};
  const results=await Promise.allSettled(subscribers.map(row=>send(row,event)));
  const failures=results.filter(r=>r.status==='rejected'||!r.value).length;
  if(failures)console.warn('Unaccepted push deliveries:',failures);
}
