// endpoint はキーなしで使える中継（supabase/functions/mac-ai）。利用者が自分の Gemini キーを入れたときは、そちらを直接使う
export const CONFIG = { endpoint: 'https://kifnzvktwbomxthzvvgy.supabase.co/functions/v1/mac-ai', models: ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'] };
