const { createHmac, timingSafeEqual } = require('node:crypto');
const products = new Set(['dard-oil','dard-capsule','kabj-haran','madhumeh-haran','madhumeh-haran-bkr','hriday-rakshak','arshharan','arshharan-capsules']);
const month = 30 * 86400;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const sign = data => createHmac('sha256', process.env.REVIEW_SECRET).update(data).digest('hex');
const escape = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const { neon } = require('@neondatabase/serverless');
class SetupError extends Error {}
function database() {
  if (!process.env.DATABASE_URL) throw new SetupError('DATABASE_URL missing');
  const value = process.env.DATABASE_URL.trim().replace(/^DATABASE_URL=/,'').replace(/^(['"])(.*)\1$/,'$2');
  try { return neon(value); } catch { throw new SetupError('DATABASE_URL format invalid; copy the PostgreSQL connection string from Neon'); }
}
function page(res,title,html='') {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  return res.status(200).send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Madhav reviews</title><main style="max-width:38rem;margin:3rem auto;padding:1rem;font:18px/1.6 system-ui;color:#234f3c"><h1>'+escape(title)+'</h1>'+html+'</main></html>');
}
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  let stage = 'Neon database';
  try {
    const q=req.query || {};
    const sql = database();
    if (q.manage) {
      const id=q.manage, expires=q.until, token=q.token;
      if (!process.env.REVIEW_SECRET || process.env.REVIEW_SECRET.length < 32) throw new SetupError('REVIEW_SECRET missing or too short');
      const expected = uuid.test(id) && /^\d{10}$/.test(expires) ? sign(id+':'+expires) : '';
      if (!uuid.test(id) || !/^\d{10}$/.test(expires) || Number(expires)<Date.now()/1000 || !/^[a-f0-9]{64}$/.test(token) ||
          expected.length !== token.length || !timingSafeEqual(Buffer.from(token),Buffer.from(expected))) return res.status(403).send('Invalid or expired approval link.');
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
    const missing = ['RESEND_API_KEY','REVIEW_FROM','REVIEW_TO','REVIEW_ORIGIN','REVIEW_SECRET'].filter(key => !env[key]?.trim());
    if (missing.length) throw new SetupError('Missing Production settings: '+missing.join(', '));
    if (env.REVIEW_SECRET.length < 32) throw new SetupError('REVIEW_SECRET needs at least 32 characters');
    let origin;
    try { origin=new URL(env.REVIEW_ORIGIN); } catch { throw new SetupError('REVIEW_ORIGIN must be a full HTTPS website URL'); }
    if(origin.protocol!=='https:') throw new SetupError('REVIEW_ORIGIN must use HTTPS');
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
        stage = 'Resend email request';
        const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'mm-review-'+id},body:JSON.stringify({from:env.REVIEW_FROM,to:[env.REVIEW_TO],subject:'Review awaiting approval: '+data.product,text:'A customer submitted a '+data.rating+'/5 review for '+data.product+'. Open the private link to read the review and approve or decline it.\n\n'+url.href})});
        if(!response.ok) {
          const error=await response.json().catch(()=>({}));
          const category=/^[a-z_]{2,60}$/.test(error?.name)?error.name:'request rejected';
          throw new SetupError('Resend HTTP '+response.status+' '+category);
        }
        stage = 'Neon email acknowledgement';
        await sql`UPDATE public.mm_reviews SET notified=true WHERE id=${id}::uuid AND status='pending'`;
      }
    }
    return res.status(202).json({status:'received'});
  } catch (err) {
    const code = [err.code,err.cause?.code,err.sourceError?.cause?.code].find(x=>typeof x==='string' && /^[A-Z0-9_]{3,32}$/.test(x));
    const detail = err instanceof SetupError ? err.message : stage+' failed'+(code?' ('+code+')':'');
    console.error('Reviews service:', req.method, detail);
    return res.status(503).json({error:'Temporarily unavailable'});
  }
};
