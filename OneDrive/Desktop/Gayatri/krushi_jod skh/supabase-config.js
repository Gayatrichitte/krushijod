// Supabase Configuration
const SUPABASE_URL = "https://zwjnevhgdxalarnbqoht.supabase.co"; // Replace with your Project URL from Settings -> API
const SUPABASE_ANON_KEY = "sb_publishable_rf8tYvslAJllENI_nAps4g_ABAzo5jL";

if (typeof supabase === 'undefined') {
  console.error("Supabase CDN library is not loaded. Ensure index.html includes the script tag.");
}

const supabaseClient = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;