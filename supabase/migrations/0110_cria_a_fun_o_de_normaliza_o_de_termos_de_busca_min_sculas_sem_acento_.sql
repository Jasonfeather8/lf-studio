create or replace function public.normalizar_termo_busca(p_termo text)
returns text
language sql
immutable
as $function$
  select trim(
    regexp_replace(
      translate(
        lower(coalesce(p_termo, '')),
        'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ',
        'aaaaaaeeeeiiiiooooouuuucnyy'
      ),
      '\s+', ' ', 'g'
    )
  );
$function$;