-- Distinguish resin vs PLA orders so PLA items never deduct resin stock or resin cost
ALTER TABLE public.vendas
ADD COLUMN IF NOT EXISTS material text NOT NULL DEFAULT 'Resina';
