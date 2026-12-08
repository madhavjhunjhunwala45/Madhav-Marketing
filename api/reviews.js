const { createHmac, timingSafeEqual } = require('node:crypto');
const products = new Set(['dard-oil','dard-capsule','kabj-haran','madhumeh-haran','madhumeh-haran-bkr','hriday-rakshak','arshharan','arshharan-capsules']);
const month = 30 * 86400;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const sign = data => createHmac('sha256', process.env.REVIEW_SECRET).update(data).digest('hex');
const escape = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const { neon } = require('@neondatabase/serverless');
function database() {
  if (!process.env.DATABASE_URL) throw Error('DATABASE_URL missing');
  return neon(process.env.DATABASE_URL);
}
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
    const sql = database();
    if (q.manage) {
      const id=q.manage, expires=q.until, token=q.token;
      if (!uuid.test(id) || !/^\d{10}$/.test(expires) || Number(expires)<Date.now()/1000 || !/^[a-f0-9]{64}$/.test(token) ||
          !timingSafeEqual(Buffer.from(token),Buffer.from(sign(id+':'+expires)))) return res.status(403).send('Invalid or expired approval link.');
      const [row]=await sql`SELECT status,product,rating,name,body AS text FROM public.mm_reviews WHERE id=${id}::uuid`;
      if (!row) return res.status(410).send('This review has expired.');
      if (row.status!=='pending') return page(res,'Review already '+row.status);
      if (req.method==='GET') {
        const p=row;
        return page(res,'Review for publication','<p>'+escape(p.product)+' · '+p.rating+'/5<br>'+escape(p.name)+(p.city?' · '+escape(p.city):'')+'</p><blockquote>'+escape(p.text)+'</blockquote><form method="post"><button name="decision" value="approved">Approve and publish</button> <button name="decision" value="declined">Decline</button></form>');
      }
      if (req.method!=='POST' || !['approved','declined'].includes(req.body?.decision)) return res.status(400).send('Choose an action.');
      const [decision]=await sql`UPDATE public.mm_reviews SET
        status=CASE WHEN status='pending' THEN ${req.body.decision} ELSE status END,
        body=CASE WHEN status='pending' AND ${req.body.decision}='declined' THEN '' ELSE body END
        WHERE id=${id}::uuid RETURNING status`;
      return page(res,'Review '+(decision?.status || 'expired'));
    }
    if (req.method==='GET') {
      if (!products.has(q.product)) return res.status(400).json({error:'Unknown product'});
      const reviews=await sql`SELECT id,product,rating,name,body AS text,
        to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS date,true AS approved
        FROM public.mm_reviews WHERE product=${q.product} AND status='approved'
        ORDER BY created_at DESC,id`;
      return res.status(200).json({reviews});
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
    const ip=String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const [{state}]=await sql`SELECT public.mm_receive_review(${id}::uuid,${data.product},${data.rating}::smallint,
      ${publicFields.name},${publicFields.text},${signature},${sign(ip)}) AS state`;
    if(state==='limit') return res.status(429).json({error:'Try later'});
    if(state==='conflict') return res.status(409).json({error:'Retry with a new submission'});
    if(state!=='done') {
      // Use the original submission's expiration so retries send identical email content.
      const [saved]=await sql`SELECT status,floor(extract(epoch FROM created_at))::bigint AS submitted FROM public.mm_reviews WHERE id=${id}::uuid`;
      if(saved?.status==='pending') {
        const until=Number(saved.submitted)+month;
        const url=new URL('/api/reviews',env.REVIEW_ORIGIN);
        url.search=new URLSearchParams({manage:id,until:String(until),token:sign(id+':'+until)}).toString();
        const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'mm-review-'+id},body:JSON.stringify({from:env.REVIEW_FROM,to:[env.REVIEW_TO],subject:'Review awaiting approval: '+data.product,text:'A customer submitted a '+data.rating+'/5 review for '+data.product+'. Open the private link to read the review and approve or decline it.\n\n'+url.href})});
        if(!response.ok) throw Error('notification unavailable');
        await sql`UPDATE public.mm_reviews SET notified=true WHERE id=${id}::uuid AND status='pending'`;
      }
    }
    return res.status(202).json({status:'received'});
  }catch (err) {console.error('Reviews service:', ['DATABASE_URL missing','configuration missing','notification unavailable'].includes(err.message)?err.message:('database or connection error '+(/^[A-Z0-9]{5}$/.test(err.code)?err.code:'')));return res.status(503).json({error:'Temporarily unavailable'});}
};
