import { randomUUID } from 'node:crypto';
import { read, write, audience, notify, everyone } from './store.mjs';
import { problem, textField } from './auth.mjs';
export const attachmentLimit = Number(process.env.SORA_UPLOAD_MB || (process.env.NETLIFY==='true' ? 3 : 10)) * 1024*1024;
const now = () => Date.now();
const want = n => !n && problem(404,'missing');
const marks = items => items.map(()=>'?').join(',');
export async function membership(db,room,user) {
  const match=await db.one('SELECT r.*,m.last_read,m.muted,m.locked FROM rooms r JOIN members m ON r.id=m.room WHERE r.id=? AND m.person=?',room,user);
  want(match); return match;
}
async function canPost(db,room,user) {
  const r=await membership(db,room,user);
  if(r.kind==='direct'&&await db.one('SELECT 1 FROM blocks b JOIN members m ON m.room=? AND m.person<>? WHERE (b.person=? AND b.target=m.person) OR (b.person=m.person AND b.target=?) LIMIT 1',room,user,user,user))problem(403,'notAllowed');
  if(r.kind==='channel'&&r.owner!==user) problem(403,'notAllowed');
  return r;
}
export async function createRoom(user,body) {
  const type=body.kind;
  if(!['direct','group','channel'].includes(type)) problem(400,'invalid');
  const members=[...new Set([user,...(Array.isArray(body.members)?body.members:[])])];
  if(members.length>150||members.some(x=>typeof x!=='string')) problem(400,'invalid');
  if(type==='direct'&&members.length!==2 || type==='group'&&members.length<2 || type==='channel'&&members.length!==1) problem(400,'invalidMembers');
  const title=type==='direct'?'':textField(body.title,80);
  const pair=type==='direct'?members.slice().sort().join(':'):null;
  return write(async db=>{
    const valid=await db.all('SELECT id FROM people WHERE enabled=1 AND id IN ('+marks(members)+')',...members);
    if(valid.length!==members.length) problem(400,'invalidMembers');
    const id=randomUUID();
    await db.run('INSERT INTO rooms(id,kind,title,owner,pair_key,created) VALUES(?,?,?,?,?,?) ON CONFLICT(pair_key) DO NOTHING',id,type,title,user,pair,now());
    const actual=pair?(await db.one('SELECT id FROM rooms WHERE pair_key=?',pair)).id:id;
    for(const m of members){await db.run('INSERT INTO members(room,person) VALUES(?,?) ON CONFLICT(room,person) DO NOTHING',actual,m);
      if(m===user)await db.run('UPDATE members SET hidden=0 WHERE room=? AND person=?',actual,m);}
    await notify(db,type==='channel'?await everyone(db):members);
    return {id:actual};
  });
}
export async function updateRoom(user,id,body) {
  return write(async db=>{
    const r=await membership(db,id,user);
    let joined=null;
    const allowed=['favorite','archived','pinned','muted'];
    if(body.key==='clear'||body.key==='delete-chat'){
      await db.run('INSERT INTO hidden_messages(msg,person) SELECT id,? FROM messages WHERE room=? ON CONFLICT(msg,person) DO NOTHING',user,id);
      await db.run('DELETE FROM stars WHERE person=? AND msg IN (SELECT id FROM messages WHERE room=?)',user,id);
      const most=await db.one('SELECT MAX(seq) AS n FROM messages WHERE room=?',id);
      await db.run('UPDATE members SET last_read=?,hidden=? WHERE room=? AND person=?',most?.n||0,Number(body.key==='delete-chat'),id,user);
      await notify(db,[user]);return;
    }
    if(body.key==='block'&&r.kind==='direct'&&typeof body.value==='boolean'){
      const peer=await db.one('SELECT person FROM members WHERE room=? AND person<>?',id,user);if(!peer)problem(404,'missing');
      if(body.value)await db.run('INSERT INTO blocks(person,target) VALUES(?,?) ON CONFLICT(person,target) DO NOTHING',user,peer.person);
      else await db.run('DELETE FROM blocks WHERE person=? AND target=?',user,peer.person);
      await notify(db,[user]);return;
    }
    if(body.key==='unread'){
      const target=await db.one('SELECT MAX(seq) AS seq FROM messages WHERE room=? AND sender<>? AND deleted=0',id,user);
      if(target?.seq){const n=target.seq-1;await db.run('UPDATE members SET last_read=CASE WHEN last_read>? THEN ? ELSE last_read END WHERE room=? AND person=?',n,n,id,user);}
      await notify(db,[user]);return;
    }
    if(allowed.includes(body.key)&&typeof body.value==='boolean'){
      await db.run('UPDATE members SET '+body.key+'=? WHERE person=? AND room=?',Number(body.value),user,id);
      await notify(db,[user]); return;
    }
    if(r.kind==='group' && ['leave','remove'].includes(body.key)){
      const members=await audience(db,id);
      const departing=body.key==='leave'?user:body.value;
      if(body.key==='remove' && (user!==r.owner || departing===user))problem(403,'notAllowed');
      if(!members.includes(departing))problem(404,'missing');
      await db.run('DELETE FROM members WHERE room=? AND person=?',id,departing);
      await db.run('DELETE FROM deliveries WHERE room=? AND person=?',id,departing);
      await db.run('DELETE FROM list_rooms WHERE room=? AND list_id IN (SELECT id FROM lists WHERE person=?)',id,departing);
      const next=members.filter(m=>m!==departing).sort()[0];
      if(r.owner===departing && next)await db.run('UPDATE rooms SET owner=? WHERE id=?',next,id);
      // A member leaving a live mesh must also lose access to its media.
      const ended=await db.all('UPDATE calls SET ended=1 WHERE room=? AND ended=0 RETURNING id',id);
      for(const call of ended)await notify(db,members,{type:'call-ended',id:call.id});
      await notify(db,members);return;
    }
    if(!['group','channel'].includes(r.kind)||r.owner!==user) problem(403,'notAllowed');
    if(body.key==='title') await db.run('UPDATE rooms SET title=? WHERE id=?',textField(body.value,80),id);
    else if(body.key==='add'&&r.kind==='group') {
      if((await audience(db,id)).length>=150) problem(400,'invalidMembers');
      want(await db.one('SELECT id FROM people WHERE id=? AND enabled=1',body.value));
      const existing=await db.one('SELECT person FROM members WHERE room=? AND person=?',id,body.value);
      if(!existing){
        joined=body.value;
        await db.run('INSERT INTO members(room,person) VALUES(?,?)',id,body.value);
        const eventId=randomUUID();
        await db.run("INSERT INTO messages(id,room,sender,client,body,file_id,reply,forwarded,created,system) VALUES(?,?,?,?, '',NULL,NULL,0,?,1)",
          eventId,id,body.value,'member:'+eventId,Date.now());
        await notify(db,await audience(db,id),{type:'member',room:id,user:body.value,id:eventId});
      }
    } else problem(400,'invalid');
    await notify(db,await audience(db,id));
    return {joined};
  });
}
export async function follow(user,id,followed) {
  await write(async db=>{
    const r=await db.one("SELECT owner FROM rooms WHERE id=? AND kind='channel'",id);want(r);
    if(!followed&&r.owner===user) problem(400,'owner');
    if(followed) await db.run('INSERT INTO members(room,person) VALUES(?,?) ON CONFLICT(room,person) DO NOTHING',id,user);
    else await db.run('DELETE FROM members WHERE room=? AND person=?',id,user);
    await notify(db,await everyone(db));
  });
}
export function binaryFile(value, limit=attachmentLimit) {
  const name=textField(value?.name,180).replace(/[\\/\u0000-\u001f]/g,'_');
  const encoded=value.data;
  if(typeof encoded!=='string'||!encoded||encoded.length>4*Math.ceil(limit/3)||!/^(?:[A-Za-z0-9+/]+={0,2})$/.test(encoded)) problem(400,'fileSize');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>limit||bytes.toString('base64')!==encoded) problem(400,'fileSize');
  let mime=String(value.type||'application/octet-stream').split(';')[0];
  const hex=bytes.subarray(0,12).toString('hex'), header=bytes.subarray(0,12).toString('latin1');
  if(mime.startsWith('image/')) {
    if(hex.startsWith('89504e470d0a1a0a')) mime='image/png';
    else if(hex.startsWith('ffd8ff')) mime='image/jpeg';
    else if(header.startsWith('GIF87a')||header.startsWith('GIF89a')) mime='image/gif';
    else if(header.startsWith('RIFF')&&header.endsWith('WEBP')) mime='image/webp';
    else problem(400,'fileType');
  } else if(!['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','video/mp4','video/webm','application/pdf','text/plain'].includes(mime)) mime='application/octet-stream';
  return {name,mime,encoded,size:bytes.length};
}
export function picture(value) {
  if(!value) return '';
  const file=binaryFile(value,350*1024);
  if(!['image/png','image/jpeg','image/webp'].includes(file.mime)) problem(400,'fileType');
  return 'data:'+file.mime+';base64,'+file.encoded;
}
async function insertMessage(db,user,room,client,body,file,reply,forwarded) {
  const id=randomUUID();
  await db.run('INSERT INTO messages(id,room,sender,client,body,file_id,reply,forwarded,created) VALUES(?,?,?,?,?,?,?,?,?)',id,room,user,client,body,file,reply,Number(forwarded),now());
  let kind='text';
  if(file){
    const stored=await db.one('SELECT mime FROM files WHERE id=?',file), mime=String(stored?.mime||'');
    kind=mime.startsWith('image/')?'photo':mime.startsWith('video/')?'video':mime.startsWith('audio/')?'audio':'document';
  }
  const preview=String(body||'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,180);
  await notify(db,await audience(db,room),{type:'message',room,id,sender:user,kind,preview});
  return {id,created:true};
}
export async function sendMessage(user,b) {
  const client=textField(b.client,100), body=textField(b.body??'',8000,true);
  const file=b.file?binaryFile(b.file):null;
  if(!body&&!file&&!b.forward) problem(400,'empty');
  return write(async db=>{
    await canPost(db,b.room,user);
    const prev=await db.one('SELECT id,room FROM messages WHERE sender=? AND client=?',user,client);
    if(prev){if(prev.room!==b.room) problem(409,'retry'); return {id:prev.id,created:false};}
    if(b.reply) want(await db.one('SELECT id FROM messages WHERE id=? AND room=? AND deleted=0',b.reply,b.room));
    if(b.forward){
      const src=await db.one('SELECT m.* FROM messages m JOIN members u ON u.room=m.room WHERE m.id=? AND u.person=? AND m.deleted=0 AND NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=m.id AND h.person=u.person)',b.forward,user);want(src);
      return insertMessage(db,user,b.room,client,src.body,src.file_id,null,true);
    }
    await db.run('UPDATE members SET hidden=0 WHERE room=?',b.room);
    let fileId=null;
    if(file){fileId=randomUUID();await db.run('INSERT INTO files(id,name,mime,size,encoded) VALUES(?,?,?,?,?)',fileId,file.name,file.mime,file.size,file.encoded);}
    return insertMessage(db,user,b.room,client,body,fileId,b.reply||null,false);
  });
}
const fileCols='f.id AS fid,f.name AS fname,f.mime AS fmime,f.size AS fsize';
export async function messages(user,room,options={},token='') {
  return read(async db=>{
    const clauses=['u.person=?','NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=m.id AND h.person=u.person)'];const args=[user];
    if(room){const member=await membership(db,room,user);if(member.locked&&!await db.one('SELECT room FROM room_unlocks WHERE person=? AND room=? AND session_token=? AND expires>?',user,room,token,Date.now()))problem(423,'locked');clauses.push('m.room=?');args.push(room);}
    else if(!options.starred) problem(400,'invalid');
    if(!room){clauses.push('(u.locked=0 OR EXISTS(SELECT 1 FROM room_unlocks ru WHERE ru.person=u.person AND ru.room=m.room AND ru.session_token=? AND ru.expires>?))');args.push(token,Date.now());}
    if(options.before){clauses.push('m.seq<?');args.push(Number(options.before)||0);}
    if(options.search){clauses.push('LOWER(m.body) LIKE ?');args.push('%'+String(options.search).toLowerCase().slice(0,200)+'%');}
    if(options.starred){clauses.push('EXISTS(SELECT 1 FROM stars s WHERE s.msg=m.id AND s.person=?)');args.push(user);}
    if(options.gallery==='media')clauses.push("(f.mime LIKE 'image/%' OR f.mime LIKE 'video/%' OR f.mime LIKE 'audio/%')");
    if(options.gallery==='docs')clauses.push("(f.mime IS NOT NULL AND f.mime NOT LIKE 'image/%' AND f.mime NOT LIKE 'video/%' AND f.mime NOT LIKE 'audio/%')");
    if(options.gallery==='links')clauses.push("(LOWER(m.body) LIKE '%https://%' OR LOWER(m.body) LIKE '%http://%')");
    const rows=await db.all(`SELECT m.*, ${fileCols}, q.body AS quote_body,q.sender AS quote_sender,q.deleted AS quote_deleted, q.file_id AS quote_file,
      CASE WHEN s.msg IS NULL THEN 0 ELSE 1 END AS starred
      FROM messages m JOIN members u ON u.room=m.room LEFT JOIN files f ON f.id=m.file_id
      LEFT JOIN messages q ON q.id=m.reply AND q.room=m.room
      LEFT JOIN stars s ON s.msg=m.id AND s.person=u.person
      WHERE ${clauses.join(' AND ')} ORDER BY m.seq DESC LIMIT 61`,...args);
    const more=rows.length>60;if(more)rows.pop();
    const ids=rows.map(x=>x.id), rooms=[...new Set(rows.map(x=>x.room))];
    const rx=ids.length?await db.all('SELECT msg,person,emoji FROM reactions WHERE msg IN ('+marks(ids)+')',...ids):[];
    const members=rooms.length?await db.all('SELECT u.room,u.person,u.last_read,COALESCE(d.through_seq,0) AS delivered FROM members u LEFT JOIN deliveries d ON d.room=u.room AND d.person=u.person WHERE u.room IN ('+marks(rooms)+')',...rooms):[];
    return {more,items:rows.reverse().map(m=>({id:m.id,seq:m.seq,room:m.room,sender:m.sender,body:m.body,created:m.created,system:!!m.system,deleted:!!m.deleted,edited:!!m.edited,forwarded:!!m.forwarded,starred:!!m.starred,
      file:m.fid?{id:m.fid,name:m.fname,type:m.fmime,size:m.fsize}:null,
      quote:m.reply?{sender:m.quote_sender,body:m.quote_body,deleted:!!m.quote_deleted,file:!!m.quote_file}:null,
      deliveredTo:members.filter(u=>u.room===m.room&&(u.person===m.sender||Math.max(u.delivered,u.last_read)>=m.seq)).map(u=>u.person),
      readBy:members.filter(u=>u.room===m.room&&(u.person===m.sender||u.last_read>=m.seq)).map(u=>u.person),
      reactions:rx.filter(x=>x.msg===m.id).map(x=>({person:x.person,emoji:x.emoji}))}))};
  });
}
export const emojis=['👍','❤️','😂','😮','😢','🙏','🎉','🔥','👏','💚'];
export async function actMessage(user,id,b) {
  await write(async db=>{
    const m=await db.one('SELECT m.* FROM messages m JOIN members u ON m.room=u.room WHERE m.id=? AND u.person=?',id,user);want(m);
    if(m.system)problem(403,'notAllowed');
    if(b.action==='hide'){
      await db.run('INSERT INTO hidden_messages(msg,person) VALUES(?,?) ON CONFLICT(msg,person) DO NOTHING',id,user);
      await db.run('DELETE FROM stars WHERE msg=? AND person=?',id,user);
      await notify(db,[user],{type:'sync',room:m.room});return;
    }
    if(await db.one('SELECT msg FROM hidden_messages WHERE msg=? AND person=?',id,user))problem(404,'missing');
    if(m.deleted)problem(409,'missing');
    if(b.action==='star') {
      if(b.value) await db.run('INSERT INTO stars(msg,person) VALUES(?,?) ON CONFLICT(msg,person) DO NOTHING',id,user);
      else await db.run('DELETE FROM stars WHERE msg=? AND person=?',id,user);
      await notify(db,[user]);return;
    }
    if(b.action==='react'){
      if(!emojis.includes(b.value)&&b.value!=='') problem(400,'invalid');
      if(!b.value)await db.run('DELETE FROM reactions WHERE msg=? AND person=?',id,user);
      else await db.run('INSERT INTO reactions(msg,person,emoji) VALUES(?,?,?) ON CONFLICT(msg,person) DO UPDATE SET emoji=excluded.emoji',id,user,b.value);
    } else {
      if(m.sender!==user)problem(403,'notAllowed');
      if(b.action==='edit')await db.run('UPDATE messages SET body=?,edited=1 WHERE id=?',textField(b.value,8000),id);
      else if(b.action==='delete'){
        await db.run("UPDATE messages SET body='',file_id=NULL,reply=NULL,deleted=1 WHERE id=?",id);
        await db.run('DELETE FROM reactions WHERE msg=?',id);await db.run('DELETE FROM stars WHERE msg=?',id);
        if(m.file_id)await db.run('DELETE FROM files WHERE id=? AND NOT EXISTS(SELECT 1 FROM messages WHERE file_id=?)',m.file_id,m.file_id);
      }else problem(400,'invalid');
    }
    await notify(db,await audience(db,m.room),{type:'sync',room:m.room});
  });
}
export async function delivered(user,items) {
  if(!Array.isArray(items)||items.length>200)problem(400,'invalid');
  await write(async db=>{
    for(const entry of items){
      if(!Number.isSafeInteger(entry?.through)||typeof entry.room!=='string')problem(400,'invalid');
      const room=await db.one('SELECT u.room FROM members u JOIN messages m ON m.room=u.room WHERE u.person=? AND u.room=? AND m.seq=?',user,entry.room,entry.through);
      if(!room)continue;
      const moved=await db.one('INSERT INTO deliveries(room,person,through_seq) VALUES(?,?,?) ON CONFLICT(room,person) DO UPDATE SET through_seq=excluded.through_seq WHERE deliveries.through_seq<excluded.through_seq RETURNING room',entry.room,user,entry.through);
      if(moved)await notify(db,(await audience(db,entry.room)).filter(x=>x!==user),{type:'sync',room:entry.room});
    }
  });
}
export async function markRead(user,id,through) {
  await write(async db=>{
    const r=await membership(db,id,user);
    const last=await db.one('SELECT MAX(seq) AS n FROM messages WHERE room=? AND seq<=?',id,Number(through)||0);
    if((last.n||0)>r.last_read){
      await db.run('UPDATE members SET last_read=? WHERE room=? AND person=? AND last_read<?',last.n,id,user,last.n);
      await notify(db,await audience(db,id),{type:'sync',room:id});
    }
  });
}
export async function getFile(user,id,token='') {
  return read(async db=>{
    const f=await db.one('SELECT f.* FROM files f WHERE f.id=? AND EXISTS(SELECT 1 FROM messages m JOIN members u ON u.room=m.room WHERE m.file_id=f.id AND u.person=? AND (u.locked=0 OR EXISTS(SELECT 1 FROM room_unlocks ru WHERE ru.person=u.person AND ru.room=m.room AND ru.session_token=? AND ru.expires>?)) AND NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=m.id AND h.person=u.person))',id,user,token,Date.now());want(f);return f;
  });
}

// Workspace-wide search is scoped by membership, never by a client-provided user ID.
export async function searchWorkspace(user,query,kind='all',before=0,token=''){
  const q=String(query||'').trim().slice(0,160).toLocaleLowerCase();
  const allowed=['all','photos','videos','gifs','links','documents'];
  if(!allowed.includes(kind))problem(400,'invalid');
  if(!q && kind==='all')return {items:[],more:false};
  return read(async db=>{
    const clauses=['u.person=?','m.deleted=0','m.system=0',
      '(u.locked=0 OR EXISTS(SELECT 1 FROM room_unlocks ru WHERE ru.person=u.person AND ru.room=m.room AND ru.session_token=? AND ru.expires>?))',
      'NOT EXISTS(SELECT 1 FROM hidden_messages h WHERE h.msg=m.id AND h.person=u.person)'];
    const args=[user,token,Date.now()];
    if(q){clauses.push("(LOWER(m.body) LIKE ? OR LOWER(COALESCE(f.name,'')) LIKE ?)");args.push('%'+q+'%','%'+q+'%');}
    if(kind==='photos')clauses.push("f.mime LIKE 'image/%' AND f.mime<>'image/gif'");
    if(kind==='gifs')clauses.push("f.mime='image/gif'");
    if(kind==='videos')clauses.push("f.mime LIKE 'video/%'");
    if(kind==='documents')clauses.push("f.mime IS NOT NULL AND f.mime NOT LIKE 'image/%' AND f.mime NOT LIKE 'video/%' AND f.mime NOT LIKE 'audio/%'");
    if(kind==='links')clauses.push("(m.body LIKE '%https://%' OR m.body LIKE '%http://%')");
    const cursor=Number(before);
    if(Number.isSafeInteger(cursor)&&cursor>0){clauses.push('m.seq<?');args.push(cursor);}
    const rows=await db.all(`SELECT m.id,m.seq,m.room,m.sender,m.body,m.created,f.id AS file_id,f.name AS file_name,f.mime AS file_mime,f.size AS file_size
      FROM messages m JOIN members u ON u.room=m.room LEFT JOIN files f ON f.id=m.file_id
      WHERE ${clauses.join(' AND ')} ORDER BY m.seq DESC LIMIT 41`,...args);
    return {more:rows.length>40,items:rows.slice(0,40).map(x=>({id:x.id,seq:x.seq,room:x.room,sender:x.sender,body:x.body,created:x.created,
      file:x.file_id?{id:x.file_id,name:x.file_name,type:x.file_mime,size:x.file_size}:null}))};
  });
}
