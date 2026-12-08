const { createHmac, timingSafeEqual } = require('node:crypto');
const products = new Set(['dard-oil','dard-capsule','kabj-haran','madhumeh-haran','madhumeh-haran-bkr','hriday-rakshak','arshharan','arshharan-capsules']);
const month = 30 * 86400;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const key = id => 'mm:review:'+id;
const sign = data => createHmac('sha256', process.env.REVIEW_SECRET).update(data).digest('hex');
const escape = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function redis(...command) {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL,{method:'POST',headers:{Authorization:'Bearer '+process.env.UPSTASH_REDIS_REST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(command)});
  if (!r.ok) throw Error('storage unavailable');
  const data = await r.json();
  if (data.error) throw Error('storage error');
  return data.result;
}
// Store and rate-limit together. A retry can only resume the same submission.
const reserve = `
local old=redis.call('GET',KEYS[1])
if old then
 local row=cjson.decode(old)
 if row.signature~=ARGV[1] then return 'conflict' end
 if row.notified or row.status~='pending' then return 'done' end
 return 'notify'
end
if tonumber(redis.call('GET',KEYS[2]) or 0)>=5 then return 'limit' end
local n=redis.call('INCR',KEYS[2])
if n==1 then redis.call('EXPIRE',KEYS[2],3600) end
redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3])
return 'notify'`;
const markSent = `
local raw=redis.call('GET',KEYS[1])
if raw then local row=cjson.decode(raw)
 if row.status=='pending' then row.notified=true; redis.call('SET',KEYS[1],cjson.encode(row),'KEEPTTL') end
end
return 1`;
const decide = `
local raw=redis.call('GET',KEYS[1])
if not raw then return 'expired' end
local row=cjson.decode(raw)
if row.status~='pending' then return row.status end
row.status=ARGV[1]
if row.status=='approved' then
 local p=row.public
 p.approved=true
 redis.call('HSET',KEYS[2],p.id,cjson.encode(p))
end
redis.call('SET',KEYS[1],cjson.encode({status=row.status,signature=row.signature}),'KEEPTTL')
return row.status`;
function page(res,title,html='') {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  return res.status(200).send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Madhav reviews</title><main style="max-width:38rem;margin:3rem auto;padding:1rem;font:18px/1.6 system-ui;color:#234f3c"><h1>'+escape(title)+'</h1>'+html+'</main></html>');
}
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  try {
    const q=req.query || {};
    if (q.manage) {
      const id=q.manage, expires=q.until, token=q.token;
      if (!uuid.test(id) || !/^\d{10}$/.test(expires) || Number(expires)<Date.now()/1000 || !/^[a-f0-9]{64}$/.test(token) ||
          !timingSafeEqual(Buffer.from(token),Buffer.from(sign(id+':'+expires)))) return res.status(403).send('Invalid or expired approval link.');
      const raw=await redis('GET',key(id));
      if (!raw) return res.status(410).send('This review has expired.');
      const row=JSON.parse(raw);
      if (row.status!=='pending') return page(res,'Review already '+row.status);
      if (req.method==='GET') {
        const p=row.public;
        return page(res,'Review for publication','<p>'+escape(p.product)+' · '+p.rating+'/5<br>'+escape(p.name)+(p.city?' · '+escape(p.city):'')+'</p><blockquote>'+escape(p.text)+'</blockquote><form method="post"><button name="decision" value="approved">Approve and publish</button> <button name="decision" value="declined">Decline</button></form>');
      }
      if (req.method!=='POST' || !['approved','declined'].includes(req.body?.decision)) return res.status(400).send('Choose an action.');
      const result=await redis('EVAL',decide,2,key(id),'mm:published:'+row.public.product,req.body.decision);
      return page(res,'Review '+result);
    }
    if (req.method==='GET') {
      if (!products.has(q.product)) return res.status(400).json({error:'Unknown product'});
      const rows=await redis('HVALS','mm:published:'+q.product);
      return res.status(200).json({reviews:rows.map(s=>JSON.parse(s))});
    }
    if (req.method!=='POST') return res.status(405).end();
    if (!String(req.headers['content-type']).startsWith('application/json')) return res.status(415).end();
    const data=req.body || {};
    if(!uuid.test(data.id) || !products.has(data.product) || !Number.isInteger(data.rating) || data.rating<1 || data.rating>5 ||
       typeof data.text!=='string' || !data.text.trim() || data.text.length>1200) return res.status(400).json({error:'Invalid submission'});
    const named=data.showName===true;
    if(named && (typeof data.name!=='string' || !data.name.trim() || data.name.length>60)) return res.status(400).json({error:'Enter a display name'});
    const env=process.env;
    if (!env.RESEND_API_KEY || !env.REVIEW_FROM || !env.REVIEW_TO || !env.REVIEW_ORIGIN || !(env.REVIEW_SECRET?.length>=32)) throw Error('configuration missing');
    const id=data.id;
    const publicFields={id,product:data.product,rating:data.rating,text:data.text.trim(),name:named?data.name.trim():'Anonymous'};
    const signature=sign(JSON.stringify(publicFields));
    publicFields.date=new Date().toISOString().slice(0,10);
    const row={status:'pending',public:publicFields,signature};
    const ip=String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const state=await redis('EVAL',reserve,2,key(id),'mm:rate:'+sign(ip),signature,JSON.stringify(row),month);
    if(state==='limit') return res.status(429).json({error:'Try later'});
    if(state==='conflict') return res.status(409).json({error:'Retry with a new submission'});
    if(state!=='done') {
      // Use the original submission's expiration so retries send identical email content.
      const saved=JSON.parse(await redis('GET',key(id)));
      if(saved.status==='pending') {
        const until=Math.floor(Date.parse(saved.public.date)/1000)+month;
        const url=new URL('/api/reviews',env.REVIEW_ORIGIN);
        url.search=new URLSearchParams({manage:id,until:String(until),token:sign(id+':'+until)}).toString();
        const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'mm-review-'+id},body:JSON.stringify({from:env.REVIEW_FROM,to:[env.REVIEW_TO],subject:'Review awaiting approval: '+data.product,text:'A customer submitted a '+data.rating+'/5 review for '+data.product+'. Open the private link to read the review and approve or decline it.\n\n'+url.href})});
        if(!response.ok) throw Error('notification unavailable');
        await redis('EVAL',markSent,1,key(id));
      }
    }
    return res.status(202).json({status:'received'});
  }catch (err) {console.error('Reviews service:', ['storage unavailable','storage error','configuration missing','notification unavailable'].includes(err.message)?err.message:'connection or configuration error');return res.status(503).json({error:'Temporarily unavailable'});}
};
