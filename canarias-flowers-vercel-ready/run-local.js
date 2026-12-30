// Runs the site on this computer only. Data is saved in local-data.json
const http=require('http'),fs=require('fs'),path=require('path');
const file=path.join(__dirname,'local-data.json');
const kv=new Map(fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):[]);
process.env.KV_REST_API_URL='http://local-db';process.env.KV_REST_API_TOKEN=require('crypto').randomBytes(16).toString('hex');delete process.env.VERCEL;
globalThis.fetch=async(u,o)=>{const[c,k,v,...x]=JSON.parse(o.body);let r=1;
  if(c==='GET')r=kv.get(k)??null;else if(c==='SET'){if(x.includes('NX')&&kv.has(k))r=null;else{kv.set(k,v);r='OK'}}else if(c==='DEL')kv.delete(k);else if(c==='INCR'){r=(kv.get(k)||0)+1;kv.set(k,r)}
  if(c!=='GET')fs.writeFileSync(file,JSON.stringify([...kv].filter(([k])=>!/^cf:(rl:|lock)/.test(k))));
  return{json:async()=>({result:r})}};
const api=require('./api/index.js'),cfg=require('./vercel.json');
http.createServer((q,r)=>{for(const h of cfg.headers[0].headers)r.setHeader(h.key,h.value);const u=q.url.split('?')[0];
  if(u.startsWith('/api/'))return api(q,r);
  r.setHeader('Content-Type','text/html; charset=utf-8');r.end(fs.readFileSync(path.join(__dirname,'public',u.startsWith('/admin')?'admin.html':'index.html')));
}).listen(3000,'127.0.0.1',()=>{console.log('\nStore: http://localhost:3000\nAdmin: http://localhost:3000/admin\n\nKeep this window open.');
  if(process.platform==='win32')require('child_process').exec('start http://localhost:3000/admin')});
