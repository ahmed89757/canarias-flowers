// Canarias Flowers API for Vercel. Data lives in Upstash Redis (Vercel disk is read-only). No packages.
const crypto=require('crypto');
const URL_=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL, TOKEN=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
const redis=async(...cmd)=>{const r=await fetch(URL_,{method:'POST',headers:{Authorization:'Bearer '+TOKEN},body:JSON.stringify(cmd)});const j=await r.json();if(j.error)throw new Error(j.error);return j.result};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const [SALT,HASH]='1b808f352508b995ac89d95d3c5a0223:0d0c724777ded0ad6fd2ba170e5ff41361a401a3f0cb884b6490efd703567d02'.split(':');
const scrypt=(s,salt)=>crypto.scryptSync(s,Buffer.from(salt,'hex'),32);
function goodLogin(email,pass){
  const given=String(email).trim().toLowerCase()+':'+String(pass).slice(0,200);
  // Never fall back to an embedded/default administrator credential in production.
  if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD)return false;
  const want=scrypt(process.env.ADMIN_EMAIL.trim().toLowerCase()+':'+process.env.ADMIN_PASSWORD,SALT);
  return crypto.timingSafeEqual(scrypt(given,SALT),want);
}
const sign=exp=>crypto.createHmac('sha256',sha(TOKEN+HASH+(process.env.ADMIN_PASSWORD||''))).update(String(exp)).digest('hex');
const authed=req=>{const m=/(?:^|; )sid=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie||'');return !!m&&+m[1]>Date.now()&&crypto.timingSafeEqual(Buffer.from(m[2]),Buffer.from(sign(m[1])))};
const cookie=(res,v,age)=>res.setHeader('Set-Cookie',`sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.VERCEL?'; Secure':''}`);
const fail=(c,m)=>{throw Object.assign(new Error(m),{code:c})};
const limit=async(k,max,sec)=>{const n=await redis('INCR','cf:rl:'+k);if(n===1)await redis('EXPIRE','cf:rl:'+k,sec);if(n>max)fail(429,'rate')};
const str=(v,max,req=true)=>{v=v??'';if(typeof v!=='string'||v.length>max||(req&&!v.trim()))fail(400,'fields');return v.trim()};
const num=(v,min,max)=>{const n=Number(v);if(!Number.isFinite(n)||n<min||n>max)fail(400,'fields');return Math.round(n*100)/100};
const IMG=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const image=s=>{const m=typeof s==='string'&&s.length<2e6&&IMG.exec(s);if(!m)fail(400,'image');
  const hex=Buffer.from(m[2].slice(0,16),'base64').toString('hex');
  if(!(m[1]==='png'?hex.startsWith('89504e47'):m[1]==='jpeg'?hex.startsWith('ffd8ff'):hex.startsWith('52494646')&&hex.slice(16)==='57454250'))fail(400,'image');return s};
