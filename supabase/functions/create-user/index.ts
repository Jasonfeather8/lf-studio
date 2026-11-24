import { serve } from "https://deno.land/std@0.190.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const asString = (value: unknown, max = 200): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const authorization = req.headers.get('Authorization')
    if (!authorization?.startsWith('Bearer ')) {
      console.warn('[create-user] Missing bearer token')
      return json({ error: 'Authentication required' }, 401)
    }

    const token = authorization.slice('Bearer '.length).trim()
    if (!token) {
      console.warn('[create-user] Empty bearer token')
      return json({ error: 'Authentication required' }, 401)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      console.error('[create-user] Missing environment configuration')
      return json({ error: 'Service unavailable' }, 500)
    }

    // 1. Autenticação: valida o JWT do chamador.
    const authClient = createClient(supabaseUrl, anonKey)
    const { data: { user: caller }, error: authError } = await authClient.auth.getUser(token)

    if (authError || !caller) {
      console.warn('[create-user] Invalid bearer token')
      return json({ error: 'Authentication required' }, 401)
    }

    // 2. Autorização: apenas admin de clínica ou super admin podem criar usuários.
    const callerRole = caller.app_metadata?.role
    if (callerRole !== 'admin' && callerRole !== 'super_admin') {
      console.warn('[create-user] Forbidden role', { callerRole })
      return json({ error: 'Insufficient permissions' }, 403)
    }

    let payload: Record<string, unknown>
    try {
      payload = await req.json()
    } catch {
      return json({ error: 'Invalid JSON body' }, 400)
    }

    const email = asString(payload.email, 254).toLowerCase()
    const password = typeof payload.password === 'string' ? payload.password : ''
    const nomeCompleto = asString(payload.nome_completo, 200)
    const documentoCpf = asString(payload.documento_cpf, 20)
    const telefone = asString(payload.telefone, 20)
    const requestedRole = asString(payload.role, 20)

    if (!emailPattern.test(email)) {
      return json({ error: 'E-mail inválido.' }, 400)
    }
    if (password.length < 6) {
      return json({ error: 'Senha inválida (mínimo 6 caracteres).' }, 400)
    }
    if (!nomeCompleto) {
      return json({ error: 'Nome completo é obrigatório.' }, 400)
    }

    // 3. Papel: nunca aceita 'super_admin' por esta via.
    //    Admin de clínica só cria pacientes ('client').
    let role: 'client' | 'admin' = 'client'
    if (callerRole === 'super_admin' && requestedRole === 'admin') {
      role = 'admin'
    }

    // 4. Vínculo (tenant): admin só cria pacientes na própria carteira.
    let physioId: string | null = null
    if (role === 'client') {
      physioId = callerRole === 'admin' ? caller.id : (asString(payload.physio_id, 64) || caller.id)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey)
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      // app_metadata é a fonte confiável do papel (lida pelo trigger handle_new_user).
      app_metadata: { role },
      user_metadata: {
        nome_completo: nomeCompleto,
        role,
        documento_cpf: documentoCpf,
        telefone,
        physio_id: physioId,
      },
    })

    if (createError || !created?.user) {
      console.error('[create-user] Failed to create user', { message: createError?.message })
      return json({ error: createError?.message ?? 'Não foi possível criar o usuário.' }, 400)
    }

    console.log('[create-user] User created', { id: created.user.id, role })

    return json({
      user: {
        id: created.user.id,
        email: created.user.email,
        role,
      },
    }, 200)
  } catch (error) {
    console.error('[create-user] Unexpected error', { message: (error as Error)?.message })
    return json({ error: 'Não foi possível criar o usuário.' }, 500)
  }
})
