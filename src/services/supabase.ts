import { createClient } from '@supabase/supabase-js';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseUrl =
  rawUrl && !rawUrl.includes('your-project.supabase.co')
    ? rawUrl
    : 'https://mcrgpwfgtsmduksolnba.supabase.co';

const rawAnon = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
const rawPub = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const supabaseAnonKey =
  rawAnon && !rawAnon.includes('your-anon')
    ? rawAnon
    : rawPub && !rawPub.includes('your-')
    ? rawPub
    : 'sb_publishable_0oVk5dS3RJ1IR5T6ZzWviw_5EqjPcdJ';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
