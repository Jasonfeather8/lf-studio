revoke execute on function
  public.ai_uuid(text),
  public.ai_upsert_prescription(uuid, text, jsonb, text, text, jsonb, uuid),
  public.ai_update_patient(uuid, text, text, text, text, text, text),
  public.ai_create_patient(uuid, text, text, uuid),
  public.ai_upsert_exercise(uuid, text, text, jsonb, jsonb, jsonb, text, text, jsonb)
from public, anon, authenticated;