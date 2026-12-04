import {createCipheriv,createECDH,ECDH,hkdfSync,randomBytes} from 'node:crypto';

export function subscriptionKeys(keys) {
  function decode(value,length){
    if(typeof value!=='string'||value.length>100)throw Error('invalid');
    const bytes=Buffer.from(value,'base64url');
    if(bytes.length!==length||bytes.toString('base64url')!==value)throw Error('invalid');
    return bytes;
  }
  const peer=decode(keys?.p256dh,65);
  if(peer[0]!==4)throw Error('invalid');
  ECDH.convertKey(peer,'prime256v1');
  return {peer,auth:decode(keys.auth,16)};
}

// RFC 8291, one aes128gcm record. A fresh ECDH key and salt are used per delivery.
export function encodePush(content,keys,salt=randomBytes(16),sender){
  if(content.length>3900)throw Error('Payload too large');
  const {peer,auth}=subscriptionKeys(keys);
  if(!sender){sender=createECDH('prime256v1');sender.generateKeys();}
  const publicKey=sender.getPublicKey();
  const info=Buffer.concat([Buffer.from('WebPush: info\0'),peer,publicKey]);
  const ikm=hkdfSync('sha256',sender.computeSecret(peer),auth,info,32);
  const derive=(label,size)=>Buffer.from(hkdfSync('sha256',ikm,salt,'Content-Encoding: '+label+'\0',size));
  const cipher=createCipheriv('aes-128-gcm',derive('aes128gcm',16),derive('nonce',12));
  const prefix=Buffer.alloc(5);prefix.writeUInt32BE(4096);prefix[4]=publicKey.length;
  return Buffer.concat([salt,prefix,publicKey,cipher.update(Buffer.concat([content,Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
}
