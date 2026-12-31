-- Catalog rows from Calvin's product sheet. Tests are intentionally omitted.
insert into products (app_stage, sku, name, unit, description, price_cents)
select stages.stage, seed.sku, seed.name, null, null, seed.price_cents
from (
values
  ('SAM-10', '5-amino-1mq 10mg', 8000),
  ('SAM-50', '5-amino-1mq-50mg', 19000),
  ('AOD-9604', 'AOD-9604 5mg', 13000),
  ('ARA-290', 'ARA-290 10mg', 11000),
  ('BPC-10', 'BPC-157 10mg', 9000),
  ('BPC-TB-20', 'Wolverine 20mg', 22000),
  ('CAG-10', 'Cag-10mg', 22000),
  ('CJC-1295', 'CJC-1295 (no DAC) + IPA', 14500),
  ('DSIP-10', 'DSIP 10mg', 10000),
  ('EPIT-10', 'Epithalon 10mg', 7000),
  ('EPIT-50', 'Epithalon - 50mg', 16000),
  ('GHK-50', 'GHK-Cu 50mg', 6500),
  ('GLOW-70', 'GLOW 70mg', 24000),
  ('GLUT-1500', 'Glutathione 1500mg', 10000),
  ('IPA-10', 'Ipamorelin 10mg', 10000),
  ('KISS', 'Kisspeptin 10mg', 11000),
  ('KLOW', 'KLOW 80mg', 25000),
  ('KPV-10', 'KPV 10mg', 10000),
  ('LL-37', 'LL-37 5mg', 9000),
  ('MOTS-10', 'MOTS-c 10 mg', 7500),
  ('MOTSC-40', 'MOTS-c 40mg', 21000),
  ('MT-1', 'MT-I 10mg', 6500),
  ('MT-2', 'MT-II 10mg', 6500),
  ('NAD-500', 'NAD+ 500mg', 9000),
  ('OXYT-2', 'Oxytocin 2mg', 3000),
  ('PHOS-100', 'Phosphate-buffered Saline (PBS) 100ml', 500),
  ('PT141-10', 'PT-141 10mg', 7500),
  ('RETA-10', 'R10', 9000),
  ('RETA-20', 'R20', 16000),
  ('RETA-36', 'R40', 24000),
  ('SELA-10', 'Selank 10mg', 7000),
  ('SELA-30', 'Selank 30mg', 18000),
  ('SEMA-10', 's10', 9000),
  ('SEMA-20', 's20', 16000),
  ('SERM-10', 'Sermorelin 10mg', 11000),
  ('SS-10', 'SS-31 10mg', 9000),
  ('SS-50', 'SS-31 50mg', 35000),
  ('SX-10', 'Semax 10mg', 7000),
  ('SX-30', 'Semax 30mg', 18000),
  ('TA1-10', 'Thymosin Alpha-1 10mg', 15000),
  ('TB500-10', 'TB-500 10mg', 15000),
  ('TESA-10', 'Tesa 10mg', 15000),
  ('TRZ-10', 't10', 8000),
  ('TRZ-15', 't15', 11000),
  ('TRZ-30', 't30', 18000),
  ('TRZ-60', 't60', 25000),
  ('VIP-10', 'VIP 10mg', 14000)
) as seed(sku, name, price_cents)
cross join (values ('production'), ('preview')) as stages(stage)
where not exists (
  select 1
  from products existing
  where existing.app_stage = stages.stage
    and existing.sku = seed.sku
);
