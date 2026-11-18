-- Estados de compras privadas que la state machine (privatePurchaseStates.constants.js) ya usa
-- pero que nunca se agregaron al enum: rechazar la oferta, pedir mejora de precio y las
-- confirmaciones de disponibilidad CU / importacion fallaban con
-- "invalid input value for enum private_purchase_status_enum".
ALTER TYPE private_purchase_status_enum ADD VALUE IF NOT EXISTS 'offer_rejected_by_commercial';
ALTER TYPE private_purchase_status_enum ADD VALUE IF NOT EXISTS 'price_improvement_requested';
ALTER TYPE private_purchase_status_enum ADD VALUE IF NOT EXISTS 'acp_availability_cu_pending';
ALTER TYPE private_purchase_status_enum ADD VALUE IF NOT EXISTS 'acp_availability_import_pending';
