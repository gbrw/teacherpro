import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { config } from './config';
export async function supabase() {
  const env = config(); const jar = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { sameSite:'lax', secure:env.APP_URL.startsWith('https:'), path:'/' },
    cookies: {getAll:()=>jar.getAll(), setAll:(items)=>{try { for(const item of items) jar.set(item.name,item.value,item.options); } catch { /* Server Components refresh through proxy. */ }} }
  });
}
export async function actor() {
  const client = await supabase(); const {data,error} = await client.auth.getUser();
  if(error || !data.user) return null;
  return data.user;
}
export async function requireActor() { const user=await actor(); if(!user) redirect('/login'); return user; }
