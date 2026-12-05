import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {encodePush} from '../server/push-content.mjs';

test('encrypted body matches the RFC 8291 Appendix A reference ciphertext',()=>{
  const keys={p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'};
  const key=createECDH('prime256v1');key.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw','base64url'));
  const packed=encodePush(Buffer.from('When I grow up, I want to be a watermelon'),keys,Buffer.from('DGv6ra1nlYgDCS1FRnbzlw','base64url'),key);
  assert.equal(packed.readUInt32BE(16),4096);assert.deepEqual(packed.subarray(21,86),key.getPublicKey());
  assert.equal(packed.subarray(86).toString('base64url'),'8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ');
});
test('worker displays a localized message and opens only a validated room on its own origin',async()=>{
  const handlers={}, notices=[],urls=[];
  const room='cab3575c-5071-4492-a3a1-c831237d51d3';
  const self={location:new URL('https://chat.soravira.ir/'),navigator:{language:'fa'},registration:{async showNotification(title,opts){notices.push({title,...opts});}},
    clients:{async matchAll(){return [];},async openWindow(url){urls.push(url);}},addEventListener:(type,fn)=>handlers[type]=fn};
  vm.runInNewContext(await readFile(new URL('../frontend/dist/sw.js',import.meta.url),'utf8'),{self,URL,caches:{open:async()=>({match:async()=>null})}});
  async function fire(type,details){let waiting;handlers[type]({...details,waitUntil:p=>waiting=p});await waiting;}
  for(const payload of [{type:'message',room},{type:'call',room:'https://other.invalid'},{type:'test'}]){
    await fire('push',{data:{json:()=>payload}});
    await fire('notificationclick',{notification:{data:notices.at(-1).data,close(){}}});
  }
  assert.deepEqual(notices.map(n=>n.body),['پیام جدید','تماس ورودی','اعلان آزمایشی دریافت شد']);
  assert.deepEqual(urls,['/?room='+room,'/','/']);
  await fire('push',{data:{json:()=>({type:'member',room})}});
  await fire('push',{data:{json:()=>({type:'security'})}});
  assert.deepEqual(notices.slice(-2).map(n=>n.body),['عضو جدید به گروه اضافه شد','ورود جدید به حساب شما']);
  const another='d5708f6d-27b0-41e6-9a9b-716960ed66e2';
  await fire('push',{data:{json:()=>({type:'message',room,message:another,title:'فاطمه',preview:'سلام خوبی؟',kind:'text'})}});
  assert.equal(notices.at(-1).title,'فاطمه');
  assert.equal(notices.at(-1).body,'سلام خوبی؟');
  assert.equal(notices.at(-1).tag,'message-'+another);
  for(const [kind,expected] of [['photo','📷 عکس ارسال کرد'],['video','🎬 ویدئو ارسال کرد'],['audio','🎤 پیام صوتی ارسال کرد'],['document','📄 سند ارسال کرد']]){
    await fire('push',{data:{json:()=>({type:'message',room,message:another,title:'CEO',kind})}});
    assert.equal(notices.at(-1).title,'CEO');
    assert.equal(notices.at(-1).body,expected);
  }
  await fire('push',{data:{json:()=>({type:'message',room,title:'bad\nname',preview:'hello\nthere',kind:'text'})}});
  assert.equal(notices.at(-1).title,'bad name');
  assert.equal(notices.at(-1).body,'hello there');
  const senderId='a40055b8-77e2-42f3-807e-92f508d47daa';
  const photoId='f1d8f194-1a55-4f4e-9fd5-d99656c4cb4b';
  await fire('push',{data:{json:()=>({type:'message',room,title:'فاطمه',kind:'photo',senderAvatar:senderId,photoId})}});
  assert.equal(notices.at(-1).icon,'/api/avatar/'+senderId);
  assert.equal(notices.at(-1).image,'/api/files/'+photoId);
  await fire('push',{data:{json:()=>({type:'message',room,title:'X',kind:'photo',senderAvatar:'https://evil.example/x',photoId:'../../secret'})}});
  assert.equal(notices.at(-1).icon,'/icon-192.png');
  assert.equal(notices.at(-1).image,undefined);

});