const LANGS=['es','en','pl','ar','zh','fr','de','it','pt','ru'];
const STATES=['بانتظار التحويل','بانتظار مراجعة الإيصال','تم الدفع','إيصال مرفوض','تم الشحن','تم التسليم','ملغي'];
const sample=n=>({id:'demo'+n,name:{es:'Producto de muestra '+n,en:'Sample product '+n},desc:{},category:'Categoría '+n,variants:[{label:'A',price:10,stock:10},{label:'B',price:18,stock:5}],images:[],published:true,demo:true});
const load=async()=>{const s=await redis('GET','cf:db');return s?JSON.parse(s):{products:[1,2,3].map(sample),orders:[],settings:{shipping:{canary:10,mainland:15},payment:{enabled:true,bank:'Banco Sabadell',holder:'CRIMSON SOLUTIONS S.L.',iban:'ES54 0081 0537 7600 0210 8414'}}}};
// one writer at a time, so two orders can never take the same stock
async function change(fn){
  const me=crypto.randomUUID();let got=false;
  for(let i=0;i<40&&!(got=await redis('SET','cf:lock',me,'NX','PX',8000));i++)await new Promise(r=>setTimeout(r,150));
  if(!got)fail(503,'rate');
  try{const db=await load(),out=await fn(db);await redis('SET','cf:db',JSON.stringify(db));return out}
  finally{if(await redis('GET','cf:lock')===me)await redis('DEL','cf:lock')}
}
const mine=(db,x)=>db.orders.find(o=>o.ref===x.ref&&o.token===sha(String(x.token)));
const open={
  'GET /api/store':async()=>{const db=await load(),p=db.settings.payment;return{products:db.products.filter(x=>x.published),shipping:db.settings.shipping,payment:p.enabled?p:{enabled:false}}},
  'POST /api/order':async(b,ip)=>{
    await limit('o'+ip,10,3600);
    if(!['canary','mainland'].includes(b.zone)||!Array.isArray(b.items)||!b.items.length||b.items.length>30)fail(400,'fields');
    const customer={name:str(b.name,100),email:str(b.email,120),phone:str(b.phone,30),address:str(b.address,400),zone:b.zone};
    const want=new Map();
    for(const i of b.items){const q=Number(i.qty);if(!Number.isInteger(q)||q<1||q>100)fail(400,'fields');const k=JSON.stringify([String(i.id),String(i.label)]);want.set(k,(want.get(k)||0)+q)}
    return change(db=>{
      if(!db.settings.payment.enabled)fail(400,'closed');
      // prices and stock come only from the server
      const lines=[...want].map(([k,qty])=>{const[id,label]=JSON.parse(k);const p=db.products.find(x=>x.id===id&&x.published),v=p&&p.variants.find(x=>x.label===label);if(!v||v.stock<qty)fail(400,'stock');return{p,v,qty}});
      const items=lines.map(({p,v,qty})=>(v.stock-=qty,{id:p.id,name:p.name.es,label:v.label,qty,price:v.price}));
      const total=Math.round((items.reduce((s,i)=>s+i.price*i.qty,0)+db.settings.shipping[b.zone])*100)/100;
      const token=crypto.randomBytes(24).toString('hex'),ref='CF-'+crypto.randomBytes(4).toString('hex').toUpperCase();
      db.orders.unshift({ref,date:new Date().toISOString(),customer,items,total,status:STATES[0],token:sha(token)});
      return{ref,token,total};
    });
  },
  'POST /api/my':async b=>{const db=await load();return{orders:(Array.isArray(b.orders)?b.orders.slice(0,20):[]).flatMap(x=>{const o=mine(db,x);return o?[{ref:o.ref,status:STATES.indexOf(o.status),total:o.total}]:[]})}},
  'POST /api/receipt':async(b,ip)=>{
    await limit('r'+ip,20,3600);const data=image(b.image);
    return change(async db=>{const o=mine(db,b);if(!o||![0,1,3].includes(STATES.indexOf(o.status)))fail(400,'fields');
      await redis('SET','cf:rec:'+o.ref,data);o.receipt=true;o.status=STATES[1];return{ok:true}});
  },
  'POST /api/login':async(b,ip,res)=>{
    if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD)fail(503,'إعداد حساب المدير غير مكتمل: أضف ADMIN_EMAIL و ADMIN_PASSWORD في Vercel');
    await limit('l'+ip,5,900).catch(()=>fail(429,'محاولات كثيرة، انتظر ربع ساعة'));
    if(!goodLogin(b.email,b.password))fail(401,'الإيميل أو كلمة المرور غير صحيحة');
    const exp=Date.now()+288e5;cookie(res,exp+'.'+sign(exp),28800);return{ok:true};
  },
};
const admin={
  'POST /api/logout':(b,ip,res)=>(cookie(res,'',0),{ok:true}),
  'GET /api/admin':async()=>{const db=await load();return{...db,orders:db.orders.map(({token,...o})=>o)}},
  'POST /api/settings':b=>change(db=>{const p=b.payment||{};db.settings={shipping:{canary:num(b.shipping?.canary,0,1000),mainland:num(b.shipping?.mainland,0,1000)},payment:{enabled:!!p.enabled,bank:str(p.bank,80,false),holder:str(p.holder,120,false),iban:str(p.iban,50,false)}};return{ok:true}}),
  'POST /api/order-status':b=>change(db=>{const o=db.orders.find(x=>x.ref===b.ref);if(!o||!STATES.includes(b.status))fail(400,'طلب غير صالح');
    if(o.status===STATES[6])fail(400,'الطلب ملغي ولا يمكن تغييره');
    if(b.status===STATES[6])for(const i of o.items){const v=db.products.find(p=>p.id===i.id)?.variants.find(v=>v.label===i.label);if(v)v.stock+=i.qty}
    o.status=b.status;return{ok:true}}),
  'POST /api/products':b=>change(async db=>{
    const i=db.products.findIndex(p=>p.id===b.id),old=i<0?[]:db.products[i].images;
    const all=o=>Object.fromEntries(LANGS.map(l=>[l,str(o?.[l],2000,false)]));
    if(!Array.isArray(b.variants)||!b.variants.length||b.variants.length>20)fail(400,'أضف خياراً واحداً على الأقل');
    const p={id:i<0?crypto.randomBytes(6).toString('hex'):b.id,name:all(b.name),desc:all(b.desc),category:str(b.category,60),published:!!b.published,demo:false,
      variants:b.variants.map(v=>({label:str(v.label,60),price:num(v.price,.01,100000),stock:Math.floor(num(v.stock,0,100000))}))};
    if(!p.name.es)fail(400,'الاسم مطلوب');
    const images=(b.images||[]).filter(u=>old.includes(u)).slice(0,6);
    for(const d of (b.newImages||[]).slice(0,6-images.length)){const id=crypto.randomBytes(8).toString('hex');await redis('SET','cf:img:'+id,image(d));images.push('/api/img/'+id)}
    p.images=images;
    for(const u of old)if(!images.includes(u))await redis('DEL','cf:img:'+u.split('/').pop());
    i<0?db.products.unshift(p):db.products[i]=p;return{ok:true}}),
};
async function readBody(req){
  if(req.body!==undefined)return typeof req.body==='string'?JSON.parse(req.body||'{}'):req.body||{};
  let s='';for await(const d of req){s+=d;if(s.length>4.5e6)fail(413,'fields')}return s?JSON.parse(s):{};
}
module.exports=async(req,res)=>{
  const send=(c,o)=>{res.statusCode=c;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(o))};
  const sendImage=data=>{const m=data&&IMG.exec(data);if(!m)return send(404,{error:'x'});res.setHeader('Content-Type','image/'+m[1]);res.end(Buffer.from(m[2],'base64'))};
  try{
    if(!URL_||!TOKEN)return send(500,{error:'قاعدة البيانات غير متصلة: أضف Upstash Redis من Vercel Storage ثم Redeploy'});
    const u=new URL(req.url,'http://x'),p=u.searchParams.get('p'),url=p!==null?'/api/'+p:u.pathname;
    const ip=String(req.headers['x-real-ip']||req.socket?.remoteAddress);
    let m;
    if(req.method==='GET'&&(m=/^\/api\/img\/([a-f0-9]+)$/.exec(url))){res.setHeader('Cache-Control','public, max-age=31536000, immutable');return sendImage(await redis('GET','cf:img:'+m[1]))}
    if(req.method==='GET'&&(m=/^\/api\/receipt\/(CF-[A-F0-9]+)$/.exec(url))){if(!authed(req))return send(401,{error:'x'});res.setHeader('Cache-Control','no-store');return sendImage(await redis('GET','cf:rec:'+m[1]))}
    if(req.method==='POST'&&!(req.headers['content-type']||'').startsWith('application/json'))fail(415,'fields');
    const b=req.method==='POST'?await readBody(req):{},key=req.method+' '+url;
    if(open[key])return send(200,await open[key](b,ip,res));
    const del=req.method==='DELETE'&&url.startsWith('/api/products/');
    if(!admin[key]&&!del)return send(404,{error:'x'});
    if(!authed(req))fail(401,'سجّل الدخول أولاً');
    if(del)return send(200,await change(async db=>{const id=url.split('/').pop(),x=db.products.find(p=>p.id===id);
      for(const i of x?.images||[])await redis('DEL','cf:img:'+i.split('/').pop());db.products=db.products.filter(p=>p.id!==id);return{ok:true}}));
    send(200,await admin[key](b,ip,res));
  }catch(e){if(!e.code)console.error(e);send(e.code>=400?e.code:500,{error:e.code>=400?e.message:'fields'})}
};
