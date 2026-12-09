create trigger patients_enforce_limit_on_insert
before insert on public.patients
for each row
execute function public.enforce_patient_limit_on_insert();