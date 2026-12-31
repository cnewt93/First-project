-- Hidden products stay in admin, orders, invoices and batches, but customers no longer see
-- or order them.
alter table products add column if not exists hidden boolean not null default false;

-- Products sold on orbitrexpeptide.is that the wholesale catalog did not carry. Retail
-- prices are not wholesale prices, so each is added hidden with no price: the operator sets
-- its price in Admin, then Prices, and shows it. A product already in a stage under the same
-- name (ignoring case, spaces and punctuation, so "BPC157 10 mg" matches "BPC-157 10mg"),
-- under one of its other names, or with the same SKU, is left alone.
insert into products (app_stage, sku, name, unit, description, price_cents, hidden)
select stages.stage, seed.sku, seed.name, null, seed.description, null, true
from (
values
  ('ADAM-10', 'Adamax 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('BNAD500', 'Buffered NAD+ 500mg', array[]::text[], 'Peptide: buffered NAD+, lyophilized powder in a 3ml vial, third-party tested with a batch COA.'),
  ('CAX-20', 'Cartalax 20mg', array[]::text[], 'Peptide: research-grade lyophilized peptide in a 3ml vial, third-party tested with a batch COA.'),
  ('CORT20', 'Cortagen 20mg', array[]::text[], 'Peptide: research-grade lyophilized peptide in a 3ml vial, third-party tested with a batch COA.'),
  ('EPIT-20', 'Epithalon 20mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('FOXO-4', 'FOXO4-DRI 10mg', array['FOX04-DRI 10mg'], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('NSEL-10', 'N-Acetyl Selank Amidate 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('NSX-10', 'N-Acetyl Semax Amidate 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('ORBI-40', 'Orbitzen 40', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('PE-10', 'PE-22-28 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('PINE', 'Pinealon 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('PINE-20', 'Pinealon 20mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('SLU-5', 'SLU-PP-332 5mg', array[]::text[], 'Peptide: research-grade lyophilized compound, third-party tested with a batch COA.'),
  ('SOMA', 'SomatoPulse (Tesa 10mg/Ipamorelin 3mg)', array['SomatoPulse'], 'Peptide blend: tesamorelin 10mg and ipamorelin 3mg, lyophilized powder in a 3ml vial.'),
  ('SURV-10', 'Survodutide 10mg', array[]::text[], 'Peptide: research-grade lyophilized peptide.'),
  ('VILO-20', 'Vilon 20mg', array[]::text[], 'Peptide: research-grade lyophilized peptide, third-party tested with a batch COA.'),
  ('LCAR-5000', 'L-Carnitine 500mg/ml', array['L-Carnitine 5000mg'], 'Liquid: research-grade aqueous L-carnitine solution, third-party tested with a batch COA.'),
  ('LIPO-10', 'LIPO-C + B12', array[]::text[], 'Liquid: research-grade solution, third-party tested with a batch COA.'),
  ('MET-B12', 'Methylated B12', array[]::text[], 'Liquid: research-grade methylcobalamin solution, third-party tested with a batch COA.'),
  ('DROP-BPC', 'BPC-157 30mg Drops', array[]::text[], 'Drops: BPC-157 suspended solution in a 30ml dropper.'),
  ('DROP-BURN', 'BURN 300 Drops', array['BURN Drops'], 'Drops: research-grade solution in a dropper bottle.'),
  ('DROP-KLOW', 'KLOW 120mg Drops', array[]::text[], 'Drops: KLOW blend in a dropper bottle.'),
  ('SPRAY-ADL', 'Adalank 15mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-ADM', 'Adamax 15mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-DSP', 'DSIP 30mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-NAD', 'NAD+ 1500mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-PIN', 'Pinealon 20mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-PT', 'PT-141 30mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-SEL', 'Selank 40mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('SPRAY-SMX', 'Semax 50mg Atomizer', array[]::text[], 'Atomizer: sterile suspended solution in a 30ml metered atomizer.'),
  ('CAP-5AM', '5-Amino-1MQ 50mg Capsules', array[]::text[], 'Capsules: NNMT-inhibitor small molecule.'),
  ('CAP-ATX', 'ATX-304 100mg Capsules', array[]::text[], 'Capsules: AMPK-activator small molecule for metabolic research.'),
  ('CAP-BAM', 'BAM15 50mg Capsules', array[]::text[], 'Capsules: synthetic mitochondrial protonophore uncoupler.'),
  ('CAP-DIH', 'Dihexa 10mg Capsules', array[]::text[], 'Capsules: angiotensin IV-derived peptidomimetic.'),
  ('CAP-MEB', 'Methylene Blue 15mg Capsules', array[]::text[], 'Capsules: research-grade methylene blue.'),
  ('CAP-ORBZ', 'Orbitzen Blend Capsules', array[]::text[], 'Capsules: TB4, BPC-157 and KPV, 2mg per capsule, 30 capsules.'),
  ('CAPSLU', 'SLU-PP-332 1000mcg Capsules', array['SLU-PP-332 1000mcg'], 'Capsules: research-grade compound in capsule form, third-party tested with a batch COA.'),
  ('CAP-TESO', 'Tesofensine 500mcg Capsules', array['Tesofensine 500mcg'], 'Capsules: research-grade compound in capsule form, third-party tested with a batch COA.'),
  ('ACE10', 'Acetic Acid Solution', array[]::text[], 'Material: acetic acid solution for laboratory reconstitution, with a batch COA.'),
  ('BACT-30', 'Bacteriostatic Water 30ml', array['Bacteriostic Water 30ml', 'Bact. Water 30ml'], 'Material: bacteriostatic water for laboratory reconstitution.'),
  ('CASE', 'Lab Storage Case - 10+1', array[]::text[], 'Material: storage case for ten vials plus one.'),
  ('5KIT', 'Lab Storage Case - 5 slot', array[]::text[], 'Material: storage case with five vial slots.')
) as seed(sku, name, other_names, description)
cross join (values ('production'), ('preview')) as stages(stage)
where not exists (
  select 1
  from products existing
  where existing.app_stage = stages.stage
    and (
      lower(existing.sku) = lower(seed.sku)
      or regexp_replace(lower(coalesce(existing.name, '')), '[^a-z0-9]', '', 'g') in (
        select regexp_replace(lower(candidate), '[^a-z0-9]', '', 'g')
        from unnest(seed.other_names || seed.name) as candidate
      )
    )
);
