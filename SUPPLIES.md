# Company Supplies

The Fleet navigation includes a private, shared Company Supplies module backed by
the separate `company_supplies_state` Supabase table and `company-supplies` Edge Function.
The module uses the existing Company Devices password verifier. It does not expose
device records, passwords, or warehouse data in the public static repository.

## Workflows

- Regions contain warehouse and office locations; each location has a name, address,
  phone numbers, and encrypted access notes.
- Warehouses and offices have item/variant records, integer stock quantities, unit cost, and
  low-stock thresholds. Standard categories create zero-quantity expected placeholders
  at all current and future locations. The combined Add Supplies action lets employees either receive an existing
  item or create a category for the current location or all locations, optionally
  receiving starting stock at the current location in the same save. Existing
  stock and costs are preserved. Receipts
  add stock; physical counts verify or correct stock. A row’s Add Stock action is
  locked to its item, pre-fills the last recorded expected purchase price, and
  records actual receipt cost and total. New receipt prices become the location
  item’s next estimate. On-hand value accumulates actual receipt cost without
  repricing previously held stock; withdrawals allocate average on-hand cost,
  and CCS transfers carry the allocated value to the receiving location. Existing
  inventory without a separately tracked cost basis starts from its recorded
  quantity times the current estimate.
- A completed delivery specifies a property, another CCS warehouse or office, or a
  person or organization; a delivery/handoff address, optional receiving contact
  and phone, date, delivering employee, notes and item quantities. A CCS-to-CCS
  delivery atomically both deducts and receives stock. External deliveries only
  deduct stock. The delivery record is appended in the same revision-checked save.
  The form remains accessible with zero stock, but cannot record a completed
  delivery until some supplies are available.
- Inventory CSV exports are available at all-regions, selected-region, and individual location levels, including expected placeholders and recorded value.
- Delivery history can be searched, filtered by source region and source warehouse/office, opened, and exported to CSV using the matching filters. CCS transfers are counted once against their source. Neither CSV contains protected warehouse access notes.
  Receipts and stock counts remain visible under Stock activity.
- Overview includes private aggregate device and supply metrics, loaded after the same company password is entered. The app prompts once on startup; Overview, Company Devices and Company Supplies then share a single in-memory session until the user locks the workspace, reloads, or closes the page. Users can dismiss the prompt to access the existing fleet-only functions. Refresh reads use derived keys/proof only, never a stored password. Dashboard totals are calculated from the authenticated registries; no credentials or full records are placed in the dashboard.
- Opening balances should be physically verified. An expected placeholder has no verified
  inventory; do not treat it as a confirmed zero-stock item.

## Data protection and deployment

Apply the migration and deploy the Edge Function with its own existing-password
proof authentication (`verify_jwt=false`). Only the service role has database
access; Row Level Security denies direct client access. Warehouse access notes
are encrypted in the browser using a domain-separated AES-GCM key bound to the
warehouse ID. Rotate the shared company password only with a deliberate process
to decrypt/re-encrypt existing warehouse access notes before retiring the old key.
The initial working inventory is seeded privately, never committed here.
A full state save is compare-and-swap protected; stale clients refresh before
retrying, and request IDs prevent double deductions on lost acknowledgements.

Run `node --test tests/company-supplies.test.mjs` to verify business logic,
encryption, exports, and navigation integration.
