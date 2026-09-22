// ============================================================
// اكتب هنا نفس بيانات مشروع Supabase المستخدم في باقي تطبيقات EL RAED STORE
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://uzgryhlcrgxoupgumzet.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_kwFx6b5f84BLtG2_qaUFgA_dq6wsBWs";

export const isSupabaseConfigured =
  !SUPABASE_URL.includes("PASTE_") && !SUPABASE_ANON_KEY.includes("PASTE_");

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const RIVIENA_BUCKET = "riviena-images";
