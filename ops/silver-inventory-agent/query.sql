-- Existencias por lote para SPI (ADR-004).
--
-- Fuente: la vista de Silver VW_EXIST_LOTE_WEB (esquema PRD, sinonimo publico). Es el calculo oficial de
-- existencia por lote del ERP: movimientos del anio en curso de documentos validos (ventas, compras,
-- notas de credito, entradas/salidas, importaciones) de la bodega principal (BG1), articulos con kardex.
--
-- MANTENER ESTA CONSULTA SIMPLE: el Oracle 11.2 de Silver corta la conexion (ORA-03113) si se agregan
-- joins o funciones analiticas sobre esta vista. Percha/seccion (alm_ubicacion), fecha de elaboracion
-- (alm_lote) y la existencia total del producto (suma de lotes) las completa agent.js con consultas aparte.
-- LOT_COMPANY y LOT_SCOPE solo sirven para buscar la fecha de elaboracion del lote.
-- Pendiente: registro sanitario (va nulo hasta ubicar la columna en Silver).
SELECT articulo      AS PRODUCT_CODE,
       nombre        AS PRODUCT_NAME,
       clase         AS CLASS_CODE,
       grupo         AS GROUP_NAME,
       secc_codibode AS WAREHOUSE,
       exist_total   AS LOT_STOCK,
       unidad        AS UNIT,
       numlote       AS LOT,
       vence         AS EXPIRES_AT,
       lotcomp       AS LOT_COMPANY,
       alcalote      AS LOT_SCOPE
  FROM vw_exist_lote_web
 WHERE secc_compania = :compania
   AND exist_total <> 0
