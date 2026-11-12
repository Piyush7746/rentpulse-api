import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-application-name',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { email, redirectTo } = await req.json()

    // Validate inputs
    if (!email) {
      console.error('Missing email parameter')
      return new Response(JSON.stringify({ error: 'Email is required' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      })
    }

    if (!redirectTo) {
      console.error('Missing redirectTo parameter')
      return new Response(JSON.stringify({ error: 'Redirect URL is required' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      })
    }

    console.log(`Sending lease review invitation to: ${email} with redirect to: ${redirectTo}`)

    // Create Supabase Admin client
    const supabaseAdmin = createClient(
      SUPABASE_URL || '',
      SUPABASE_SERVICE_ROLE_KEY || '',
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    )

    // Try to invite the user first
    let inviteResult = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo: redirectTo,
    })

    // If user already exists, delete them and retry
    if (inviteResult.error && inviteResult.error.message?.includes('already been registered')) {
      console.log(`User ${email} already exists, finding and deleting to re-send invite...`)

      // List all users and find this one by email
      const { data: usersList, error: listError } = await supabaseAdmin.auth.admin.listUsers()

      if (listError) {
        console.error('Error listing users:', listError)
        throw listError
      }

      const existingUser = usersList.users.find((u: any) => u.email === email)

      if (existingUser) {
        const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(existingUser.id)

        if (deleteError) {
          console.error('Error deleting existing user:', deleteError)
          throw deleteError
        }

        console.log(`User ${email} deleted, re-sending invite...`)

        // Retry the invite
        inviteResult = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
          redirectTo: redirectTo,
        })
      }
    }

    if (inviteResult.error) {
      console.error('Supabase inviteUserByEmail error:', inviteResult.error)
      throw inviteResult.error
    }

    console.log('Invitation email sent successfully using Invite User template:', inviteResult.data)

    return new Response(JSON.stringify({ success: true, data: inviteResult.data }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    })
  } catch (error) {
    console.error('Error in send-lease-email function:', error)
    return new Response(JSON.stringify({
      error: error.message || 'Failed to send invitation',
      details: error.toString()
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})
