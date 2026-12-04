// Edge Function "usuarios" (Deno). Publicar COM verificação de JWT: veja supabase/README.md.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.119.2/cors';
import { atender } from './nucleo.js';
import { criarServicos, lerChave } from './servicos.js';

const servicos = criarServicos({
  createClient,
  url: Deno.env.get('SUPABASE_URL')!,
  chavePublica: lerChave(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'), Deno.env.get('SUPABASE_ANON_KEY')),
  chaveSecreta: lerChave(Deno.env.get('SUPABASE_SECRET_KEYS'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')),
});

Deno.serve((pedido: Request) => atender(pedido, servicos, corsHeaders));
