// Only the verified Renegades administrator may provision members.
const headers = {
  'Access-Control-Allow-Origin': 'https://renegades-sports-arena.com',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info'
};
const url = 'https://xucrozyigmtkmabvfeba.supabase.co';
Deno.serve(async req => {
  const reply = (status: number, message: string) =>
    Response.json({message}, {status, headers});
  if (req.method === 'OPTIONS') return new Response(null,{headers});
  if (req.method !== 'POST') return reply(405,'POST required');
  const auth = req.headers.get('Authorization');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || Deno.env.get('SUPABASE_URL') !== url) return reply(503,'Check account service configuration');
  if (!auth?.startsWith('Bearer ')) return reply(401,'Sign in first');
  try {
    const access = await fetch(url+'/rest/v1/rpc/is_admin',{
      method:'POST',headers:{apikey:key,Authorization:auth,'Content-Type':'application/json'},body:'{}'
    });
    if (!access.ok || await access.json() !== true) return reply(403,'Head Coach access required');
    const {name,email,role} = await req.json();
    if (!['player','parent','coach'].includes(role) || typeof name !== 'string' || !name.trim() ||
        name.length > 100 || typeof email !== 'string' || email.length > 254 ||
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(400,'Check account details');
    const created = await fetch(url+'/auth/v1/admin/users',{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body: JSON.stringify({email:email.toLowerCase(),password:crypto.randomUUID()+crypto.randomUUID(),email_confirm:false,
        user_metadata:{name:name.trim()},app_metadata:{academy_role:role}})
    });
    if (!created.ok) return reply(409,'Account unavailable. Check for an existing account.');
    const {id}=await created.json();
    if (!id) return reply(502,'Check the account list before retrying');
    const linked=await fetch(url+'/rest/v1/profiles?select=role&user_id=eq.'+encodeURIComponent(id),{
      headers:{apikey:key,Authorization:auth}
    });
    const rows=linked.ok ? await linked.json() : [];
    if(rows.length!==1 || rows[0].role!==role) return reply(502,'Account created. Check profile before issuing access.');
    return reply(201,'Created');
  } catch {return reply(502,'Check account list before retrying');}
});
