# Carrito + Mercado Pago (TRINI)

## Cómo probarlo
1. Instala Node 18+.
2. `cd server && npm install`
3. Copia `.env.example` a `.env` y completa `MP_ACCESS_TOKEN` (credenciales de PRUEBA) y `MP_WEBHOOK_SECRET`.
4. `npm start` y abre http://localhost:3000/pages/tienda.html
5. `npm test` ejecuta las pruebas de seguridad (Mercado Pago simulado).

## Para publicar
- Necesita un hosting con Node (Render, Railway, VPS). GitHub Pages / Netlify estático NO sirven: el cobro requiere servidor.
- Usa HTTPS y `BASE_URL=https://tu-dominio.cl`, `TRUST_PROXY=1` si hay proxy.
- En Mercado Pago > Tus integraciones > Webhooks, configura `https://tu-dominio.cl/api/webhook` (evento "Pagos").
- Cambia a credenciales de PRODUCCIÓN solo al final. El Access Token solo vive en `server/.env`.

## Reglas de seguridad aplicadas
- El navegador solo envía id + cantidad; el precio sale de `data/productos.json` en el servidor.
- Webhook con verificación de firma HMAC y consulta del pago directo a Mercado Pago; el monto debe coincidir.
- CSP, HSTS, anti-clickjacking, rate limit, límite de tamaño, honeypot, validación de datos.
- Solo se publican las carpetas del sitio; `server/` nunca es accesible por URL.
- Todo el contenido dinámico se inserta con `textContent` (sin XSS).
