-- Extend the existing encrypted photo gallery without changing existing rows,
-- RLS, service-role permissions, or per-owner slot constraints.
alter table public.asset_photos
  drop constraint asset_photos_kind_check,
  add constraint asset_photos_kind_check check (kind in ('device','supply','vehicle','inspection'));
