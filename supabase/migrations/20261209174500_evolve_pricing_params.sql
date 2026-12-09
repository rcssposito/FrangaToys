ALTER TABLE public.pricing_params
  ADD COLUMN IF NOT EXISTS taxa_falha_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custo_pos_processamento NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custo_embalagem NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS taxa_custos_fixos_pct NUMERIC(6,2) NOT NULL DEFAULT 0;

UPDATE public.pricing_params
SET
  custo_resina_kg = 190.00,
  custo_h_impressao = 2.50,
  custo_h_pintura = 65.00,
  taxa_falha_pct = 12.00,
  custo_pos_processamento = 12.00,
  custo_embalagem = 10.00,
  taxa_custos_fixos_pct = 10.00,
  margem_pobre = 1.35,
  margem_basica = 1.45,
  taxa_cartao = 1.15
WHERE id = 1;
