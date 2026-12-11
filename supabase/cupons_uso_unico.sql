-- Aplicar no SQL Editor do Supabase depois de cupons_primeira_compra.sql.
-- Reaplicável com segurança: habilita controle atômico de uso único por conta
-- para múltiplos cupons (ex.: COMPRE.IJ, NATAL5 e KELLYKEY).
BEGIN;

CREATE TABLE IF NOT EXISTS public.cupons_utilizados (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo text NOT NULL,
  usado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, codigo)
);

ALTER TABLE public.cupons_utilizados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cupons_utilizados FROM anon, authenticated;
GRANT ALL ON public.cupons_utilizados TO service_role;

-- Permite que uma mesma conta reserve/utilize cupons distintos (chave composta).
DO $$
DECLARE
  pk_cols text[];
  pk_name text;
BEGIN
  SELECT c.conname, array_agg(a.attname ORDER BY u.ord)
  INTO pk_name, pk_cols
  FROM pg_constraint c
  JOIN unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON true
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
  WHERE c.conrelid = 'public.cupons_reservados'::regclass
    AND c.contype = 'p'
  GROUP BY c.conname;

  IF pk_cols IS DISTINCT FROM ARRAY['user_id', 'codigo'] THEN
    IF pk_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.cupons_reservados DROP CONSTRAINT %I', pk_name);
    END IF;
    ALTER TABLE public.cupons_reservados
      ADD CONSTRAINT cupons_reservados_pkey PRIMARY KEY (user_id, codigo);
  END IF;
END $$;

-- Guarda o histórico de cupons efetivamente utilizados mesmo se o pedido for excluído depois.
CREATE OR REPLACE FUNCTION public.registrar_uso_cupom()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_codigo text;
BEGIN
  IF NEW.user_id IS NOT NULL
     AND NEW.cupom_codigo IS NOT NULL
     AND NEW.status IN ('Pago', 'Em Produção', 'Enviado', 'Concluído') THEN
    v_codigo := upper(trim(NEW.cupom_codigo));
    IF length(v_codigo) > 0 THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));
      INSERT INTO public.cupons_utilizados(user_id, codigo)
        VALUES (NEW.user_id, v_codigo)
        ON CONFLICT (user_id, codigo) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS registrar_uso_cupom ON public.pedidos;
CREATE TRIGGER registrar_uso_cupom AFTER INSERT OR UPDATE OF status ON public.pedidos
  FOR EACH ROW EXECUTE FUNCTION public.registrar_uso_cupom();

INSERT INTO public.cupons_utilizados(user_id, codigo)
  SELECT DISTINCT user_id, upper(trim(cupom_codigo))
  FROM public.pedidos
  WHERE user_id IS NOT NULL
    AND cupom_codigo IS NOT NULL
    AND length(trim(cupom_codigo)) > 0
    AND status IN ('Pago', 'Em Produção', 'Enviado', 'Concluído')
  ON CONFLICT (user_id, codigo) DO NOTHING;

-- Serializa tentativas simultâneas de checkout e garante uso único por conta.
CREATE OR REPLACE FUNCTION public.reservar_cupom(
  p_user_id uuid, p_pedido_id uuid, p_codigo text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
BEGIN
  IF v_codigo NOT IN ('COMPRE.IJ', 'NATAL5', 'KELLYKEY') THEN
    RAISE EXCEPTION 'Cupom inválido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  IF v_codigo = 'COMPRE.IJ' AND EXISTS (
    SELECT 1 FROM public.clientes_com_compra WHERE user_id = p_user_id
  ) THEN
    RETURN 'cliente_existente';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.cupons_utilizados WHERE user_id = p_user_id AND codigo = v_codigo
  ) THEN
    RETURN 'ja_utilizado';
  END IF;
  INSERT INTO public.cupons_reservados(user_id, pedido_id, codigo)
    VALUES (p_user_id, p_pedido_id, v_codigo)
    ON CONFLICT (user_id, codigo) DO NOTHING;
  IF NOT FOUND THEN RETURN 'ja_reservado'; END IF;
  RETURN 'reservado';
END;
$$;

-- Mantém compatibilidade com chamadas legadas da campanha de primeira compra.
CREATE OR REPLACE FUNCTION public.reservar_cupom_primeira_compra(
  p_user_id uuid, p_pedido_id uuid, p_codigo text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF upper(trim(coalesce(p_codigo, ''))) <> 'COMPRE.IJ' THEN
    RAISE EXCEPTION 'Cupom inválido';
  END IF;
  RETURN public.reservar_cupom(p_user_id, p_pedido_id, 'COMPRE.IJ');
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_uso_cupom() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reservar_cupom(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reservar_cupom_primeira_compra(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_cupom(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reservar_cupom_primeira_compra(uuid, uuid, text) TO service_role;

COMMIT;
