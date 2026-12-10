import { getStore } from '@netlify/blobs';

export default async function handler(request) {
  const headers = { 'Content-Type':'application/json', 'Cache-Control':'no-store' };
  if (!['GET','POST'].includes(request.method)) return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers});
  const key='shared-workout-database';
  try {
    const store=getStore({name:'pf-workouts-v2',consistency:'strong'});
    if(request.method==='GET') {
      const data=await store.get(key,{type:'json'});
      return new Response(JSON.stringify({data:data||null}),{headers});
    }
    const body=await request.json();
    if(!body.data || !Array.isArray(body.data.exercises) || !Array.isArray(body.data.history) || !body.data.session) return new Response(JSON.stringify({error:'Invalid data'}),{status:400,headers});
    const raw=JSON.stringify(body.data);
    if(raw.length>1000000)return new Response(JSON.stringify({error:'Data exceeds 1MB'}),{status:413,headers});
    await store.set(key,raw);
    return new Response(JSON.stringify({ok:true}),{headers});
  } catch(e) {console.error('Netlify sync failure',e);return new Response(JSON.stringify({error:'Storage unavailable'}),{status:503,headers});}
}
