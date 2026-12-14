import crypto from 'node:crypto';
export function createRelaySessions(secret) {
  const sign = value => crypto.createHmac('sha256',secret).update(value).digest('base64url');
  return {
    issue(host,port,now=Date.now()) {
      const body=Buffer.from(JSON.stringify({host,port,expires:now+15*60*1000})).toString('base64url');
      return body+'.'+sign(body);
    },
    verify(token,host,port,now=Date.now()) {
      try {
        const [body,signature,...extra]=String(token).split('.');
        const wanted=Buffer.from(sign(body));const supplied=Buffer.from(signature||'');
        if(extra.length||wanted.length!==supplied.length||!crypto.timingSafeEqual(wanted,supplied))return false;
        const data=JSON.parse(Buffer.from(body,'base64url').toString());
        return data.host===host&&data.port===port&&data.expires>now;
      } catch {return false;}
    }
  };
}
