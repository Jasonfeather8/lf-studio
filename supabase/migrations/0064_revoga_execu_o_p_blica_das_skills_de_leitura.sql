revoke execute on function
  public.ai_get_exercises(text, integer),
  public.ai_get_patient_overview(uuid),
  public.ai_get_patient_history(uuid, integer),
  public.ai_list_patient_exams(uuid),
  public.ai_get_patient_exam_file(uuid, integer),
  public.ai_admin_overview(text, integer)
from public, anon, authenticated;